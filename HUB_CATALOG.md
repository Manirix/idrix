# Idrix Hub — import the whole `claude-code-templates` catalog

**Version:** 0.4 addendum · **Date:** 2026-12-17 · **Owner:** Idriss Manica Sesay
**Source repos:** (1) https://github.com/davila7/claude-code-templates (MIT, © Daniel Ávila; website https://www.aitmpl.com), (2) https://github.com/anthropics/skills, (3) https://github.com/anthropics/claude-plugins-official. See §10 for the Anthropic official set.
**Checked commit:** `82b59de18b544e7269b8b8bd8b09b0ba2ca924a1` (cloned and counted on 2026-11-12)
**Companion docs:** `PRD.md`, `IMPLEMENTATION_PLAN.md`, `BUILD_PROMPT.md` (Prompt H), `PARITY_GAPS.md`, `CRAFT_PACK_AND_AGENTS.md`, `catalog.seed.json`

## 1. Goal

Idrix users can browse, search and install **everything** in that repo (skills, agents, commands, MCPs, settings, hooks, mods, loops, templates, sandboxes, plugins) from inside Idrix, with one command to **collect the whole catalog** onto their machine.

"Built in" means **Idrix knows the catalog and installs from it**. It does **not** mean copying ~2,000 items into the Idrix npm package. Reasons:

1. **Licences are mixed** (§3). Most items have no licence of their own, 33 skills point to a separate LICENSE file, and some are proprietary.
2. **Context.** 2,000 items in the model's context would break small free models. Only installed items are ever seen by the model.
3. **Freshness.** The catalog changes daily. Idrix pins a commit and updates on request.
4. **Security.** These are community files, including shell and Python scripts. Everything is untrusted until the user approves it.

## 2. What is in the repo (counted from the repo's own index, `docs/components.json`)

| Type | Count | Format in the repo | Idrix target |
|---|---|---|---|
| Skills | 925 | folder with `SKILL.md` (+ scripts, references) under `cli-tool/components/skills/<category>/<name>/` | `.idrix/skills/<name>/` |
| Agents | 423 | markdown with frontmatter: `name`, `description`, `tools`, `model` | `.idrix/agents/<name>.md` (AGT-1) |
| Commands | 288 | markdown, `description` frontmatter, `$ARGUMENTS` | `.idrix/commands/<name>.md` (SKILL-10) |
| MCPs | 127 | JSON `{ "mcpServers": { name: {command,args,env,description} } }` | merged into `.idrix/mcp.json` (MCP-1) |
| Settings | 80 | JSON fragments of Claude Code settings | translated, supported keys only |
| Hooks | 63 | JSON config + `.py`/`.sh`/`.js` script | `.idrix/settings.json` hooks + `.idrix/hooks/` (HOOK-2..6) |
| Mods | 51 | TypeScript plugins for Claude Code's own UI | **reference only** (not portable) |
| Loops | 18 | markdown: goal, interval, stop condition | `.idrix/loops/` (LOOP-1) |
| Templates | 14 | language and framework project configs (`common`, `go`, `javascript-typescript`, `python`, `ruby`, `rust`) | `idrix init --template` |
| Sandboxes | 11 | launchers for E2B, Cloudflare, Docker | **reference only** |
| Plugins | 2 | pointer file `source.json` → upstream repo + pinned commit + licence (e.g. `champion-kit` from `anthropics/claude-plugins-official`, Apache-2.0) | PLUG-2 install flow |

Total in the index: **2,002**. Your list says 918 skills / 288 commands / 14 templates; the repo moves daily, so Idrix always reads the live index at the pinned commit rather than trusting a number.

The repo already publishes a machine-readable index at `docs/components.json` (≈3.4 MB) with `name`, `path`, `category`, `type`, `description`, `author`, `repo`, `version`, `license`, `keywords`, and per-item `security` and `skillspector` fields. Idrix uses it instead of crawling the tree. `catalog.seed.json` (delivered with this doc) is a trimmed copy for you to inspect.

## 3. Licence reality and Idrix's three tiers

