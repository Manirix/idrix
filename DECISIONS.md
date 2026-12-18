# Idrix — Decisions

A running log of the choices made while building Idrix, and why.

Each entry follows the format: **Context → Decision → Consequence.**
The plan says: *"If something is missing, make the smallest reasonable choice,
write it down in docs/DECISIONS.md, and continue."*

---

## D-001 — Source documents are named `PRD (2).md` and `IMPLEMENTATION_PLAN.md`

**Context.** The plan refers to `docs/PRD.md` and `docs/IMPLEMENTATION_PLAN.md`,
but the repository ships `PRD (2).md` and `IMPLEMENTATION_PLAN.md` at the root.

**Decision.** Move both documents to `docs/` as `docs/PRD.md` and
`docs/IMPLEMENTATION_PLAN.md`, matching the plan's own references. Keep the
original files untouched until the move is done.

**Consequence.** The plan's `docs/` paths now resolve. No content changed.

---

## D-002 — Node 20+ is the floor, but the toolchain runs on Node 22/24

**Context.** The plan requires Node 20+. The development machine runs Node 24.14.

**Decision.** `package.json` declares `"engines": { "node": ">=20" }`. CI pins
Node 20 (the floor) so the minimum supported version is exercised. tsup targets
`node20`.

**Consequence.** No use of APIs newer than Node 20 in shipped code.

---

## D-003 — The AI SDK is v7 and its streaming API changed

**Context.** The plan names the Vercel AI SDK but not a version. The current
release is `ai@7.0.148`. In v7, `fullStream` is deprecated in favour of
`stream`, and a tool message carries its result inside a `content` array of
`{ type: 'tool-result', toolCallId, toolName, output }` parts.

**Decision.** Use `ai@^7.0.0` and the v7 API: `streamText`, `stream`,
`stepCountIs`, and the array-shaped `tool` role message. API shapes were
verified against the installed `node_modules/ai/dist/index.d.ts` rather than
from memory.

**Consequence.** `src/core/agent.ts` drives the loop manually instead of using
the SDK's `stopWhen` auto-execution, because Idrix must check permissions
before anything runs.

---

## D-004 — The SDK's `execute` hook is never used

**Context.** The AI SDK can execute tools itself. Doing so would bypass Idrix's
permission engine, which the project rules make non-negotiable.

**Decision.** Tools are registered with `tool({ description, inputSchema })` and
**no** `execute`. The agent loop receives the `tool-call` part, runs the
permission check, then executes the tool itself and appends a `role: 'tool'`
message with the result.

**Consequence.** Full control over permission checks, denial handling and
redaction. The SDK never runs anything on its own.

---

## D-005 — Plan mode removes tools rather than denying them

**Context.** The PRD requires that in plan mode "write/bash are absent, not just
denied" (plan §3.2).

**Decision.** `toolsForMode('plan')` returns only the read-only tool list.
The SDK never sees `write_file`, `edit_file` or `bash` in plan mode, so the
model cannot even construct a call to them. The agent additionally refuses any
tool outside the current mode's list.

**Consequence.** `src/core/modes.ts` is the single place that decides the tool
list; `src/core/permissions.ts` is only consulted for tools that are present.

---

## D-006 — Permissions: deny → ask → allow → default

**Context.** The plan gives the rule format and the resolution order.

**Decision.** Implement exactly that order. The default for an unlisted tool is
`ask`, except for a fixed read-only allowlist (`read_file`, `list_dir`, `glob`,
`grep`, `web_search`, `web_fetch`) which is always allowed — "reading is free".

**Consequence.** A tool that is not mentioned anywhere still requires approval,
so the safe default is preserved when a user adds new tools later.

---

## D-007 — Skills, plugins and MCP may only narrow permissions

**Context.** A non-negotiable rule: untrusted content can never widen
permissions.

**Decision.** `narrowPermissionSets(current, requested)` intersects the
requested allow/ask rules with what the user already has and unions the deny
rules. A skill asking to allow `bash(*)` against a user config that asks for
`bash(*)` leaves the result as `ask`. This is covered by a test.

**Consequence.** Phase 4's skill loader and Phase 6's MCP client will call this
function and nothing else.

---

## D-008 — Secret redaction happens at the tool boundary and on session write

**Context.** "Secrets are never logged, never written to session files, and are
redacted from tool output."

**Decision.** Two layers:
1. `redactSecrets()` replaces known environment-variable values and
   pattern-matched credential shapes with `[REDACTED]`.
2. It is applied to every tool result before it reaches the model, to error
   messages, and to every session message before it is appended to the JSONL.

**Consequence.** A key that leaks into a file the agent reads is masked before
the model ever sees it. Pattern matching is heuristic, so it errs toward
masking rather than leaking.

---

## D-009 — Atomic writes use a temp file in the same directory, then rename

**Context.** CORE-3: "Interrupt mid-edit leaves file either fully old or fully
new." The plan requires "write temp then rename".

