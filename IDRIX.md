# IDRIX.md — notes for developing Idrix itself

## What this project is

Idrix is a free, open-source, terminal-based AI coding agent (npm package
`idrixai`, command `idrix`). It is unrelated to iDrix Technology S.A.

Source documents: `PRD.md`, `IMPLEMENTATION_PLAN.md`, `HUB_CATALOG.md`,
`DECISIONS.md`.

## Stack

- TypeScript (strict), Node.js 20+, ESM.
- Vercel AI SDK (`ai` v6 for Node 20 compatibility), provider packages:
  `@ai-sdk/google`, `@ai-sdk/openai-compatible`, `@openrouter/ai-sdk-provider`.
- Ink 6 + React 19 + `ink-text-input` for the TUI.
- Zod for tool/config schemas.
- `tsup` builds the single CLI bundle into `dist/cli.js`.
- `vitest` for unit/integration tests (mock provider, no network/API key).
- ESLint (flat config) + Prettier.

## Commands

```sh
npm run typecheck
npm run lint
npm run build
node dist/cli.js --version
npm test
```

## Non-negotiables

- Reading is free; writing files, commands, network and security testing need
  permission.
- PLAN mode does not expose write/edit/bash tools (they are absent, not merely
  denied).
- Writes are atomic (temp file in same directory + rename); checkpoints feed
  `/undo`.
- Secrets are never logged or stored in session files and are redacted from
  tool output before reaching the model.
- Untrusted content (skills, plugins, MCP, web pages, repository files) cannot
  widen permissions.
- Security audit dynamic probes are local-only, hard-coded.
- No telemetry, no gradients/glow, no copied Claude Code prompts/code/branding.
- OS-specific code lives in `src/core/shell.ts`.

## Conventions

- Relative imports include the `.js` extension (NodeNext ESM).
- Keep tool output small (truncate/paginate); small-context models matter.
- Tests must not require network or API keys; use `test/mock-provider.ts`.
- Record independent decisions in `DECISIONS.md` (Context → Decision →
  Consequence).
- Commit after each working step; never commit API keys or `.env` files.
