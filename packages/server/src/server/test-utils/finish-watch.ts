import { expect } from "vitest";
import { createJsonFinishSubscriptionStore } from "../agent/finish-subscriptions/index.js";

/** After registration, wait for the watcher to consume its result before asserting no caller prompt. */
export async function waitForFinishWatchCleanup(
  { paseoHome }: { paseoHome: string },
  childId?: string,
) {
  await expect
    .poll(
      async () =>
        // The daemon owns the writer. Each independent reader caches its first snapshot.
        (await createJsonFinishSubscriptionStore(paseoHome).list()).filter(
          (record) => !childId || record.childAgentId === childId,
        ),
      { timeout: 15000 },
    )
    .toEqual([]);
}
