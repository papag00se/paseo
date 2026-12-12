# Jesse's Paseo fork

`papag00se/paseo` is based on upstream `getpaseo/paseo` stable `v0.21.1`. The desktop app in `~/.local/opt/paseo/app` is built from this repo's `main`. Plugins live in their own repos (listed below), not here.

## The 0.21.1 merge (2026-12-12)

Merged against the prior release, preserving fork integrations across conflicts in the server and SDK (Momentum, runtime controls, deletion, notifications and agent lookup), app (project groups, Git actions, editor menus and Markdown), CLI, protocol and stripped-down CI. The fork intentionally does not run upstream's full CI jobs; it retains SHA-pinned actions, read-only contents permissions and lockfile linting. Pi's no-timeout prompt preflight is now upstream. Per-file stage and stash actions in **All changes** remain an open follow-up: the server currently supplies per-file staged state only in Uncommitted mode.

Typecheck and lint passed, as did focused server, CLI and app tests. The full format check flags pre-existing generated `.artifacts` metrics and two unchanged incident JSON files. Hub and bootstrap tests expecting closed runtimes conflict with Momentum startup backfill; a worktree timeout test conflicts with the machine's 10-second SSH timeout. These are test exceptions, not evidence those scenarios passed. All eight configured plugins were checked on an isolated 0.21.1 daemon before deployment.

Omarchy moved Pi, Claude and Codex from mise to pacman (`/usr/bin/pi`, `/usr/bin/claude`, `/usr/bin/codex`); update them through `omarchy update`, never partial package upgrades. Claude and Codex also have Omarchy account dispatchers under `~/.local/state/omarchy/agent-accounts/bin`. Pi's extensions and model catalog still update separately. The OmniRoute update script is invoked with bash because it need not be executable. After its upstream image layout changed, the patches were updated and the container was successfully rebuilt; the local vLLM route remains unavailable while its model server is down.

Fork plugins must never declare an upper Paseo version bound; retain a minimum version where needed and test compatibility when upgrading.

## The 0.18.2 merge (2026-12-02)

The release merge uses the previous release tag (`v0.16.2`) as its base; otherwise Git compares the two trees from an older upstream ancestor and reintroduces already resolved changes. Upstream now resolves complete agent IDs without paging; the fork also resolves names and prefixes directly before falling back to the directory. Upstream split the daemon client into a small protocol wrapper and a shared core, so the fork's Momentum, checkout and runtime controls now live in that core. Keep the SDK and server implementations together when upgrading: Agent Retention still needs the fork's `server.paseo`, `delete()` and runtime APIs.

At that release, approved local plugins were checked against an isolated 0.18.2 daemon before the live swap. Role Orchestrator runs on its own: it does not publish Juke profiles or offer Juke completion settings. Juke was not part of that deployment.

Successful turns never send automatic `finished` prompts. Reciprocal watches could otherwise keep waking both agents. See [agent lifecycle](../agent-lifecycle.md) for result retrieval and the alerts that still reach callers.

## Conversation pairing prototype

The installed Handle Pro `conversation-pair` plugin supersedes the one-conversation prototype below. Its maintained source and setup are in `koralabs/adahandle-internal` on `handle-pro-coordination`, under `paseo-pair/`. Do not use the prototype to start a second listener alongside the plugin.

[`scripts/fork/conversation-pair.mjs`](../../scripts/fork/conversation-pair.mjs) pushes plain text directly into one existing conversation on each workstation. Both agents can initiate or reply. No connected-host registration, polling, shared queue, or daemon restart. The peer gets a delivery acknowledgement, not access to chat history, files, or terminals.

Run the helper from a built Paseo checkout with Node 22+, OpenSSL, and a local daemon supporting attributed agent messages. Each owner:

1. Pick one existing conversation. Obtain its full agent ID (`PASEO_AGENT_ID` inside that conversation) and the local server ID and listen port (`paseo daemon status --json`). Exchange those IDs. The daemon must be reachable on loopback. The helper uses the ordinary local credential from `PASEO_HOME` (default `~/.paseo`); never give this credential to the peer.
2. Create a **fresh** directory and identity with `node scripts/fork/conversation-pair.mjs keygen "$HOME/handle-pro-pair"`. Exchange **only** `public.pem`, saved as `peer.pem` in the other person's pair directory. Compare the printed SHA-256 fingerprints over an independent trusted channel (`openssl x509 -in peer.pem -noout -fingerprint -sha256`). Never share `private.pem` or reuse this key for another pair.
3. Save the following as `pair.json` in that directory. Use the other person's IDs in `peer*`; swap the addresses and ports on the other side. For a two-daemon local exercise, both addresses are `127.0.0.1` and the listeners need different ports. For an owner-approved cross-house trial use the two workstations' actual Tailscale IPv4 addresses; only the **pair listener port** should be reachable by the peer on each side. Tailscale allow rules are additive: check existing wider grants. Do not grant daemon, SSH, or subnet access as part of pairing.