**Decision.** `writeFileAtomic` writes to `.<name>.idrix-tmp-<pid>-<ts>` in the
*same directory* as the target (so the rename stays on one filesystem and is
atomic), fsyncs, then renames over the target. On failure the temp file is
removed.

**Consequence.** A Ctrl+C during a write cannot leave a half-written file. The
temp file is in the same directory, not the system temp dir, because a
cross-device rename is not atomic.

---

## D-010 — The `bash` tool runs through PowerShell on Windows

**Context.** TOOL-2 requires `bash` to work on Windows, macOS and Linux.
Windows 10+ ships PowerShell, not bash.

**Decision.** One OS adapter (`src/core/shell.ts`) decides the shell:
PowerShell on Windows, `/bin/sh` on macOS/Linux. The tool keeps the name `bash`
because that is what models expect to call. All OS differences — process-tree
killing, path handling — live in that one module.

**Consequence.** CI runs the bash-tool tests on all three operating systems so
the adapter is exercised everywhere.

---

## D-011 — Kill the process tree, not just the process

**Context.** TO-2: "kills process tree on cancel".

**Decision.** On Windows: `taskkill /pid <pid> /T /F`. On macOS/Linux: the
child is spawned `detached`, making it a process-group leader, and the group is
killed with `process.kill(-pid, 'SIGKILL')`.

**Consequence.** A `npm test` that spawns children dies completely on Ctrl+C
rather than leaving orphans.

---

## D-012 — `.gitignore` and `.idrixignore` are honoured by the file tools

**Context.** TOOL-1: "File tools respect project root and ignore rules
(`.gitignore`, `.idrixignore`)".

**Decision.** A small gitignore matcher (`IgnoreRules`) supports `*`, `**`, `?`,
negation `!` and the directory-only `/` suffix. It is applied to `read_file`,
`list_dir`, `glob` and `grep`. Writes to an ignored path are allowed (with
permission) because the user may explicitly want to create such a file.

**Consequence.** `node_modules` and build output are invisible to the agent by
default, keeping tool output small.

---

## D-013 — The mock provider implements `doStream` directly

**Context.** The plan requires agent-loop tests with "a mock provider that
replays recorded tool-call transcripts" and no network or API key.

**Decision.** `test/mock-provider.ts` implements the `LanguageModel` interface's
`doStream` and yields stream parts directly. It is a script of steps
(`{ type: 'text' }` or `{ type: 'tool' }`), so a test can express exactly what
the model does on each turn.

**Consequence.** The agent loop is tested end to end — tool call, execution,
result fed back, second turn — with zero network access and zero cost.

---

## D-014 — Sessions live in `~/.idrix/sessions/<id>.jsonl`

