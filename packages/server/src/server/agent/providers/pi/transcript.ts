import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { z } from "zod";
import { getUserMessageText, type PiCapturedUserMessageEntry } from "./history-mapper.js";
import type { PiAgentMessage } from "./rpc-types.js";

export interface PiTranscript {
  messages: PiAgentMessage[];
  userEntries: PiCapturedUserMessageEntry[];
}

const text = z.object({ type: z.literal("text"), text: z.string() }).passthrough();
const image = z
  .object({ type: z.literal("image"), data: z.string(), mimeType: z.string() })
  .passthrough();
const content = z.union([z.string(), z.array(z.union([text, image]))]);
const message = z.discriminatedUnion("role", [
  z
    .object({ role: z.literal("system"), content: z.union([z.string(), z.array(text)]).nullish() })
    .passthrough(),
  z.object({ role: z.literal("branchSummary"), summary: z.string() }).passthrough(),
  z.object({ role: z.literal("compactionSummary"), summary: z.string() }).passthrough(),
  z.object({ role: z.literal("user"), content }).passthrough(),
  z
    .object({
      role: z.literal("custom"),
      content,
      customType: z.string().optional(),
      display: z.boolean().optional(),
      details: z.unknown().optional(),
    })
    .passthrough(),
  z
    .object({
      role: z.literal("assistant"),
      content: z.array(
        z.union([
          text,
          z.object({ type: z.literal("thinking"), thinking: z.string() }).passthrough(),
          z
            .object({
              type: z.literal("toolCall"),
              id: z.string(),
              name: z.string(),
              arguments: z.unknown(),
            })
            .passthrough(),
        ]),
      ),
    })
    .passthrough(),
  z
    .object({
      role: z.literal("toolResult"),
      toolCallId: z.string(),
      toolName: z.string(),
      content: z.unknown(),
      isError: z.boolean().optional(),
      details: z.unknown().optional(),
    })
    .passthrough(),
  z
    .object({
      role: z.literal("bashExecution"),
      command: z.string(),
      output: z.string().optional(),
      exitCode: z.number().nullable().optional(),
      cancelled: z.boolean().optional(),
      timestamp: z.number(),
    })
    .passthrough(),
]);
const record = z
  .object({
    type: z.string(),
    id: z.string().optional(),
    parentId: z.string().nullable().optional(),
    message: z.unknown().optional(),
  })
  .passthrough();

type TranscriptRecord = z.infer<typeof record>;
interface TreeEntry {
  id: string;
  parentId: string | null;
}

/**
 * Indexes a transcript one line at a time so whole session files never become one string.
 * Pi sessions can exceed V8's maximum string length (image reads keep their base64 data), so the
 * active branch is resolved from IDs alone and its messages are read in a second pass.
 */
class TranscriptIndex {
  private legacy: boolean | undefined;
  private readonly byId = new Map<string, TreeEntry>();
  private readonly legacyUsers: PiCapturedUserMessageEntry[] = [];
  private readonly userText = new Map<string, string>();
  private last: TreeEntry | undefined;
  private previous: TranscriptRecord | undefined;

  add(line: string): void {
    if (!line.trim()) return;
    const row = record.parse(JSON.parse(line));
    if (this.legacy === undefined) {
      if (row.type !== "session") throw new Error("Pi transcript is missing its session header");
      this.legacy = row.version === 1;
      return;
    }
    const previous = this.previous;
    this.previous = row;
    const user = userMessage(row);
    if (this.legacy) {
      // Version 1 transcripts are linear: every row is on the branch, in file order.
      if (user !== undefined && row.id) this.legacyUsers.push({ id: row.id, text: user });
      return;
    }
    const { id, parentId } = row;
    // An automatic title without an ID has no position in the message tree.
    if (!id && row.type === "session_info") return;
    const followsIdlessTitle = previous?.type === "session_info" && !previous.id;
    if (
      !id ||
      this.byId.has(id) ||
      (parentId === undefined && row.type !== "model_change" && !followsIdlessTitle)
    ) {
      throw new Error("Invalid Pi transcript tree entry");
    }
    // After an ID-less title, Pi can append the next entry as a new root.
    this.last = { id, parentId: parentId ?? null };
    this.byId.set(id, this.last);
    if (user !== undefined) this.userText.set(id, user);
  }