From the index at the checked commit:

- **1,733 of 2,002 items declare no licence of their own.**
- Skills that do declare one: 221 MIT-type, 11 Apache-2.0, 4 CC-BY-4.0, **23 "Complete terms in LICENSE.txt"**, **10 "Proprietary. LICENSE.txt has complete terms"**.
- Some skills come from Anthropic's skills repo. Its own attribution file says some are Apache-2.0 and the document skills (`docx`, `pdf` and similar) are **source-available, not open source**. I found 13 skill folders whose LICENSE says "All rights reserved".
- Many items are copied from other authors' repos (the index has an `upstreamRepo` field, e.g. cc-arcade, tstack, agentmemory).
- A "no licence stated" item is **not** automatically MIT. The repo's MIT covers the repo owner's own work, not everyone's.

So Idrix classifies every item when it is installed:

| Tier | Rule | What Idrix does |
|---|---|---|
| **A: open** | Declares MIT, Apache-2.0, BSD, ISC, CC-BY, or its LICENSE file text matches one of those | Install. Write attribution line. May be considered for bundling later, after a human check |
| **B: unstated** | No licence of its own | Install **on the user's machine only**, fetched from upstream at the pinned commit. Show "licence not stated, from `<upstreamRepo or repo>`". **Never bundled** in the Idrix package |
| **C: restricted** | "Proprietary", "All rights reserved", or "Complete terms in LICENSE.txt" and the text is not a known open licence | **Not installed by default.** Show the LICENSE file; install only if the user types the item name to confirm, store the LICENSE beside it. Never bundled |