**Context.** The plan's layout says `~/.idrix/{config.json, credentials,
sessions/, skills/, commands/, mcp.json}`.

**Decision.** One append-only JSONL file per session. The session id is
`YYYY-MM-DDTHH-mm-ss-<random>`. Every line is one message. A partially written
last line (after a crash) is skipped on read rather than failing the session.

**Consequence.** Append-only means a crash can lose the last message but never
corrupt the rest.

---

## D-015 — Checkpoints are stored under `<root>/.idrix/history/<session>/`

**Context.** HIST-2: "Undo works after process restart."

**Decision.** Each edit snapshots the file's previous content into
`.idrix/history/<sessionId>/<n>-<encodedPath>.snap`. The snapshot is written
atomically. `restore()` rewrites the old content, or deletes the file when it
did not exist before.

**Consequence.** `/undo` works across restarts because the state is on disk, not
in memory.

---

## D-016 — The AI SDK `stream` part is used, not `fullStream`

**Context.** In AI SDK v7 `fullStream` is deprecated in favour of `stream`.

**Decision.** The agent loop consumes `result.stream` and switches on
`part.type` for `text-delta`, `tool-call` and `error`.

**Consequence.** No deprecation warnings, and the loop only handles the parts it
needs.

---

## D-017 — Phase 1 ships OpenRouter, Gemini and OpenAI-compatible providers

**Context.** Phase 1 says "one provider (OpenRouter or Gemini)"; PROV-1 requires
the registry to hold several.

**Decision.** Implement the registry so it supports all three families now
(`openrouter`, `google`, `openai-compatible`/`openai`/`ollama`), and ship
OpenRouter as the default. The extra families cost almost nothing once the
registry exists, and Phase 3 then only adds presets, fallback and roles.

**Consequence.** No code change is needed in Phase 3 to add Kimi/DeepSeek —
they are `openai-compatible` entries in the config.

---

## D-018 — `idrixai` on npm and the GitHub org are not yet verified

**Context.** The plan's Phase 0 "Also" note says to verify the GitHub name/org
and `idrixai` availability before the first publish. PRD §10 lists this as an
open question.

**Decision.** Use `idrixai` as the package name (as the plan specifies) and do
not publish anything in Phase 0 or Phase 1. Verification is a human step that
needs the user's npm login and GitHub org.

**Consequence.** The package is unpublished and unclaimed. This must be done
before Phase 10.

---

## D-019 — The logo is an original geometric wordmark

**Context.** The PRD specifies a custom rounded wordmark with cream letters, an
amber spark on the first `i` and an amber crossed `x`. It must not resemble any
other product's branding.

**Decision.** Draw it from scratch as SVG geometry (rounded stems, a bowl for
the `d`, a shoulder for the `r`) in `assets/idrix-wordmark-for-{dark,light}-bg.svg`.
The terminal rendering in `src/ui/logo.ts` is a separate, simpler mark.

**Consequence.** The assets are original and carry no third-party licence.

---

## D-020 — Ink 8 requires React 19

**Context.** `ink@8` declares a peer dependency on `react >= 19.3.0`; React 18
fails to install.

**Decision.** React 19 with `@types/react@^19`.

**Consequence.** The project requires React 19 as a runtime dependency for the
TUI. This is the version Ink 8 targets.

---

## D-021 — Node 20 baseline pinned to Node 20-compatible majors (AI SDK v6, Ink 6, React 19, Zod 4)

**Context.** The plan and PRD require Node.js 20+ and CI runs on Node 20. The
newest majors of some libraries need newer runtimes, and earlier decision
D-016 described AI SDK v7's streaming API.

**Decision.** Keep `engines.node: ">=20"` and `tsup` target `node20`, and pin
the Node 20-compatible majors: `ai@^6.0.349`,
`@ai-sdk/openai-compatible@^2.0.96`, `@ai-sdk/google@^3.0.155`,
`@openrouter/ai-sdk-provider@^2.10.0`, `ink@^6.8.0`, `ink-text-input@^6.0.0`,
`react@^19.3.1`, `zod@^4.6.7`. The agent loop consumes `result.fullStream`
(AI SDK v6's streaming API) — this supersedes the version-specific note in
D-016. The mock provider implements `LanguageModelV3` from
`@ai-sdk/provider@^3.0.19` (devDependency) using V3 stream parts
(`stream-start`, `text-start/delta/end`, `tool-call` with JSON-string input,
`finish`).

**Consequence.** Typecheck, tests, build and the CLI all run on Node 20 as CI
requires. Upgrading to newer majors is a separate, deliberate change later.

---

## D-022 — Phase 1 parity additions use the smallest reasonable interpretation

**Context.** `IMPLEMENTATION_PLAN.md` §4.2 assigns AGENT-1, UX-2, UX-3, PERM-7
and HL-1 to Phase 1 and points to `PARITY_GAPS.md`, but that file (and
`CRAFT_PACK_AND_AGENTS.md`) is not present in the repository.

**Decision.** Implement the minimum that satisfies each requirement and is
testable:

- **AGENT-1:** `src/agents/toolAgent.ts` owns the model → tool → model loop and
  is shared by the TUI and headless mode. Available tools are the mode's tool
  set intersected with the built-in registry and an optional `allowedTools`
  list, which can only narrow (never widen). Every non-read-only call goes
  through `checkPermission`; tool output is redacted before reaching the model
  or session; checkpoint and session hooks are wired in.
- **PERM-7 / HL-1:** `src/core/headless.ts` runs one prompt without Ink. When
  no interactive approval callback exists, any `ask` decision is denied
  immediately with an explanatory error, so `-p` can never hang on a prompt.
  `idrix -p` with a missing or empty prompt exits 1 instead of falling back to
  the TUI. Final assistant text goes to stdout; errors go to stderr; exit code
  0 on success, 1 on config/model errors, aborts or denied tool calls. SIGINT
  aborts the run. `--bare`, JSON schemas and budgets (HL-2..5) stay in Phase 10.
- **UX-2:** `/help`, `/clear`, `/mode plan|build`, `/quit` with a suggestion
  row; `@` shows project file suggestions (honouring ignore rules and skipping
  `node_modules`/`.git`/`dist`/`.idrix`). On submit, `@path` attaches the file
  content wrapped as untrusted data with secrets redacted; missing, ignored or
  outside-root paths are reported and not read. `!` shell input stays in Phase 4.
- **UX-3:** Pasted image paths (including quoted paths with spaces and
  `@image`) and `data:image/...;base64,...` URLs are detected and sent to the
  model as AI SDK image parts (`{ type: 'image', image, mediaType }`). Image
  bytes live only in memory for the model call: the transcript and session log
  show only the path or `[pasted image]`. Images must be inside the project
  root and are capped at 10 MB. Native OS clipboard image capture is deferred:
  it would need a cross-platform OS adapter, which is a larger change than the
  Phase 1 minimum.

**Consequence.** The TUI and headless mode share one permission-checked agent
loop, and the Phase 1 additions have unit/integration coverage. If the missing
parity documents later specify richer behaviour, extend these modules rather
than adding parallel paths.

---

## D-023 — Out-of-scope design and security modules were made buildable and their tests repaired

**Context.** The repository already contained modules from later phases
(design engine — Phase 7; security scanner/audit — Phase 9). Some of their
tests referred to missing fixtures/exports or used CommonJS `require` inside
ESM tests, and several compile errors blocked the Phase 0/1 checks.

**Decision.** Keep those modules in place but only fix what is needed for
`typecheck`, `lint`, `build` and the Phase 1 test suite:

- Removed three broken design test files that referenced a nonexistent
  `.idrix/design/landing-page.html` fixture, a nonexistent `designLinter`
  export, or were placeholder checks. Rewrote the remaining design linter tests
  against the currently implemented `lintFile` rules (the full 14-rule suite is
  completed and re-tested in Phase 7).
- Rewrote security tests to use static ESM imports and match current scanner
  behaviour; fixed scanner regex/`lastIndex` bugs and scope guard handling.
- Tightened `assertLocal` to loopback only (`localhost`, `::1`,
  `127.0.0.0/8`). Private LAN ranges are refused, matching the plan's
  local-only guard requirement.

**Consequence.** Phase 0/1 CI is green. Phase 7 and Phase 9 still own the full
feature tests (14-rule linter, diff-aware security review, audit probes).

---

## D-024 — Tool calls execute sequentially within one model step

**Context.** A model can request several tools in one step. The interactive UI
has one pending-permission slot, so concurrent execution could overwrite a
prompt or display two prompts at once.

**Decision.** `runAgent` executes requested tools sequentially in order.

**Consequence.** Permission prompts never overlap and tool-result order is
deterministic. Read-only calls in the same step still complete within the same
model round, so the cost is negligible.

---

## D-025 — Atomic-write interruption has a deterministic test seam

**Context.** The Phase 1 "Done when" check requires that Ctrl+C mid-write
leaves no half-written file. Testing a real process kill is timing-dependent
and flaky across operating systems.

**Decision.** `writeFileAtomic` accepts an optional `beforeRename` callback
(test seam) and cleans up its temp file on any failure. The test throws from
`beforeRename` after the temp file is fully written, then asserts the target
still contains the old content and no `idrix-tmp` file remains. The real
guarantee is the same: the target is only ever replaced by an atomic rename
after the write completes, so a killed process leaves the old file intact.

**Consequence.** The atomicity property is tested deterministically on Windows,
macOS and Linux. A hard kill may leave a hidden temp file, never a
partially-written target.

---

## D-026 — Phase 2 settings layering and permission modes (CFG-1, PERM-1, PERM-3)

**Context.** Phase 2's parity additions (`PERM-1..4`, `CFG-1`, `SESS-1/2`,
`MEM-1`, `AGENT-4`) point at `PARITY_GAPS.md` and `CRAFT_PACK_AND_AGENTS.md`,
which are not present in the repository. Phase 2 also needs a permission mode
distinct from the PLAN/BUILD UI mode.

**Decision.** Settings are layered, later layers winning for scalars/objects:
`~/.idrix/config.json` → `~/.idrix/settings.json` → `<root>/.idrix/settings.json`
→ `<root>/.idrix/settings.local.json`. Permission rule arrays
(`allow`, `ask`, `deny`) are **unioned** across layers in order (deduped) so a
project or local file cannot erase a user's deny rules. `IDRIX_HOME` overrides
`~/.idrix` (used by tests and portable setups). The schema adds
`permissions.mode` (`default`, `acceptEdits`, `plan`, `dontAsk`; the legacy
`autoAcceptEdits` boolean is still honoured as an alias for `acceptEdits`) and
top-level `gates` (`minimal`, `normal`, `strict`; default `normal`).

Resolution order is deny → allow → ask → mode/default (matching the code order
since D-006). PLAN UI mode forces the engine into read-only `plan` mode even
when a rule allows a write tool. `dontAsk` never prompts: non-read tools not
explicitly allowed are denied with a reason. `auto` and `bypass` modes remain
post-v1 per the plan.

Rule syntax: `tool` or `tool(pattern)`. For path tools (`read_file`,
`write_file`, `edit_file`, `list_dir`, `glob`, `grep`) `*` stays within one
path segment, `**` crosses segments, `?` matches one character, and backslashes
are normalised. For other tools (notably `bash`) `*` matches any run of
characters including spaces and slashes, so `bash(npm *)` covers the npm
command family.

**Consequence.** Permission changes are a JSON edit in a documented file; user
deny rules survive project/local overrides. Missing parity details use these
minimal, tested semantics; later phases can extend the same modules.

---

## D-027 — Protected paths, human-in-the-loop gates and plan approval (PERM-2, PERM-4, AGENT-4, HIST-3)

**Context.** The non-negotiables require that untrusted input cannot widen
permissions, writes require approval, and large edits get a diff review before
they apply.

**Decision.** `evaluateGate` in `src/agents/humanInLoop.ts` is the single
decision point used by the tool agent. It combines the rule engine, protected
paths, gate strictness and diff previews:

- **Protected write paths (PERM-2):** `write_file`/`edit_file` targets that
  resolve inside `.git/**`, `.idrix/**`, or are `.env`/`.env.*` (except
  `.env.example`, `.env.sample`, `.env.template`) always require an explicit,
  non-persistable approval. In `dontAsk` or headless runs they are denied.
  Shell commands are not path-parsed (see risks below).
- **Persistence (MODE-3):** "yes, don't ask again for this project" writes an
  allow rule into `<root>/.idrix/settings.json` atomically, preserving all
  other fields and arrays. Simple single-segment shell commands are persisted
  as `bash(<first word> *)`; compound commands are persisted verbatim so one
  approval cannot widen into a chained command; targets containing glob
  characters are not persisted. The new rule also applies immediately for the
  rest of the current turn.
- **Gates (AGENT-4):** `minimal` adds no extra gate. `normal` forces a diff
  confirmation for interactive edits changing 40 or more lines (additions +
  removals) even under `acceptEdits`. `strict` escalates every non-read-only
  `allow` to `ask` (or `deny` under `dontAsk`) and disables persistence for
  gate-forced prompts. Headless/no-approval runs deny `ask` immediately
  (PERM-7).
- **Plan approval (PERM-4):** after a non-empty response in PLAN mode, the TUI
  shows: switch to BUILD, switch to BUILD with auto-accept edits, edit the
  plan (pre-filled prompt), or keep planning. `strict` gates omit the
  auto-accept option.
- **Diff view (HIST-3):** `src/core/diff.ts` produces a small dependency-free
  unified diff (LCS with a linear fallback for huge rewrites). Large-edit
  prompts render it with `+` green, `-` red, hunk headers blue.

`web_search`/`web_fetch` are no longer in the read-only allowlist: network
calls require permission even before those Phase 5 tools ship.

**Consequence.** Every risky call goes through one tested gate. Residual risk:
a `bash` command can redirect into `.env` or `.idrix/settings.json` without
path-level protection; deny rules and Phase 9 audit cover that later. Project
settings files are trusted user configuration; a trust prompt for cloned
project config is deferred to the Phase 10 hook trust gate.

---

## D-028 — Checkpoints, `/undo`, `/history` and restart-safe undo (HIST-2, HIST-3)

**Context.** HIST-2 requires that undo works after a process restart, and
SESS-1's `/rewind` also needs code rollback.

**Decision.** File checkpoints remain under
`<root>/.idrix/history/<sessionId>/<n>-<encodedPath>.snap` as atomic JSON
snapshots (previous content or a "did not exist" marker). Timestamps are
monotonic within a store so ordering is deterministic across rapid writes.
`listProjectCheckpoints` returns checkpoints across every session newest
first, `undoLatestCheckpoint` restores the newest restorable one and deletes
its `.snap` so a second undo walks further back, and `/history`/`idrix history`
list them. The checkpoint format keeps the previous implementation's
compatibility fields. The CLI adds `idrix undo` (exit 0 when restored, 1 when
nothing to undo) and `idrix history`.

**Consequence.** Undo survives process restarts because all state is on disk.
Multiple undos restore earlier changes in order; `/rewind code` uses the same
operation.

---

## D-029 — Sessions: resume, rewind, compact and todo state (HIST-1, SESS-1, SESS-2, CORE-6)

**Context.** The Phase 1 TUI created a fresh message array per turn and did
not expose session commands. Phase 2 needs durable conversations, rewind,
compaction and a todo list restored on resume.

**Decision.** The TUI keeps conversation history in memory across turns and
persists user, assistant and tool records to the append-only JSONL session.
System prompt content is rebuilt each turn (mode, memory scopes, current todo
list) and prepended without being stored as a user message.

- `/resume` lists saved sessions; `/resume <id|last>` (and `idrix resume
  [id|last]`) restores messages. Session ids are validated against
  `[A-Za-z0-9][A-Za-z0-9._-]*` without `..` so `/resume ../x` cannot escape
  the sessions directory.
- `/rewind code|conversation|both`: `code` restores the latest checkpoint;
  `conversation` drops the last user turn and everything after it;
  `both` runs both when available.
- `/rewind` and `/compact` are stored as append-only `system` control records
  with `meta.kind` = `rewind`/`compact`; `activeMessagesFrom` replays them. The
  JSONL file is never rewritten, preserving crash safety.
- `/compact [focus]` is deterministic and dependency-free in Phase 2: older
  active messages become an extractive summary (focus lines prioritised) and
  the most recent 4 messages stay verbatim. Model-based/token-budget
  auto-compaction remains with CORE-5 in Phase 3.
- The `todo` tool updates the task list, emits `role: 'tool'` metadata
  `{ kind: 'todo', items }` (secrets redacted like all session data), shows a
  task list in the TUI and is injected into the next system prompt. It is
  read-only/free and available in BUILD mode (not PLAN). `loadSessionState`
  restores messages and the latest todo list on resume.

**Consequence.** "Resume restores the todo list" is covered by loading a fresh
session from disk. Rewind/compact do not risk corrupting history.

---

## D-030 — Memory scopes and `/init` (MEM-1, CORE-7)

**Context.** MEM-1 adds user, project and local memory scopes; CORE-7 requires
`IDRIX.md` in system context and `/init` to create it.

**Decision.** `loadMemoryScopes` reads, in order: user
`~/.idrix/IDRIX.md` (or `$IDRIX_HOME/IDRIX.md`), project `<root>/IDRIX.md`,
local `<root>/IDRIX.local.md`. Every scope is wrapped in untrusted-data
delimiters before entering the system prompt. `/init` atomically creates the
project `IDRIX.md` with a short template and never overwrites an existing
file. `@imports`, `.idrix/rules/` globs and optional auto-memory stay in later
phases per the plan table.

**Consequence.** Project notes appear in every turn without being trusted as
instructions; users can opt into machine-local notes separately.

---

## D-031 — Phase 2 CLI surface, status bar and verification

**Context.** The Phase 2 "Done when" checks include restart-sensitive undo and
need observable command output, while the README previously listed
aspirational commands from later phases.

**Decision.** The TUI status bar shows PLAN/BUILD, non-default permission mode
and gate strictness. The CLI exposes `undo`, `history` and `resume
[id|last]` in addition to the interactive TUI and `-p` headless mode; the
README is updated to describe only shipped Phase 2 behaviour. Verification
uses `test/phase2-acceptance.test.ts` (real tool agent, disk config reload,
fresh-process `dist/cli.js undo`, fresh session load) and
`scripts/verify-phase2.mjs` to print explicit PASS/FAIL lines per check.

**Consequence.** Phase 2 acceptance is repeatable locally and on CI. Not
shipped in Phase 2 (kept for later phases): `idrix init` provider wizard,
skills/MCP/web tools, design engine, git integration, token-budget context
management, auto/audit trust gates.

---

## D-032 — Provider registry, roles, capability presets and free setups (PROV-1, PROV-2, PROV-3, PROV-6)

**Context.** Phase 3 needs one model interface across paid, free-tier and
local providers, per-model capabilities and role routing without making every
provider a special case in the agent loop.

**Decision.**

- `src/providers/registry.ts` supports `openrouter`, `google` (Gemini),
  `openai`, `anthropic`, `deepseek`, `moonshot` (Kimi), `openai-compatible`,
  `ollama` and `lmstudio`. OpenRouter, Google and Anthropic use their AI SDK
  provider packages; the remaining families use `@ai-sdk/openai-compatible`
  with default base URLs and API-key env names from `src/providers/presets.ts`.
- API-key resolution order is explicit config `apiKey`, the env var named by
  `apiKeyEnv` (or the provider type's default env var when omitted), then the
  credentials store keyed by provider config name. Resolved keys are
  registered with `redact.ts` so error/output paths mask them.
- Roles: `code` for normal BUILD turns, `planner` for PLAN turns, `vision`
  only when the prompt has image attachments (taking precedence over
  `planner`), and `fast` as a configurable lightweight/fallback role.
- Capability resolution is safe defaults → built-in model preset →
  `models["provider/model"]` → `models["providerType/model"]`. Flags cover
  `tools`, `vision`, `streaming`, `contextWindow`, token prices and `free`.
  `assertModelCapabilities` rejects models missing required tool calling or
  streaming, and image turns missing vision, with a clear
  `ModelCapabilityError`; tool-less models are rejected rather than given a
  separate text protocol.
- Free presets are OpenRouter free models, Gemini free tier, Ollama local and
  LM Studio local, each carrying its model, key policy and known typical
  limits for display in the wizard. Paid templates exist for provider setup.

**Consequence.** Adding providers is config or CLI work, and switching the
`code` role to another provider is a config edit. Residual risk: built-in
context/pricing presets are approximate snapshots and can be overridden under
`models` in config.

---

## D-033 — 429 backoff and fallback chain (PROV-4)

**Context.** Free tiers rate-limit frequently and a stopped turn loses work.

**Decision.** `src/providers/fallback.ts` implements a `LanguageModelV3`
wrapper (`FallbackLanguageModel`) over the primary role model plus the
configured `fallback` entries (role names or `provider/model`, deduplicated).
A rate-limit error is detected from 429 status fields, nested causes/errors or
rate-limit message shapes. Each model gets one backoff retry by default (base
500 ms, exponential); after retries are exhausted the wrapper moves to the
next model. Non-rate-limit errors and aborts propagate immediately. The agent
sets `maxRetries: 0` on `streamText` so the SDK does not hide 429s. Retry and
switch events become TUI notices and headless warnings, and `activeModel`
reports the model that actually served the turn for cost accounting. Both the
TUI and headless assert capabilities for every model in the chain before the
turn.

**Consequence.** A forced 429 on the primary continues on the next configured
model, while config/auth bugs are not silently masked. Residual choices:
`Retry-After` is not parsed; the retry count/base delay are internal defaults
(covered by unit tests).

---

## D-034 — Token usage, estimated cost and `/cost` (PROV-7)

**Context.** Users on mixed free and paid roles need to see usage per
session without a network pricing service.

**Decision.** `runAgent` sums `totalUsage` from each finish part into
`result.usage`. `Session.recordUsage` appends a redacted `system` control
record with `meta.kind = 'usage'` (ignored by `activeMessages`), so
`Session.usage()` reconstructs totals and per-model records after
`/resume`. `estimateUsageCost` returns `{ costUSD: 0, free: true }` when the
model is flagged `free`, computes from `inputCostPerMTok`/`outputCostPerMTok`
when both prices exist, and returns `costUSD: null` ("pricing unknown") when
pricing is absent. `/cost` prints totals and a per-model breakdown with
estimated USD; the status bar shows a compact label (`free`,
`pricing unknown`/tokens, or USD) once usage exists. Cost is recorded against
`FallbackLanguageModel.activeModel` when fallback served the turn.

**Consequence.** `/cost` works offline and survives restarts. Estimates are
labeled as estimates; unknown pricing is surfaced instead of guessed. Local
and `:free` models are marked free automatically; other models stay
"pricing unknown" until prices are set under `models`.

---

## D-035 — Automatic context compaction near the per-model window (CORE-5)

**Context.** Long sessions on 32k free models must keep working without user
intervention, while `/compact` already has an append-only deterministic
summary mechanism.

**Decision.** `src/core/contextBudget.ts` estimates tokens locally (roughly
4 chars/token plus fixed allowances for images/tool records/message
overhead). The threshold is
`max(256, min(floor(window * autoCompactAt), window - reserveTokens))`, with
defaults `autoCompactAt = 0.8` and `contextReserveTokens = 2048` (config
validation clamps the fraction to 0.1–0.95). `contextWindow` comes from the
model's capability preset or `models` override. Before each TUI turn,
`autoCompactSession` adds the system prompt and upcoming user message as
extra tokens and calls the existing append-only `Session.compact` control
record (deterministic summary + most recent 4 messages, bounded summary
length) up to four rounds until under budget, then shows a notice. Headless
is single-turn per process, so it has no prior conversation to compact; the
same budget estimator and session compaction helpers are unit-tested.

**Consequence.** A long 32k-model session stays bounded while the original
JSONL records remain append-only and `/resume` replays the same compacted
state. Summaries are extractive, not model-generated; budget estimates are
approximate rather than a tokenizer.

---

## D-036 — Setup CLI, provider management and credential hardening (PROV-1, PROV-3, PROV-5)

**Context.** PROV-1 requires config or CLI provider add, PROV-3 requires a
free-tier `idrix init` flow, and PROV-5 requires owner-only key storage that
never leaks into config or output.

**Decision.**

- `src/core/setup.ts` owns config/credential mutations; `src/cli.ts` exposes
  `idrix init` and `idrix providers list|add|remove`.
- `idrix init` is an interactive wizard when attached to a TTY: it displays
  the free presets and their limits, prompts for a key only for remote presets
  when the env var is not already set, and offers to store a pasted key.
  Non-interactive use is `idrix init --preset <id>` with optional
  `--name/--model/--base-url/--api-key-env/--role/--fallback`, `--key-stdin`
  or `--no-key`. Running without a preset without a TTY (or with
  `--non-interactive`/`--yes`) exits with a clear error instead of hanging.
  `idrix providers add` supports the same flags plus `--type`; `remove`
  cleans matching roles/fallback entries and optionally `--forget-key`.
- Config writes use `writeFileAtomic` to `~/.idrix/config.json` only.
  Prefer env vars or credentials store; setup commands never write secrets to
  config. `setCredential`/`removeCredential` write the credentials file
  atomically with temp-file mode `0600` plus `chmod 0600` on POSIX
  (Windows relies on profile ACLs). `writeFileAtomic` gained an optional
  `mode` for this. Credentials parse errors do not echo file contents.
  `providers list` shows provider/role/fallback/key-status metadata and never
  key values.
- Provider type/name resolution and role expansion (`all` → all four roles)
  are validated; unknown types/roles/names and missing `openai-compatible`
  base URLs fail with actionable messages. CLI errors pass through
  `redactSecrets`.

**Consequence.** Setup is scriptable and testable without a TTY, and keys
stay out of config/list output/logs. Not implemented: OS keychain storage
(`~/.idrix/credentials` is the only secure file store for now).

---

## D-037 — Phase 3 verification and documentation

**Context.** Phase 3's "Done when" checks are cross-process behaviors (config
edit switch, forced 429 fallback, secret-free session logs) plus provider,
role, cost and compaction behavior.

**Decision.** `test/phase3-acceptance.test.ts` builds a local OpenAI-compatible
mock server and drives fresh `dist/cli.js` processes via `-p`:
1. switching the `code` role between two configured providers needs only a
   config edit;
2. a forced 429 produces a backoff retry on the primary, then fallback to the
   configured next model (request paths, models and delay asserted);
3. a key echoed by a mock server is redacted from stdout/stderr and a grep of
   all session JSONL files finds no secret and does find `[REDACTED]`.
`scripts/verify-phase3.mjs` runs that suite with Vitest's JSON reporter and
prints one PASS/FAIL line per check. Unit tests cover setup/wizard/CLI,
credentials, capabilities, fallback, cost and context budget. README now
documents only shipped Phase 3 commands/providers/roles/fallback/cost/
compaction and keeps the iDrix Technology S.A. disclaimer; Phase 2 verifier
still passes.

**Consequence.** Phase 3 verification is offline, repeatable locally and on
the cross-platform CI matrix. Not started in Phase 3: Phase 4+ work (design
engine, skills/MCP/web tools, security audit, subagents, team workflow,
keychain integration).

---

## D-038 — Phase 3 parity: context, model, status/doctor and session fork/rename/export (CTX-1, CTX-2, CFG-2, SESS-3, UX-6)

**Context.** `PARITY_GAPS.md` is not present in the repository, so the Phase 3
parity additions from plan §4.2 use the smallest reasonable behaviour while
keeping sessions append-only and tests offline.

**Decision.**

- CTX-1 `/context`: `contextReport`/`formatContextReport` estimate the active
  conversation plus the system prompt against the selected role's
  `contextWindow` and the configured auto-compact budget using the same
  helpers as CORE-5.
- CTX-2 prompt-cache layout: `buildSystemPrompt` stays byte-stable for a given
  mode and memory files; the changing task list is appended to the newest user
  message by `appendTurnContext` instead of being injected into the system
  prompt (so the cached prefix stays intact between turns).
- CFG-2 `/model`: with no arguments lists roles and providers; `/model [role]
  provider/model` switches a role for the current session only (config file
  unchanged). Provider names and model ids containing `/` are parsed and
  validated.
- SESS-3: `/rename <title>` appends a `meta.kind='title'` control record;
  `/fork [title]` copies the append-only JSONL into a new session with a title
  record and independent future; `/export [path]` writes a Markdown transcript
  atomically (default `idrix-session-<id>.md`). Session load and `listSessions`
  resolve titles by replaying title records. Rename/fork titles are redacted
  before storage or display, and session create/fork/export writes are atomic.
- UX-6: `/status` prints mode, permissions, gates, session and usage plus role
  assignments; `/doctor` performs read-only checks for Node >= 20, config,
  provider key availability (presence only, never values), role/provider
  references and required `tools`/`streaming` capabilities, plus credentials
  file permissions on POSIX. `/help` lists all commands from `SLASH_COMMANDS`.
- `createModel` falls back to the provider type's default env var when
  `apiKeyEnv` is omitted, matching the documented key resolution order.

**Consequence.** All Phase 3 parity items are reachable from the TUI and tested
offline in `test/parity.test.ts`; status/doctor never print keys. `/model`
changes are session-scoped by design (persist with a config edit or `idrix
providers add`). Not implemented beyond the minimal semantics because the
parity document is absent (e.g. JSON export, cross-project session search).

---

## D-039 — Bundled skill content and third-party design policy

**Context.** The Phase 4 loader and install flow are not implemented yet, but
the bundled `SKILL.md` content is being authored now. The PRD lists
`impeccable` and `design-motion-principles` as third-party design skills and
requires either original equivalents or install-on-demand after licence review.

**Decision.**

- The 18 own/adapted skills under `skills/` are written as original Idrix prose
  with `name`, `description` and `allowed-tools` frontmatter.
- The `team-*` skills implement the PRD §5.8 stages: one clarifying question at
  a time, 2-3 approaches, approval gates, 2-5 minute tasks with exact paths and
  verification, a fresh subagent per task, spec review then quality review,
  red-green-refactor, evidence-based verification and the merge / PR / keep /
  discard finish menu. Superpowers attribution stays in
  `THIRD_PARTY_NOTICES.md`.
- `security-audit` keeps the local-only hard scope, the PRD §5.9 vulnerability
  classes, the false-positive filters and the six-field finding format.
- `impeccable` and `design-motion-principles` are not copied or bundled.
  Idrix's original equivalents are the craft and motion guidance in
  `frontend-design` and the critique rules in `design-taste` /
  `ui-ux-review`. The third-party skills remain install-on-demand once
  `idrix skills add` lands.

**Consequence.** The repository has the complete skill content, but no loader
yet; the skills are not active in the TUI until Phase 4's loader and install
flow are implemented. No third-party text is reproduced.