  /** The active branch's IDs (null for linear legacy transcripts) and its user entries. */
  finish(): { branch: Set<string> | null; userEntries: PiCapturedUserMessageEntry[] } {
    if (this.legacy === undefined) throw new Error("Pi transcript is missing its session header");
    if (this.legacy) return { branch: null, userEntries: this.legacyUsers };
    const ancestry: string[] = [];
    const seen = new Set<string>();
    let entry = this.last;
    while (entry) {
      if (seen.has(entry.id)) throw new Error("Cycle in Pi transcript ancestry");
      seen.add(entry.id);
      ancestry.push(entry.id);
      if (entry.parentId === null) break;
      entry = this.byId.get(entry.parentId);
      if (!entry) throw new Error("Missing Pi transcript ancestor");
    }
    ancestry.reverse();
    const userEntries = ancestry
      .filter((id) => this.userText.has(id))
      .map((id) => ({ id, text: this.userText.get(id)! }));
    return { branch: seen, userEntries };
  }
}

function userMessage(row: TranscriptRecord): string | undefined {
  if (row.type !== "message") return undefined;
  const role = (row.message as { role?: unknown } | undefined)?.role;
  if (role !== "user") return undefined;
  const parsed = message.parse(row.message);
  return parsed.role === "user" ? getUserMessageText(parsed.content) : undefined;
}

/** The displayable message for one branch row, if any. */
function displayMessage(
  line: string,
  branch: Set<string> | null,
  pastHeader: { value: boolean },
): PiAgentMessage | undefined {
  if (!line.trim()) return undefined;
  const row = record.parse(JSON.parse(line));
  if (!pastHeader.value) {
    pastHeader.value = true;
    return undefined;
  }
  if (branch && (!row.id || !branch.has(row.id))) return undefined;
  if (row.type !== "message" && row.type !== "custom_message") return undefined;
  const parsed = message.parse(
    row.type === "custom_message" ? { ...row, role: "custom" } : row.message,
  );
  // These native context messages had no display mapping in get_messages replay.
  if (
    parsed.role === "system" ||
    parsed.role === "branchSummary" ||
    parsed.role === "compactionSummary"
  )
    return undefined;
  return parsed;
}

/** Select the persisted active ancestry, retaining structural links across compaction. */
export function readPiTranscript(contents: string): PiTranscript {
  const lines = contents.split("\n");
  const index = new TranscriptIndex();
  for (const line of lines) index.add(line);
  const { branch, userEntries } = index.finish();
  const pastHeader = { value: false };
  const messages: PiAgentMessage[] = [];
  for (const line of lines) {
    const parsed = displayMessage(line, branch, pastHeader);
    if (parsed) messages.push(parsed);
  }
  return { messages, userEntries };
}

export interface PiTranscriptStream {
  /** File-backed streams read lazily and can be iterated once. */
  messages: Iterable<PiAgentMessage> | AsyncIterable<PiAgentMessage>;
  userEntries: PiCapturedUserMessageEntry[];
}

async function* fileLines(path: string): AsyncGenerator<string> {
  const input = createReadStream(path, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    yield* lines;
  } finally {
    lines.close();
    input.destroy();
  }
}

/**
 * Stream a Pi session file's active branch. Validates the tree (and surfaces ENOENT) before
 * returning, then reads the messages lazily so only one row is held at a time.
 */
export async function openPiTranscript(path: string): Promise<PiTranscriptStream> {
  const index = new TranscriptIndex();
  for await (const line of fileLines(path)) index.add(line);
  const { branch, userEntries } = index.finish();
  async function* messages(): AsyncGenerator<PiAgentMessage> {
    const pastHeader = { value: false };
    for await (const line of fileLines(path)) {
      const parsed = displayMessage(line, branch, pastHeader);
      if (parsed) yield parsed;
    }
  }
  return { messages: messages(), userEntries };
}