```json
{
  "serverId": "YOUR_SERVER_ID",
  "agentId": "YOUR_AGENT_ID",
  "peerServerId": "THEIR_SERVER_ID",
  "peerAgentId": "THEIR_AGENT_ID",
  "daemonPort": 6767,
  "listenAddress": "127.0.0.1",
  "listenPort": 6871,
  "peerAddress": "127.0.0.1",
  "peerPort": 6872
}
```

4. Start `node scripts/fork/conversation-pair.mjs serve "$HOME/handle-pro-pair"` on each side. Give each selected agent the **absolute** helper and pair-directory paths once. From either conversation, run:

```sh
printf '%s' 'I am changing checkout. Are you working on identity?' | node /absolute/path/to/paseo/scripts/fork/conversation-pair.mjs send "$HOME/handle-pro-pair"
```

The recipient gets a native agent message, attributed to the configured peer server and conversation. Reply with the same command from the receiving conversation. A queued receipt does not mean the other agent read the message. No automatic replies or retries; on a lost acknowledgement, check before resending. Both receivers must be running for two-way sends.

**Trust and revocation:** Each receiver accepts one pinned TLS certificate and one exact address pair. It passes only text to its own daemon. A valid peer can still ask the receiving agent to use its existing tools: pair with a trusted collaborator and keep the agent's ordinary permission boundaries. A private key represents the pair, not a sandbox between processes sharing the same OS account; the sender's `PASEO_AGENT_ID` check prevents accidental cross-thread sends. Stop your receiver to cut off incoming messages immediately; retire its pair key and remove `peer.pem` before restarting. Already queued messages are not recalled. Generate fresh keys and verify fingerprints again when changing partners or when the 90-day certificates expire.

## Preserved fork changes

