import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("checks pacman CLI updates and runs a non-executable OmniRoute updater with bash", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "paseo-ai-upgrade-"));
  try {
    const bin = path.join(root, "bin");
    const home = path.join(root, "home");
    const scriptDir = path.join(root, "scripts");
    mkdirSync(bin, { recursive: true });
    mkdirSync(scriptDir, { recursive: true });
    mkdirSync(path.join(home, "Work/omniroute"), { recursive: true });
    copyFileSync(
      fileURLToPath(new URL("./ai-stack-upgrade.sh", import.meta.url)),
      path.join(scriptDir, "upgrade.sh"),
    );
    writeFileSync(
      path.join(scriptDir, "curate-models.mjs"),
      '#!/bin/sh\necho curate >> "$CALLS"\n',
      { mode: 0o755 },
    );
    writeFileSync(
      path.join(home, "Work/omniroute/update-patched-omniroute.sh"),
      'echo omni >> "$CALLS"\n',
      { mode: 0o644 },
    );
    const programs = {
      checkupdates: "echo 'pi-coding-agent 1 -> 2'",
      pacman: 'echo "$2 1"',
      yay: "exit 0",
      mise: 'echo mise >> "$CALLS"; exit 1',
      pi: 'echo pi:$* >> "$CALLS"; if [ "$1" = --list-models ]; then echo \'openai-codex gpt-example\'; else echo 1; fi',
      codex:
        'echo codex:$* >> "$CALLS"; if [ "$1" = debug ]; then echo \'{"models":[{"slug":"gpt-example"}]}\'; else echo 1; fi',
      claude: "echo 1",
    };
    for (const [name, body] of Object.entries(programs)) {
      writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    }
    const calls = path.join(root, "calls");
    const result = spawnSync("setsid", ["bash", path.join(scriptDir, "upgrade.sh")], {
      env: {
        ...process.env,
        HOME: home,
        XDG_STATE_HOME: path.join(root, "state"),
        CALLS: calls,
        PATH: `${bin}:/usr/bin:/bin`,
      },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.match(result.stdout, /CLI update available: pi-coding-agent 1 -> 2/);
    const invocations = readFileSync(calls, "utf8");
    assert.match(invocations, /pi:update --extensions/);
    assert.match(invocations, /pi:update --models/);
    assert.match(invocations, /codex:debug models/);
    assert.match(invocations, /curate/);
    assert.match(invocations, /omni/);
    assert.doesNotMatch(invocations, /mise/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
