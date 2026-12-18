# Idrix

> **Disclaimer:** Idrix is an independent project and is **unrelated to iDrix Technology S.A.** (Ecuador), which exists as a separate company.

Idrix is a free, open-source, terminal-based AI coding agent for macOS, Linux and Windows. It works with your own API keys through OpenRouter, Google or any OpenAI-compatible endpoint. It has read-only PLAN and permission-gated BUILD modes, persistent sessions, file checkpoints and undo, project memory and layered permission rules. Design engine, skills, MCP and security review are on the roadmap.

## Install

```sh
npm install -g idrixai
```

Requires Node.js 20 or newer.

## Quick start

```sh
cd my-project
idrix            # launch the interactive TUI
idrix -p "Create hello.ts that prints hi"   # headless mode
```

In headless mode (`-p`) Idrix never waits for an approval prompt: writes,
commands and network calls must be allowed by your settings or they are denied
and the process exits non-zero.

## Commands

| Command | Description |
|---|---|
| `idrix` | Launch the interactive TUI |
| `idrix -p "prompt"` | Headless mode: run one prompt, print the result and exit |
| `idrix undo` | Restore the latest file checkpoint in this project |
| `idrix history` | List file checkpoints for this project |
| `idrix resume [id\|last]` | Resume a saved session in the TUI |
| `idrix --version` | Print the version |
| `idrix --help` | Show help |

Inside the TUI:

| Input | Action |
|---|---|
| `shift+tab` | Switch between PLAN and BUILD modes |
| `esc` | Interrupt the current turn |
| `/help` | List every command |
| `/mode plan\|build` | Switch mode explicitly |
| `/resume [id\|last]` | List or restore a saved session (messages and task list) |
| `/undo` | Restore the latest file checkpoint (works after restart) |
| `/history` | List file checkpoints |
| `/rewind code\|conversation\|both` | Undo the latest code change, last conversation turn, or both |
| `/compact [focus]` | Summarise older turns and keep recent ones |
| `/init` | Create the project `IDRIX.md` memory file |
| `/clear` | Clear the conversation view |
| `/quit` | Exit |

## Modes and permissions

**PLAN** mode exposes read-only tools only; write and shell tools are not
offered to the model. When a plan is ready you can switch to BUILD, switch to
BUILD with auto-accept edits, edit the plan, or keep planning. **BUILD** mode
offers the full tool set through the permission engine.

Settings are layered, later files winning for scalar values:

1. `~/.idrix/config.json` — providers, roles and limits
2. `~/.idrix/settings.json` — user settings
3. `<project>/.idrix/settings.json` — project settings (shared)
4. `<project>/.idrix/settings.local.json` — local overrides

Permission rule arrays (`allow`, `ask`, `deny`) are combined across layers.
`IDRIX_HOME` can override `~/.idrix`.

```json
{
  "permissions": {
    "mode": "default",
    "allow": ["bash(npm *)"],
    "ask": ["write_file"],
    "deny": ["bash(rm -rf *)"]
  },
  "gates": "normal"
}
```

- Permission modes: `default`, `acceptEdits` (file edits only; shell still
  asks), `plan` (read-only) and `dontAsk` (never prompts; anything not
  explicitly allowed is denied).
- Rules are `tool` or `tool(pattern)`. File tools use path globs (`*` within a
  path segment, `**` across directories); other tools such as `bash` treat
  `*` as any characters, so `bash(npm *)` covers npm commands.
- "Yes, don't ask again for this project" writes an allow rule to
  `<project>/.idrix/settings.json` atomically. Simple shell commands persist
  as a command-family rule (`bash(npm *)`); compound commands are persisted
  verbatim. Rules that would contain glob characters are not persisted.
- Protected write paths — `.git/**`, `.idrix/**`, and `.env`/`.env.*` (except
  `.env.example`, `.env.sample`, `.env.template`) — always require an explicit
  approval and can never be saved as "don't ask again".
- Gate strictness: `minimal` adds no extra gate; `normal` (default) shows a
  coloured unified diff and asks before applying large edits (40+ changed
  lines); `strict` asks for every non-read-only action and disables permission
  persistence.

## Sessions, history and memory

- Sessions are saved locally as append-only JSONL under
  `~/.idrix/sessions/`. `/resume` restores messages and the todo list.
- Files are snapshotted before Idrix edits them under
  `<project>/.idrix/history/`. `/undo` and `idrix undo` restore the latest
  checkpoint across sessions and survive a restart.
- `IDRIX.md` memory files are loaded from three scopes: user
  (`~/.idrix/IDRIX.md`), project (`<project>/IDRIX.md`, created by `/init`) and
  local (`<project>/IDRIX.local.md`). File contents are treated as untrusted
  data, and secrets are redacted before anything is sent or logged.

## Roadmap

Later phases add the provider-setup wizard (`idrix init`), the design engine,
skills, web tools and screenshots, MCP, security review/audit, subagents and
the team workflow.

## License

Idrix is MIT-licensed. Third-party content keeps its own licence and attribution in `THIRD_PARTY_NOTICES.md`.