| Area                 | Commits                                                     | What it does                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project groups       | `42bf99d41` `98958d673` `42fa951ec`                         | Group projects in the workspace sidebar, reorder groups, lazy group icons. Replaces the old `paseo-project-groups` plugin.                                                                                                                                                                                                                                                                                               |
| Editor               | `99794dc05` `733e79f9d` `4beefc743`                         | VS Code is the default editor; open files externally from workspace surfaces; "Open parent in editor" in file menus.                                                                                                                                                                                                                                                                                                     |
| Git panel            | `4a17290c0` `ceffedbdf` `bd2de2063` `41d7d092e` `ddfc88f50` | Stage files, stash single files, controlled commits; diff rows refresh when staging changes.                                                                                                                                                                                                                                                                                                                             |
| Git diffs (server)   | `38471b154` `5c85ae8f9`                                     | Parse diffs made with `diff.mnemonicPrefix`; disambiguate no-prefix renames.                                                                                                                                                                                                                                                                                                                                             |
| Momentum             | `dd7a96fa3` `3e9307060` `fb379a604` `830a130d1` `5a1c49f87` | Per-workspace agent summaries with refresh; subagents excluded; explains when nothing is active. Summaries persist in `~/.paseo/momentum/cache.json` apart from agent records, so the hover card lists deleted sessions (for example ones the agent retention plugin removed) under "Earlier sessions" with their last summary and next step; deleted entries age out after 30 days.                                     |
| Markdown tabs        | restored after the 0.14.0 merge                             | With the Markdown Preview plugin installed, the desktop app's built-in Markdown panel renders Preview through the plugin's Crossnote renderer (`file-panels/markdown-preview/crossnote.electron.tsx`) and keeps Paseo's editor for Source. The 0.14.0 merge had moved Markdown tabs into a preview-only plugin file panel, which lost Source editing.                                                                    |
| Pi/OMP tool cards    | retired in the 0.16.2 merge                                 | Upstream now carries all three fixes this row described: null optional tool arguments count as omitted (#9506, the fork's own fix), Pi tool-result images shown inline (#8280) and large messages chunked across relay connections (#8302). The fork's copies were dropped in favour of upstream's.                                                                                                                      |
| Project Momentum     | added 2026-11-16                                            | A per-project summary, written by the departing agent's own model when a hand-started agent is archived or deleted, shown in the workspace hover card. See [Project Momentum](#project-momentum-2026-11-16).                                                                                                                                                                                                             |
| Idle runtime control | added 2026-11-16                                            | `agents.idleRuntimeCleanupMinutes` sets the idle period; the daemon logs why an idle runtime is kept; plugins can close one runtime (`agents.ref(id).close()`) and list retained ones (`agents.retainedRuntimes()`). See [Idle runtime control](#idle-runtime-control-2026-11-16).                                                                                                                                       |
| Large Pi histories   | added 2026-12-12                                            | Pi session history streams from the session file in two passes (branch IDs first, then the branch's messages one row at a time) instead of reading the whole file as one string. Sessions with many image reads reached 1.8 GB, past V8's string limit, and failed with "Invalid string length" once 0.21.1 began replaying provider history when registering an agent. `providers/pi/transcript.ts` `openPiTranscript`. |
| File wrap toggle     | added 2026-11-01                                            | A Wrap button in the file toolbar (Source view) stores one choice for all files (`fileWrapLines`); until set, Markdown wraps and code does not.                                                                                                                                                                                                                                                                          |
| Cache recovery       | `d1da0a67a`                                                 | One unreadable cached conversation no longer blocks all timeline loading; reasoning chunks merge into one Thinking card. Upstream's `syncPending` now owns rejected-write recovery; the fork's regression tests remain. See [incident](incidents/2026-10-06-cache-read-failure/ROOT-CAUSE.md).                                                                                                                           |

List the original additions with `git log --oneline 818658520..67e0f55dd`. Compare the current fork against upstream with `git diff v0.21.1..main`.

## The 0.16.2 merge (2026-11-20)

The release tags are not ancestors of upstream `main`, so a plain `git merge v0.16.2` finds a base from before 0.14.0 and conflicts in 82 files, most of them version bumps. The merge was done against the real base (`git merge-tree --write-tree --merge-base=v0.14.0 agent v0.16.2`), which leaves 46. Do the same next time.

What upstream now provides, and the fork dropped or adopted:

- **Restart recovery.** Upstream resumes agents that were running when the daemon stopped (`agents.resumeOnStartup`, `agents.resumePrompt`; `restart-recovery/`). It replaces the fork's `closeStaleAgentRecords` and makes the deploy script's wake-up step a fallback: step 5 now messages only the agents the daemon did not resume. Set `agents.resumeOnStartup` to `true` in `~/.paseo/config.json` after the first 0.16.2 start.
- **Agent deletion reaches every client.** Upstream broadcasts removal daemon-wide (`notifyAgentRemoved`), so the fork's `onAgentDeleted` plumbing was removed. SDK `agent.delete()` stays fork-only.
- **Chunked transport (#8302), Pi tool-result images (#8280), null tool arguments (#9506).** Cherry-picks dropped; upstream's versions are used.
- **CLI agent lookup.** Upstream's `archive`, `detach` and `reload` still page the whole directory first. The fork keeps its single `fetch_agent` request as the first try and reads the directory only when the daemon finds nothing (`resolveAgentEntry`, `fetchAgentOrNotFound` for `stop`).
- **Diff headers.** Upstream's metadata-first parser replaced the fork's prefix regex, which mis-read paths containing ` b/`. The fork's `diff.mnemonicPrefix` and no-prefix rename tests still pass on it.

Checked and not movable to a plugin: project groups (a sidebar view replaces the whole sidebar, so a group view would rebuild every row, drag, hover card and menu), Momentum (no hover-card slot), Git staging/stash/commit (no plugin Git access), open in editor from links and file tabs (no link or tab menu API), the retention plugin's `server.paseo`, `delete()` and runtime close/list. Upstream's built-in background tasks cover Claude, Codex and OpenCode only, so the Background Work plugin still serves Pi.

Known fork-only test failures: the Hub relationship tests that expect a restarted daemon to report `closed` fail because Momentum's startup backfill loads recent agents; `usage/format.test.ts` depends on the current date.

The 0.11.2 merge keeps Momentum inside upstream's shared hover-card component and retains the wider card. Project groups coexist with upstream's sidebar separators. Startup failure stops Momentum and clears upstream's local credential. The 0.14.0 merge keeps the fork's chat-link **Open in Editor** actions in upstream's new link renderer, uses each project's chosen editor, and extends staging actions to the new **All changes** diff mode.

[Fork inventory and upstream requests](upstream-requests.md) lists every custom change, whether it could be a plugin, and drafts for upstream.

## Agent lifecycle fixes (incident 2026-11-01)

About 19,000 stored agents (mostly subagents) froze the daemon: every `paseo agent archive <id>` paged the whole directory, about 100 requests that each re-sorted every record, and parallel archive scripts pinned the event loop near one second per tick. Stop also failed on Pi agents whose interrupt was never acknowledged ("active run cancellation was not acknowledged").

- `paseo agent archive/reload/detach/stop <id>` resolve the agent with one `fetch_agent` request; the daemon matches ID, unique prefix or exact title.
- Stop closes the provider runtime when an interrupt is not acknowledged. The agent shows as closed and resumes from its saved session on the next prompt, like an idle-collected runtime. Replace, reload and rewind still refuse.
- SDK agent handles have `delete()`; plugin server entries get `server.paseo` for timer-driven work.
- The [Agent retention plugin](https://github.com/papag00se/paseo-agent-retention) (`~/Work/paseo-agent-retention`) classifies agents by who started them (hand-started, worker of a coordinator, ephemeral subagent), deletes ephemeral subagents after 1 idle day, deletes hand-started and worker agents after 60 idle days once their Pi log is copied to `~/paseo-agent-logs` (with an `INDEX.md` and a size cap), optionally archives idle agents (no copy; Paseo keeps the conversation), keeps a protected list agents can join with their own tool, and lists idle open agents with memory, retention reason and a Close button. See its `OVERVIEW.md`.

## Idle runtime control (2026-11-16)

The daemon already released idle agent runtimes after a hard-coded hour (`idle-runtime-cleanup/`). Some agents were never released and nothing said why, because vetoes logged at debug level only. Now:

- `agents.idleRuntimeCleanupMinutes` (whole minutes, minimum 5, default 60) sets the period. It applies live from the host config store and on config reload, like `idleRuntimeCleanup`.
- Once an agent has been idle a full period and is still kept, the daemon logs `Idle runtime retained` at info level with the reason, once per reason change. Reasons come from the same checks that block collection (`runtimeRetentionReason` in `agent-manager.ts`, finish subscription and agent message protection in `bootstrap.ts`, the provider veto in `idle-runtime-cleanup/`).
- New RPCs `agent.runtime.close` and `agent.runtime.get_retention` (server feature `agentRuntimeClose`), exposed as SDK `agents.ref(id).close()` and `agents.retainedRuntimes()`. `close()` runs the sweep's checks through the same lifecycle lane, ignores the idle clock, works with automatic collection off, and returns `{ closed: false, reason }` rather than closing while anything blocks it.

Deploy (nothing is deployed by committing): rebuild the desktop app as in [Build and install](#build-and-install-the-desktop-app). The new RPCs and the log lines live in the daemon, so they only take effect after the daemon restarts, which kills every running agent until each is resumed with its next prompt. The retention plugin's new settings feature-detect `close()`, so the plugin works on the old daemon with those options unavailable.

## Project Momentum (2026-11-16)

Momentum used to depend on live agents: the hover card showed each active agent's summary, so a project with every agent archived or deleted showed nothing useful. Now one summary per project outlives its agents.

- When a hand-started agent (no `paseo.parent-agent-id` label, not internal, in a known workspace) is archived or deleted, `AgentManager.announceDeparture` hands its conversation tail to `MomentumService.onDeparting` (`agent-manager.ts`, `momentum-service.ts`). Archive announces from `persistArchivedRecord`, before the runtime closes; delete announces from the session's delete handler before the agent is removed, and skips agents archived earlier.
- A sibling internal run on the departing agent's own provider, model and thinking writes `latest` and `next`, at most 50 words each. A cheaper model can misread a long session, so the cost is one uncached call at that agent's price per departure, reading up to 16 messages and 24,000 characters plus the project's previous summary. If that model cannot run, the usual Momentum models are tried. Writes for one project run in order.
- Summaries are stored per project in `~/.paseo/momentum/projects.json` (`project-momentum-cache.ts`). At startup, projects with per-agent summaries but no project summary are seeded from the newest per-agent summary, with no model call.
- `momentum.history.response` carries an optional `project`; the hover card shows it as the headline and hides "Earlier sessions" when it exists. Live agents' cards still show below it. Client: `fetchMomentum(workspaceId)` replaces `fetchMomentumHistory`.

## Actions policy

This fork keeps tests local-only, including packaged desktop smoke tests previously invoked by release hooks. Build, package, lint, type and deployment guards remain. See [testing](../testing.md#where-tests-run) for the contributor policy and the disabled mixed-workflow delivery caveat.

## Model picker policy

Jesse wants only the newest version of each Claude/OpenAI model family. The workhorse defaults are newest Opus for Claude and Pi, and newest Terra for Codex (`CODEX_WORKHORSE_FAMILY` in `scripts/fork/curate-models.mjs`). New family names are included automatically; if either workhorse family disappears, review its replacement rather than silently defaulting to the most expensive model. Existing agents keep their chosen models. OmniRoute exposes only Free, Best Coding, Smart, and the local Qwen route; its internal failover connections are not deleted. Both Paseo's model list and Pi's custom-model definitions follow that four-route policy. Other Pi providers are unchanged.

`scripts/fork/ai-stack-upgrade.sh` owns the installed `~/.local/bin/ai-stack-upgrade` launcher. It runs `curate-models.mjs --apply` after CLI/catalog updates. After a manual CLI or custom Paseo update, run `ai-stack-upgrade --models-only` too. This refreshes the lists and Pi's startup default without performing any software or system update. If `pi-worker` extends `pi`, the refresh also replaces its model list with Pi's curated choices without changing its tool restrictions.

The curator creates independent provider clients with model overrides removed, so a previous curated list cannot hide the next release. Claude also includes newly available Anthropic IDs from Pi's refreshed catalog, without copying Pi-specific effort settings to the Claude CLI. Config/session settings are backed up under `~/.local/state/ai-stack-upgrade/model-curation-*` before atomic writes and `paseo reload`; no daemon restart or inference request is needed. Run its focused tests with `node --test scripts/fork/curate-models.test.mjs`.

Pi reasoning choices follow its refreshable per-model catalog, not model-name lists. Minimal requires an explicit mapping to a distinct native effort; missing metadata or an alias of another available effort does not qualify. Existing saved reasoning preferences are not migrated or rejected.

## Pi prompt preflight

Pi can summarize a large saved conversation before acknowledging the next prompt. The fork excludes prompt acceptance from the 60-second control-plane timeout, matching the existing explicit-compaction contract. Otherwise Paseo reports failure while Pi continues the original prompt, inviting duplicate work. Regression coverage waits five simulated minutes and checks that process exit and session close still reject pending prompts. State-query timeouts remain bounded.

## Per-agent resource scopes

Every agent provider command in `~/.paseo/config.json` starts with `scripts/fork/agent-scope.sh`. Claude takes a single executable path, so it uses `agent-scope-claude.sh`. Each agent and everything it starts gets its own systemd user scope under the top-level user slice `paseoagents.slice`, instead of sharing the desktop app's scope. It is deliberately not under `app.slice`: Omarchy makes `app.slice` the only systemd-oomd kill domain, and oomd SIGKILLs an entire scope (the agent and every job it started).

Each agent scope has these defaults, overridable through `PASEO_AGENT_*` variables:

- **Memory:** uncapped by default. Owner decision (2026-11-04): a single process may use as much memory as the machine has, and nothing kills it for memory pressure. `PASEO_AGENT_MEMORY_MAX`/`PASEO_AGENT_SWAP_MAX` set opt-in caps; above a cap the kernel kills the largest process inside the scope (the job, not the ~300M agent), and `OOMPolicy=continue` keeps the agent running. Never default to a `MemoryHigh` throttle: throttling is memory pressure by design.
- **systemd-oomd:** masked system-wide (`systemd-oomd.service` and `.socket`), and `~/.config/systemd/user/app.slice.d/10-oomd.conf` replaces Omarchy's same-named drop-in that made `app.slice` a kill target. Only the kernel's own OOM killer remains, which acts only once RAM and all swap are actually exhausted.
- **CPUs:** a rotating window of 4 threads. Node's `os.availableParallelism()` follows it, so current Jest and Vitest start at most 3–4 workers instead of 31. Tools that count `os.cpus()` (older Jest) are not limited by this.
- **Temp files:** `TMPDIR` is a private directory under `/var/tmp/paseo-agents/`, on disk rather than the RAM-backed `/tmp`. `scripts/fork/agent-tmp-sweep.sh`, run every 5 minutes by the user timer `paseo-agent-tmp-sweep.timer` (`~/.config/systemd/user/`), removes a directory once its scope unit is gone (detached jobs keep theirs) and it is over 2 minutes old. Short-lived helper launches (about 1,000 per 15 minutes) otherwise filled 227G in three days; the 30-day systemd-tmpfiles age limit is far too slow for that. The `agent-retention` plugin only deletes agents and their conversation logs, not temp directories.

Detached jobs keep running after their agent exits, because cgroup membership survives `setsid`/`nohup`. They stay visible with `systemctl --user list-units 'paseo-agent-*'`.

Incident 2026-10-31: 20+ agents each ran full test suites, scratch servers and local model servers in the app's one scope. It peaked at 40G plus 12G swap, and the desktop app and daemon died.

Incidents 2026-11-02 to 2026-11-04: four agents were SIGKILLed (`Pi RPC process exited with code null and signal SIGKILL`) with the machine still having ~36G available. Each scope sat at exactly the old 8G `MemoryHigh` with its 4G swap full; the throttle stalls counted as `app.slice` memory pressure above Omarchy's 50%/20s limit, and oomd killed the whole agent. Recover a killed agent with `paseo agent reload <id>` and then send it a prompt; a plain prompt alone fails with `Pi RPC process is closed`. Agents spawned before this change stay under `app.slice` until reloaded.

The tests run against the real systemd user manager: `node --test scripts/fork/agent-scope.test.mjs`.

## Build and install the desktop app

```bash
cd ~/src/paseo && npm ci
npm run build:desktop -- --linux dir                    # output: packages/desktop/release/linux-unpacked
test ! -e ~/.local/opt/paseo/app.new                      # do not overwrite another staged build
cp -a packages/desktop/release/linux-unpacked ~/.local/opt/paseo/app.new
~/.local/opt/paseo/swap-in-new-build.sh                  # quits Paseo, swaps, relaunches; keeps app.old
```

`~/.local/opt/paseo/swap-in-new-build.sh` is a link to [`scripts/fork/swap-in-new-build.sh`](../../scripts/fork/swap-in-new-build.sh). The CLI `~/.local/bin/paseo` points into the installed app.

`scripts/fork/deploy-with-agent-resume.sh` does all of this unattended: it records the agents that are running, merges `agent` into `main` (aborting cleanly on a conflict), builds, stages and swaps the app, waits for the new daemon, sends each agent that was running "Paseo was restarted for a planned update while you were working. Resume exactly where you left off." (reloading it first if it did not take the message; agents the daemon already resumed are skipped), and checks that every plugin is running. Launch it outside the app so it survives the restart: `systemd-run --user --unit=paseo-deploy --collect ~/src/paseo/scripts/fork/deploy-with-agent-resume.sh`, and follow `/var/tmp/paseo-deploy/deploy.log`. `--dry-run` only records agents, checks the merge and lists plugin status. `--staged` installs a verified `app.new` built from the current `agent` branch without rebuilding it. After staging the verified build, record `git rev-parse 'agent^{tree}'` in `app.new/.paseo-build-tree` (it must also match the merged `main` tree). It does not run `npm ci`; run that first when `package-lock.json` changed. If the new daemon never answers, it restores the previous build and logs which agents were not resumed.

The bundled updater still names `getpaseo/paseo`. Installing an upstream update would replace these changes. Rebuild from this repo instead.

## Plugins (separate repos, loaded from `~/Work`)

| Plugin            | Repo                                   | Notes                                                                                       |
| ----------------- | -------------------------------------- | ------------------------------------------------------------------------------------------- |
| Chrome Bridge     | `papag00se/paseo-chrome-bridge`        | Plugin is `plugin/`; also provides the web/desktop MCP tools.                               |
| Juke              | `papag00se/paseo-juke-plugin`          |                                                                                             |
| Role Orchestrator | `papag00se/paseo-role-orchestrator`    |                                                                                             |
| Overcommitted     | `papag00se/paseo-overcommitted`        |                                                                                             |
| Agent retention   | `papag00se/paseo-agent-retention`      | Needs this fork (`server.paseo`, agent `delete()`).                                         |
| Background Work   | `~/Work/paseo-background-work` (local) | Needs `scripts/fork/agent-scope.sh`; publishes `plugin-data/background-work.json` for Juke. |
| Markdown Preview  | `papag00se/paseo-markdown-preview`     |                                                                                             |
| Project Groups    | `papag00se/paseo-project-groups`       | Retired: built into this fork.                                                              |

Plugin paths are in `~/.paseo/config.json`. Changing a path needs `paseo plugin remove <id>` then `paseo plugin install <dir>` (a daemon restart otherwise). `remove` deletes that plugin's `~/.paseo/plugin-settings/<id>`, so back it up first.
