# Idrix

> **Disclaimer:** Idrix is an independent project and is **unrelated to iDrix Technology S.A.** (Ecuador), which exists as a separate company.

Idrix is a free, open-source, terminal-based AI coding agent for macOS, Linux and Windows. It works with your own API keys through OpenRouter, Google Gemini, OpenAI, Anthropic, DeepSeek, Moonshot/Kimi, any OpenAI-compatible endpoint, Ollama or LM Studio, with separate model roles, free-tier setup presets and automatic 429 fallback. It has read-only PLAN and permission-gated BUILD modes, persistent sessions, file checkpoints and undo, project memory and layered permission rules. The design engine, skills, MCP and security review are on the roadmap.

## Install

```sh
npm install -g idrixai
```

Requires Node.js 20 or newer.

## Quick start

```sh
idrix init              # pick a free-tier or local provider preset
cd my-project
idrix                   # launch the interactive TUI
idrix -p "Create hello.ts that prints hi"   # headless mode
```

`idrix init` lists free setups with their known limits (OpenRouter free
models, Gemini free tier, Ollama and LM Studio local). It writes the provider
and all four roles to `~/.idrix/config.json` without writing any API key to
that file.

In headless mode (`-p`) Idrix never waits for an approval prompt: writes,
commands and network calls must be allowed by your settings or they are denied
and the process exits non-zero.

## Commands

| Command | Description |
|---|---|
| `idrix` | Launch the interactive TUI |
| `idrix init` | Interactive free-tier provider setup wizard |
| `idrix init --preset gemini-free` | Non-interactive setup using a free preset (`openrouter-free`, `gemini-free`, `ollama-local`, `lmstudio-local`) |
| `idrix providers list` | List providers, roles, fallback and key status (never key values) |
| `idrix providers add <name> --type <type> [options]` | Add a provider; optional `--model`, `--base-url`, `--api-key-env`, `--role`, `--fallback`, `--key-stdin` |
| `idrix providers remove <name> [--forget-key]` | Remove a provider, its role mappings and fallback entries |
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
| `/model [role] provider/model` | List roles or switch a role model for this session |
| `/resume [id\|last]` | List or restore a saved session (messages and task list) |
| `/fork [title]` | Fork the current session into an independent saved session |
| `/rename <title>` | Rename the current session |
| `/export [path]` | Export the session as Markdown (default `idrix-session-<id>.md`) |
| `/context` | Show estimated context-window usage and the auto-compact budget |
| `/undo` | Restore the latest file checkpoint (works after restart) |
| `/history` | List file checkpoints |
| `/rewind code\|conversation\|both` | Undo the latest code change, last conversation turn, or both |
| `/compact [focus]` | Summarise older turns and keep recent ones |
| `/cost` | Show session token usage and estimated cost |
| `/status` | Show mode, permissions, session, roles and usage |
| `/doctor` | Check Node, config, providers, keys and capabilities |
| `/init` | Create the project `IDRIX.md` memory file |
| `/clear` | Clear the conversation view |
| `/quit` | Exit |

## Providers, roles, fallback and costs

Provider types: `openrouter`, `google` (Google Gemini), `openai`, `anthropic`,
`deepseek`, `moonshot` (Moonshot/Kimi), `openai-compatible` (needs
`baseURL`), `ollama` and `lmstudio`. Configure them with `idrix init`,
`idrix providers add`, or by editing `~/.idrix/config.json` directly. Changing
the `code` role between providers is only a config edit.

Roles:

- `code` handles normal BUILD turns.
- `planner` handles PLAN turns.
- `vision` is used only when the prompt includes an image attachment.
- `fast` is a configurable role you can point at a lightweight model and
  reference in `fallback`.

```json
{
  "providers": {
    "gemini": { "type": "google", "apiKeyEnv": "GEMINI_API_KEY" },
    "deepseek": {
      "type": "deepseek",
      "baseURL": "https://api.deepseek.com/v1",
      "apiKeyEnv": "DEEPSEEK_API_KEY"
    }
  },
  "roles": {
    "code": { "provider": "deepseek", "model": "deepseek-chat" },
    "planner": { "provider": "gemini", "model": "gemini-2.0-flash" },
    "vision": { "provider": "gemini", "model": "gemini-2.0-flash" },
    "fast": { "provider": "gemini", "model": "gemini-2.0-flash" }
  },
  "fallback": ["fast"],
  "models": {
    "deepseek/deepseek-chat": { "contextWindow": 64000 }
  },
  "limits": { "autoCompactAt": 0.8, "contextReserveTokens": 2048 }
}
```

