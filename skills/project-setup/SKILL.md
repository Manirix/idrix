---
name: project-setup
description: "Use when setting up Idrix in a project. Detects the stack, recommends tailored automations, and writes only .idrix/ configuration and IDRIX.md after explicit approval."
allowed-tools: [read_file, list_dir, glob, write_file, bash]
---

# Project Setup

`/setup` reads the project and recommends automations that fit it. The hard
rule is simple: **configuration only, never source code, and nothing is written
before the user approves it.**

## 1. Detect the stack

Inspect the project root and the files that define how it is built and run:

| Signal | What it tells you |
|---|---|
| `package.json`, lockfiles | Node.js, package manager, scripts, dependencies |
| `pyproject.toml`, `requirements.txt`, `setup.py` | Python, tooling, test framework |
| `Cargo.toml` | Rust, workspace layout, test and lint commands |
| `go.mod` | Go modules, package layout, test command |
| `pom.xml`, `build.gradle`, `build.gradle.kts` | JVM build and test setup |
| `Gemfile`, `composer.json`, `mix.exs` | Ruby, PHP, Elixir conventions |
| `Dockerfile`, `compose.yml`, `*.tf` | Runtime, services, deployment surface |
| `.github/workflows/`, `.gitlab-ci.yml` | CI commands and quality gates |
| `tsconfig.json`, `eslint.config.*`, `.prettierrc*` | TypeScript, lint, formatting |
| `vitest.config.*`, `jest.config.*`, `pytest.ini` | Test runner and test layout |
| `.env.example`, `config/` | Configuration surface; never read real secrets |

Also inspect the directory layout, existing `IDRIX.md`, `.idrix/`, and any
project conventions the user already follows. Do not assume a framework from a
single file; confirm it from the manifest and the scripts.

## 2. Inspect the workflow

Determine:

- the install command and lockfile policy;
- the build, typecheck, lint, format, and test commands;
- the test framework and where tests live;
- the CI commands and required checks;
- the database, queue, or external services the project expects;
- the deployment target and environment configuration;
- existing security, licence, and contribution files.

If a command is defined but broken, record that; do not recommend a hook that
would fail on every edit.

## 3. Build the recommendation list

For each recommendation, include the type, name, reason, exact files, risk, and
whether it needs network access or approval.

| Type | Good recommendations | Why |
|---|---|---|
| MCP server | Library docs, browser/Playwright, database, issue tracker | Gives the agent a reliable interface instead of guessing |
| Skill | Build-test-package pipeline, framework checks, release checklist | Encodes project-specific procedure |
| Hook | Typecheck or lint after edits, test before commit | Catches errors early |
| Subagent | Security reviewer, release reviewer, migration reviewer | Fresh context and narrower tools |
| Slash command | `/test`, `/check`, `/deploy-preview` | Makes a common workflow one step |
| Permission rule | Allow the project's safe read-only commands; ask for writes | Reduces prompts without widening risk |
| Memory | `IDRIX.md` with build/test commands and conventions | Keeps future sessions accurate |

Recommend only what the project actually needs. A generic list of every
possible integration is noise.

## 4. Present the checklist and wait

Show the recommendations in a compact table or checklist:

```text
Detected: Node.js 22, pnpm, Vitest, ESLint, GitHub Actions
1. [MCP] Playwright browser server - verify UI flows; adds .idrix/mcp.json
2. [Hook] Typecheck after edits - catches type errors; adds .idrix/settings.json
3. [Command] /check - runs typecheck, lint, and tests; adds .idrix/commands/check.md
4. [Memory] IDRIX.md - records commands and conventions; creates IDRIX.md

Select the numbers to apply, or say "all" / "none".
```

Explain the reason for each item and the exact files it will touch. Do not write
anything until the user selects.

## 5. Apply the approved items

Write only under `.idrix/` and `IDRIX.md`. Never modify source files, tests,
build config, or lockfiles.

- Merge with existing configuration instead of replacing it.
- Preserve unknown keys and user comments where the format allows.
- Validate JSON before and after writing.
- Use atomic writes for configuration files.
- Do not put secrets in any file. Reference environment variable names instead.
- Permission rules may only narrow access; never add an allow rule that grants
  broader access than the user's current settings.
- If an approved item needs a network install, show the command and ask again.

Suggested locations:

```text
.idrix/settings.json       permissions, hooks, project preferences
.idrix/mcp.json            MCP servers
.idrix/commands/*.md       custom slash commands
.idrix/agents/*.md         subagent definitions
.idrix/skills/*/SKILL.md   project skills
IDRIX.md                   build, test, and convention notes
```

## 6. Validate

- Parse every JSON file you wrote.
- Check that referenced commands exist in the manifest.
- Check that no file outside `.idrix/` and `IDRIX.md` changed.
- Confirm that no secret value was written.
- Confirm that the new rules cannot widen permissions.
- If a hook or command would fail on the current baseline, fix the
  recommendation or mark it as requiring follow-up.

## 7. Report

```text
Project setup complete.
- Stack: <detected stack and package manager>
- Recommendations shown: <n>
- Applied: <n>
- Files created: <list>
- Files changed: <list>
- Skipped: <list and why>
- Follow-ups: <list or "none">
```

## Guardrails

- Nothing is written before approval.
- No source code changes, ever.
- No secrets in configuration or reports.
- No silent permission widening.
- No auto-installing an unreviewed skill, plugin, or MCP server.
- Do not overwrite a user's existing configuration without showing the diff.
- If the project is not a git repository, say so; setup still works, but
  checkpoints and worktrees will not.