The classifier reads the real LICENSE file in the item folder; it does not trust the `license:` frontmatter alone (the frontmatter for Anthropic's `frontend-design` just says "Complete terms in LICENSE.txt").

This is a technical safeguard, not legal advice. Before you publish Idrix, have someone check the `THIRD_PARTY_NOTICES.md` it generates.

## 4. Requirements

| ID | Requirement | Pri | Done when |
|---|---|---|---|
| HUB-1 | **Catalog source.** Fetch `docs/components.json` from `raw.githubusercontent.com/davila7/claude-code-templates/<pinned-sha>/docs/components.json`, cache in `~/.idrix/hub/`, verify with sha256. Ship a pinned SHA in `hub/source.json`. `idrix hub update` shows new, changed and removed items since the pin, then asks before moving the pin. Never auto-moves | P1 | Offline after first sync: `hub search` still works |
| HUB-2 | **Collect everything.** `idrix hub sync --all` downloads the repo at the pinned commit (tarball) into `~/.idrix/hub/cache/<sha>/` so the whole catalog is on disk. It **enables nothing**. `hub sync --type skill` limits to one type. Shows size and asks before download (component tree is about 93 MB) | P1 | After sync, `hub install` works with no network |
| HUB-3 | **Browse and search.** `idrix hub search <query> [--type] [--category]`, `idrix hub show <type>/<name>`, and a `/hub` screen in the TUI with filters (type, category, licence tier, author). Search is local (name, description, keywords). The catalog is never put into model context | P1 | 2,000 items searchable in under 200 ms |
| HUB-4 | **Install with review.** `idrix hub install <type>/<name>`: shows file list, any scripts, MCP commands and requested tools, plus licence tier; installs only after approval (same flow as SKILL-4). Writes `.idrix/hub.lock` with commit, path, per-file sha256, licence, tier, date. `--user` installs to `~/.idrix/`, default is project | P1 | Lock file lets a teammate reproduce the install |
| HUB-5 | **Adapters** (§5) convert each type to Idrix format. Unsupported fields are dropped **and reported**, never silently | P1 | Import report lists every dropped field |
| HUB-6 | **Licence tiers** (§3) enforced at install. Attribution lines appended to `THIRD_PARTY_NOTICES.md` (project) or `~/.idrix/hub/NOTICES.md` (user) | P0 for any bundled item · P1 | Tier C item refuses without typed confirmation |
| HUB-7 | **Safety.** Hub items are untrusted (SEC-4, SKILL-6). Scripts are **never run at install**. Hooks, MCP servers and `!`-commands need the trust gate (HOOK-6, SKILL-9). A static scan warns on: `curl \| sh`, `base64 -d`, `eval`, writes outside the project, reads of `~/.ssh`, `.env`, "ignore previous instructions" style text. The index's own `security` and `skillspector` fields are shown as hints only, never as a pass | P0 | Seeded malicious skill is flagged and still cannot widen permissions |
| HUB-8 | **Context budget.** Installed items only appear as name + description (SKILL-2). `maxSkillBodies` applies (PACK-5). Hub items rank **below** Idrix design-taste and Craft Pack in the design conductor (PACK-6). Warn if more than 40 skills or 15 agents are installed | P1 | 100 installed skills keep context small |
| HUB-9 | **Recommend.** `idrix hub recommend` uses stack detection (SETUP-1) and suggests at most 10 items with reasons; nothing installs without approval (SETUP-2) | P2 | Next.js repo gets frontend and testing picks |
| HUB-10 | **Starter set.** `idrix init` offers a small starter bundle (§6) from the hub; each item shown with licence tier; user picks | P1 | Fresh machine, first run, picks 5, all installed with lock entries |
| HUB-11 | **Updates.** `idrix hub outdated` and `idrix hub upgrade <item>` show a per-file diff before applying; upgrade of a hook, MCP or script always asks again | P2 | |
| HUB-12 | **Loops.** Import loop files (goal, interval, stop condition) as `/loop` presets. Needs LOOP-1, which moves from P3 to **P2** | P2 | `/loop build-test-fix` runs with a stop condition and a max-iteration cap |
| HUB-13 | **Templates.** `idrix init --template <language[/framework]>` writes `IDRIX.md` and `.idrix/` config from a template, with the SETUP-2 approval list and SETUP-3 write limits | P2 | Template for `python` writes only under `.idrix/` and `IDRIX.md` |
| HUB-14 | **Reference-only types.** Mods and sandboxes show in the catalog with a "not portable" or "reference" badge and a link to the source; Idrix does not install them in v1. (Secret redaction and protected paths already exist as TOOL-5 and PERM-2.) Sandboxes are a post-v1 idea (`idrix sandbox`) | P3 | |

## 5. Adapters (what changes per type)

**Tool names** (agents, skills `allowed-tools`, commands): `Read→read_file`, `Write→write_file`, `Edit→edit_file`, `MultiEdit→edit_file`, `Bash→bash`, `Grep→grep`, `Glob→glob`, `LS→list_dir`, `WebFetch→web_fetch`, `WebSearch→web_search`, `Task/Agent→task`, `TodoWrite→todo`, `mcp__x__y` unchanged. Unknown tools are dropped with a warning. If `tools` ends up empty, the agent is rejected (as in AGT-1).

**Model names** (agents): `haiku→fast`, `sonnet→code`, `opus→planner`, `inherit→inherit`, any other string → warning and `inherit`. The user can change this map in config.

**Skills:** copy the folder as is. Parse frontmatter with SKILL-7 fields. `${CLAUDE_*}` placeholders rewritten to `${IDRIX_*}`. References to `.claude/` paths rewritten to `.idrix/`; references to `CLAUDE.md` to `IDRIX.md`. Bundled scripts are kept but never run automatically.

**Agents, commands:** same rewrites. Command bodies using `!` shell injection are flagged (SKILL-9).

**MCPs:** merge the `mcpServers` entry into `.idrix/mcp.json` (project scope, needs approval per server, MCP-4). Placeholders like `<your-database-dsn>` become prompts; secrets go to the credentials file (PROV-5), not into the JSON. `npx` packages must be version-pinned; unpinned ones get a warning.

**Settings:** translate only keys Idrix supports (permissions, env, status line, hooks, model). List the rest as "unsupported" in the report. `env` values and anything touching proxies, base URLs or API-key helpers are shown for explicit approval.

**Hooks:** event names match Idrix's HOOK-2 set. Copy the script to `.idrix/hooks/`, rewrite the command path, show the script in the review. Requires the HOOK-6 trust gate before it can run.

**Plugins:** read `source.json`, fetch the upstream repo at the pinned commit, show its licence, install through PLUG-2.

**Loops, templates:** §4 HUB-12, HUB-13.

## 6. Starter set (names checked to exist in the catalog; licences are tier B or must be checked by the classifier)

- **Skills:** `webapp-testing`, `mcp-builder`, `skill-creator`, `web-artifacts-builder`, `theme-factory` (these five have LICENSE files: classifier decides the tier), `postgres-schema-design`, `database-optimizer`
- **Agents:** `code-reviewer`, `debugger`, `test-automator`, `security-auditor`, `frontend-developer`, `database-architect`, `accessibility-tester`, `ui-designer`
- **Commands:** `generate-tests`, `security-audit`, `optimize-bundle-size`, `supply-chain-audit`
- **Hooks:** `conventional-commits`
- **MCPs:** `github-official`, `playwright-mcp`, `context7`, `supabase`, `sentry`, `stripe` (user adds keys; all optional)
- **Loops:** `build-test-fix-loop`, `adversarial-review-loop`, `docs-sweep-loop`

Idrix's own design skills (`frontend-design`, `design-taste`, Craft Pack) stay Idrix's own and are **not** replaced by hub items.

## 7. Phase placement

| Phase | Add |
|---|---|
| 4 | HUB-1, HUB-3, HUB-4, HUB-5 (skills, agents, commands), HUB-6, HUB-7, HUB-8 |
| 6 | HUB-5 for MCPs; HUB-2 sync |
| 8 | HUB-5 for agents fully (needs AGT-1) |
| 10 | HUB-5 hooks and settings (needs HOOK-6), HUB-9, HUB-10, HUB-11, HUB-13; plugins via PLUG-2 |
| Post-v1 | HUB-12 (when LOOP-1 lands, target P2), HUB-14 sandboxes |

## 8. Extra "Done when" checks

- A tier C item (proprietary LICENSE) is refused without typed confirmation (HUB-6).
- A tier B item is never found in the published npm package (`npm pack` file list check).
- `hub install agent/code-reviewer` shows the file, maps tools and model, reports dropped fields, and writes a lock entry (HUB-4/5).
- Installing a hook whose script contains `curl x | sh` shows a warning and does not run before trust (HUB-7).
- After `hub sync --all`, airplane-mode install of any item works (HUB-2).
- `hub update` never changes the pin without approval (HUB-1).

## 10. Anthropic official set (added 2026-12-17)

You asked for Anthropic's official Agent Skills and plugins, the `npx claude-code-templates@latest --skill ...` command, the aitmpl.com company, skills and agents pages, and the full catalog. Findings from reading GitHub and the aitmpl home page today:

### 10.1 Sources, read directly from GitHub

| Source | What is in it (checked today) | Licence found |
|---|---|---|
| `anthropics/skills` @ `c82f95bc9d46711013adb11f692bcd915f559ce0` | 19 skills: `academy-guide`, `algorithmic-art`, `brand-guidelines`, `canvas-design`, `claude-api`, `discernment-nudge`, `doc-coauthoring`, `docx`, `frontend-design`, `internal-comms`, `mcp-builder`, `pdf`, `pptx`, `skill-creator`, `slack-gif-creator`, `theme-factory`, `web-artifacts-builder`, `webapp-testing`, `xlsx`, plus `spec/` (Agent Skills spec) and `template/` | Its README says many skills are Apache 2.0 and that `docx`, `pdf`, `pptx`, `xlsx` are **also Apache 2.0**. I opened `skills/docx/LICENSE.txt`: it is the Apache 2.0 text. Its `THIRD_PARTY_NOTICES.md` lists bundled third-party parts: **FFmpeg under GPL-3.0**, imageio (BSD-2), Pillow (MIT-CMU/HPND) and about 28 fonts (SIL OFL 1.1) |
| `anthropics/claude-plugins-official` @ `03ee161f621d745fa84a4b88e935cebdbf446fd3` | About 45 plugins under `plugins/`, e.g. `champion-kit`, `code-review`, `code-simplifier`, `commit-commands`, `feature-dev`, `frontend-design`, `hookify`, `mcp-server-dev`, `plugin-dev`, `pr-review-toolkit`, `security-guidance`, `claude-security`, `claude-code-setup`, `claude-md-management`, `skill-creator`, `ralph-loop`, output-style plugins, and many language-server plugins (`typescript-lsp`, `pyright-lsp`, `gopls-lsp`, `rust-analyzer-lsp` and more). Also `external_plugins/` | Root `LICENSE` is Apache 2.0. Individual plugins and `external_plugins/` may have their own terms: not checked |
| `davila7/claude-code-templates` @ `82b59de1…` | The 2,002-item index (§2) | MIT for the repo; per-item rules in §3 |

**Conflict you need to know about:** the claude-code-templates copy of `docx`, `pdf`, `pptx`, `xlsx` is labelled **"Proprietary. LICENSE.txt has complete terms"** in its index (checked 2026-11-12), and its older attribution file called them "source-available, not open source". Anthropic's own repo today says Apache 2.0. The aitmpl copy may be an older snapshot. **Rule: install Anthropic items from Anthropic's repos, not from the aitmpl copy**, and show the licence text that was read. If the two disagree, the item is tier C until you decide.

Also: Apache 2.0 for a skill folder does not cover its bundled third parties. A skill that ships FFmpeg (GPL-3.0) or fonts must keep those notices, and Idrix must **not** bundle GPL binaries inside the MIT npm package. The classifier must read `THIRD_PARTY_NOTICES.md` and flag GPL/AGPL parts.

### 10.2 What the aitmpl website shows (home page, fetched 2026-12-17)

- "2,170+ pre-built components" in total.
- Companies section: **"Anthropic: 30 components · 135K installs"**.
- Install syntax: `npx claude-code-templates@latest --skill creative-design/frontend-design,development/senior-frontend`; other flags: `--agent`, `--command`, `--setting`, `--hook`, plus `--mcp`.
- **Not verified:** your figures "1,019 skills" and "424 agents" and the pages `/companies/anthropic/`, `/skills/`, `/agents/`. Those pages did not load for me (one fetch hit a usage limit, the others were not on the allowed list), so I cannot confirm those counts. The index at the pinned commit had 925 skills and 423 agents. Idrix reads the **live** index, so whatever the site lists is what Idrix will show.

### 10.3 Your exact command, mapped

```
npx claude-code-templates@latest --skill creative-design/frontend-design,development/skill-creator,creative-design/canvas-design,development/webapp-testing,document-processing/docx,development/mcp-builder
```

In the 2026-11-12 index, all six paths exist: `creative-design/frontend-design`, `development/skill-creator`, `creative-design/canvas-design`, `development/webapp-testing`, `document-processing/docx`, `development/mcp-builder`. Idrix equivalents:

```
idrix hub install --skill creative-design/frontend-design,development/skill-creator,creative-design/canvas-design,development/webapp-testing,document-processing/docx,development/mcp-builder
idrix hub install --anthropic            # the official set (HUB-15)
```

Same `--skill/--agent/--command/--mcp/--setting/--hook` flags with `category/name` ids, so people can paste commands from aitmpl.com. Idrix does **not** run `npx claude-code-templates` (that would install into `.claude/`, run someone else's code, and skip Idrix's review).

### 10.4 New requirements

| ID | Requirement | Pri | Done when |
|---|---|---|---|
| HUB-15 | **Anthropic official set.** `idrix hub install --anthropic` installs from `anthropics/skills` (pinned SHA) and selected plugins from `anthropics/claude-plugins-official` (pinned SHA), each through the review flow. Shows each item's licence text and its third-party notices | P1 | All 19 skills listed with licence read from the upstream LICENSE file |
| HUB-16 | **Multiple sources.** `hub/sources.json` lists sources (`type: templates-index \| skills-repo \| plugin-marketplace`), each with repo, pinned SHA and trust level. Default sources: the three above. Users may add sources; adding one shows a warning and requires approval | P1 | A fourth source can be added and removed |
| HUB-17 | **Command compatibility.** Accept `--skill a/b,c/d`, `--agent`, `--command`, `--mcp`, `--setting`, `--hook` with the aitmpl `category/name` id format. `idrix hub install "<pasted npx claude-code-templates … command>"` parses a pasted aitmpl command and shows the Idrix equivalent instead of running npx | P1 | Pasting the command in §10.3 installs those six after review |
| HUB-18 | **Upstream-first and conflict check.** When an item exists both in a source's own repo and in the templates index, install from the upstream repo. If licences disagree, mark tier C and show both | P0 | Test fixture with conflicting licences is held at tier C |
| HUB-19 | **Third-party scan.** Read `THIRD_PARTY_NOTICES.md` and LICENSE files in the item folder. GPL/AGPL/LGPL parts and bundled binaries (e.g. FFmpeg) are flagged, never bundled in the Idrix package, and installed only on the user's machine after a notice | P0 | Skill with FFmpeg notice shows a GPL warning |
| HUB-20 | **Plugins from the official marketplace.** Read `.claude-plugin/` manifests, install plugin contents through PLUG-2 (skills, commands, agents, hooks, MCP). LSP plugins (language servers) are listed as post-v1. Plugin hooks and MCP servers need the HOOK-6 trust gate | P2 | `code-review` plugin installs its commands and agents |

### 10.5 Plugin → Idrix feature map (so the AI knows what to build around)

- `frontend-design` (skill and plugin): Idrix keeps its own design engine (§5.6). Install the Anthropic one as an optional extra skill, lower precedence than Idrix design-taste (HUB-8, PACK-6).
- `skill-creator`, `mcp-builder`, `mcp-server-dev`, `plugin-dev`: power `/skill-doctor`, "make me a skill/MCP/plugin" workflows.
- `code-review`, `pr-review-toolkit`, `code-simplifier`, `feature-dev`, `commit-commands`, `security-guidance`, `claude-security`: map to `/review`, `/simplify`, team workflow, `/security-review` (SKILL-11, SEC-1). Idrix's own versions come first; these are installable alternatives.
- `hookify`: map to HOOK-2..7 (create hooks from plain-English rules).
- `claude-md-management`, `claude-code-setup`: map to `/init` and `/setup` (MEM-5, SETUP-1..3).
- `explanatory-output-style`, `learning-output-style`: map to output styles (CFG-4).
- `ralph-loop`: map to loops (LOOP-1, HUB-12).
- `*-lsp` plugins: post-v1.

### 10.6 Phase placement (add to §7)

| Phase | Add |
|---|---|
| 4 | HUB-15, HUB-16, HUB-17, HUB-18, HUB-19 |
| 10 | HUB-20 (needs PLUG-2 and HOOK-6) |

### 10.7 Extra "Done when" checks

- The §10.3 command, pasted into `idrix hub install`, installs the six skills after review and writes lock entries (HUB-17).
- Docx from the aitmpl copy vs Anthropic's repo: Idrix installs the Anthropic one and shows the licence it read; with a conflicting fixture it stops at tier C (HUB-18).
- A skill whose notices list GPL-3.0 FFmpeg is flagged and absent from `npm pack` (HUB-19).

## 9. Not verified yet

- Anthropic repos were read for names and licence files only, not every plugin's own terms or `external_plugins/`.
- The aitmpl pages `/companies/anthropic/`, `/skills/`, `/agents/` and the figures 1,019 skills / 424 agents are unconfirmed (see §10.2).
- I read the repo's index and file layout, not every item. Individual items may have licence or safety problems I did not see.
- The repo's own audit note says the `security` field is `validated: false` for all components at the time of that audit, so Idrix treats it as a hint only.
- The mods use a Claude Code-specific plugin API. I did not read it; porting it is not planned for v1.