- **API keys:** read from the environment variable named by `apiKeyEnv`
  (provider types have defaults such as `OPENROUTER_API_KEY`,
  `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `MOONSHOT_API_KEY`), or from
  `~/.idrix/credentials` (mode `0600`). Store a key there without writing it
  to config using `idrix init` or
  `idrix providers add <name> --type <type> --key-stdin`. Setup output,
  `/cost`, session files and logs never contain keys; secret values are
  redacted from tool output and errors. `idrix providers remove <name>
  --forget-key` also deletes a stored key.
- **429 handling and fallback:** a rate-limited model is retried with
  exponential backoff, then Idrix moves to the next entry in `fallback`
  (either a role name or `provider/model`). The TUI and headless mode report
  retries and fallback switches. Errors other than rate limits are surfaced
  immediately instead of being masked by fallback.
- **Capabilities:** built-in presets cover common models; override any model
  under `models["provider/model"]` (or `models["providerType/model"]`) with
  `tools`, `vision`, `streaming`, `contextWindow`, `inputCostPerMTok`,
  `outputCostPerMTok` and `free`. A model that lacks a required capability
  (tool calling, streaming, or vision for an image turn) is rejected with a
  clear message.
- **Costs:** `/cost` shows session input/output/total tokens and estimated
  cost per model from the configured prices. Free models show `free`; models
  without configured pricing show `pricing unknown`. Usage records are stored
  redacted in the session and restored on resume; the status bar shows a
  compact cost label once usage exists. `/status` summarises the current
  session and usage, and `/doctor` reports provider/key presence without ever
  printing key values.
- **Automatic context compaction:** before each turn Idrix estimates active
  context tokens and compacts older messages once usage passes the configured
  fraction of the model's context window (`limits.autoCompactAt`, capped by
  `limits.contextReserveTokens`). The model's `contextWindow` comes from its
  capability preset or a `models` override. Compaction is append-only and
  survives `/resume`. `/context` shows the estimate and remaining budget.
- **Prompt-cache layout:** the system prompt stays stable between turns;
  changing per-turn context such as the task list is appended to the newest
  user message, keeping the cached prefix intact.

## Modes and permissions

**PLAN** mode exposes read-only tools only; write and shell tools are not
offered to the model. When a plan is ready you can switch to BUILD, switch to
BUILD with auto-accept edits, edit the plan, or keep planning. **BUILD** mode
offers the full tool set through the permission engine.

Settings are layered, later files winning for scalar values:

1. `~/.idrix/config.json` — providers, roles, fallback, models and limits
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
  `~/.idrix/sessions/`. `/resume` restores messages, the todo list and session
  usage/cost records. `/rename` appends a title record, `/fork` copies a
  session into an independent log, and `/export` writes a Markdown transcript.
- Files are snapshotted before Idrix edits them under
  `<project>/.idrix/history/`. `/undo` and `idrix undo` restore the latest
  checkpoint across sessions and survive a restart.
- `IDRIX.md` memory files are loaded from three scopes: user
  (`~/.idrix/IDRIX.md`), project (`<project>/IDRIX.md`, created by `/init`) and
  local (`<project>/IDRIX.local.md`). File contents are treated as untrusted
  data, and secrets are redacted before anything is sent or logged.

## Bundled skills

The `skills/` directory contains the v1 skill content: design
(`design-taste`, `frontend-design`, `design-md`, `image-prompt-enhance`,
`ui-ux-review`), engineering (`code-review`, `testing`, `security-audit`,
`project-setup`) and the nine `team-*` workflow stages. Each skill is a
`SKILL.md` file with YAML frontmatter. The loader and the `idrix skills add`
review flow are Phase 4 work; until then these files are reference content, not
active commands. Third-party design skills (`impeccable`,
`design-motion-principles`) are not bundled or copied; see
`THIRD_PARTY_NOTICES.md`.

## Roadmap

Later phases add the design engine, the skill loader, web tools and screenshots,
MCP, security review/audit, subagents and the team workflow.

## License

Idrix is MIT-licensed. Third-party content keeps its own licence and attribution in `THIRD_PARTY_NOTICES.md`.
