import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { experimental_createMCPClient } from "ai";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import pino from "pino";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";

import { waitForFinishWatchCleanup } from "../test-utils/finish-watch.js";
import { DaemonClient } from "../test-utils/daemon-client.js";
import { createTestAgentClients } from "../test-utils/fake-agent-client.js";
import { createTestPaseoDaemon } from "../test-utils/paseo-daemon.js";
import { readLocalCredential } from "../local-credential.js";
import { canRunRealProvider, createRealProviderClients } from "./real-provider-test-config.js";

const CallToolResultSchema = z.object({
  structuredContent: z.object({ agentId: z.string() }),
});

async function createAgentAs(
  port: number,
  paseoHome: string,
  callerAgentId: string,
  args: Record<string, unknown>,
) {
  const url = new URL(`http://127.0.0.1:${port}/mcp/agents`);
  url.searchParams.set("callerAgentId", callerAgentId);
  const token = readLocalCredential(paseoHome)!;
  const mcp = await experimental_createMCPClient({
    transport: new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  });
  try {
    const callTool = Reflect.get(mcp, "callTool").bind(mcp);
    const result = await callTool({ name: "create_agent", args });
    return CallToolResultSchema.parse(result).structuredContent.agentId;
  } finally {
    await mcp.close();
  }
}

describe("daemon E2E (real claude) - finish notification across a background wake-up", () => {
  let canRun = false;

  beforeAll(async () => {
    canRun = await canRunRealProvider("claude");
  });

  beforeEach((context) => {
    if (!canRun) context.skip();
  });

  test("the task and its autonomous final reply complete without waking the caller", async () => {
    const logger = pino({ level: "silent" });
    const cwd = mkdtempSync(path.join(tmpdir(), "daemon-real-claude-finish-wake-"));
    const callerPrompts: string[] = [];
    const daemon = await createTestPaseoDaemon({
      agentClients: {
        ...createTestAgentClients({
          onStartTurn(prompt, config) {
            if (config.title === "Finish caller" && typeof prompt === "string")
              callerPrompts.push(prompt);
          },
        }),
        ...createRealProviderClients(["claude"], logger),
      },
      logger,
    });
    const client = new DaemonClient({
      url: `ws://127.0.0.1:${daemon.port}/ws`,
    });
    const token = `FINAL_${Date.now().toString(36)}`;

    try {
      await client.connect();
      const caller = await client.createAgent({
        provider: "codex",
        cwd,
        title: "Finish caller",
        modeId: "full-access",
      });
      const childId = await createAgentAs(daemon.port, daemon.paseoHome, caller.id, {
        relationship: { kind: "subagent" },
        workspace: { kind: "current" },
        provider: "claude/haiku",
        title: "Background child",
        notifyOnFinish: true,
        settings: { modeId: "bypassPermissions" },
        initialPrompt: [
          "Use the Bash tool with run_in_background: true to run exactly: sleep 20",
          "Do not wait or poll for it.",
          "Reply immediately with exactly: SPAWNED",
          `When the background task completes later, reply with exactly: ${token}`,
        ].join(" "),
      });

      for (const reply of ["SPAWNED", token]) {
        await vi.waitFor(
          async () =>
            expect(await daemon.daemon.agentManager.getLastAssistantMessage(childId)).toContain(
              reply,
            ),
          { timeout: 360_000, interval: 250 },
        );
        expect(callerPrompts).toEqual([]);
      }
      await waitForFinishWatchCleanup(daemon, childId);
      expect(daemon.daemon.agentManager.getAgent(childId)?.lifecycle).toBe("idle");
      expect(callerPrompts).toEqual([]);
    } finally {
      await client.close();
      await daemon.close();
      rmSync(cwd, { recursive: true, force: true });
    }
  }, 420_000);
});
