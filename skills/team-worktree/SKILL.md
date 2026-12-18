---
name: team-worktree
description: "Use as stage 2 of the Idrix Team workflow. Creates an isolated git worktree and branch, runs setup, and confirms a clean test baseline before feature work begins."
allowed-tools: [read_file, list_dir, write_file, bash]
---

# Team Worktree

Isolate the work so the user's main checkout stays usable and the team has a
known starting point. Do not begin implementation until the baseline is green
or the user explicitly accepts a known failure.

## Preconditions

- The spec from `team-brainstorm` is approved.
- The project is a git repository.
- The user has agreed to a worktree and branch name.
- Any uncommitted changes in the main checkout are understood. Do not stash,
  reset, or discard them without explicit permission.

## 1. Inspect the current state

```bash
git status --short
git branch --show-current
git worktree list
git log -1 --oneline
```

If the working tree is dirty, show the user what is changed and ask how to
proceed. Options include committing the user's work, using a separate
worktree from the current commit, or stopping. Never silently carry unrelated
changes into the feature branch.

## 2. Choose the branch and path

Use a descriptive branch name:

```text
team/<short-slug>
```

Put the worktree outside the main checkout, usually as a sibling directory:

```text
../<repo-name>-<short-slug>
```

Check that the path does not already exist and that the branch name is free. If
either exists, choose another name or ask the user; do not reuse and overwrite.

## 3. Create the worktree

```bash
git worktree add -b team/<slug> ../<repo-name>-<slug> <base-commit>
```

Record the base commit before making any changes:

```bash
git rev-parse HEAD
```

If the project uses submodules, initialize them according to the project's
instructions. Do not run a command that modifies the main checkout.

## 4. Run setup and the baseline

Detect the package manager from the lockfile and use the project's documented
commands. Typical sequence:

```bash
# In the new worktree
<install command>          # npm ci, pnpm install --frozen-lockfile, etc.
<typecheck command>
<lint command>
<test command>
<build command>
```

Run the checks that the project treats as required. Capture the exact command,
exit code, and the tail of the output. Do not paraphrase a failure.

If install requires network access, say so before running it. Do not install
global tools or change the user's environment without approval.

## 5. Baseline gate

- **All required checks pass:** record the baseline and continue.
- **A check fails:** stop. Show the failure and ask whether to fix the baseline
  first, choose a different base commit, or proceed with a documented
  exception. Do not start feature work on a red baseline without explicit
  approval.
- **A check cannot run:** record why and what the user accepted as the
  substitute.

## 6. Record the worktree

Create `.idrix/plans/<slug>/worktree.json` in the worktree:

```json
{
  "branch": "team/<slug>",
  "path": "../<repo-name>-<slug>",
  "baseCommit": "<sha>",
  "createdAt": "<ISO date>",
  "install": "<command>",
  "typecheck": "<command>",
  "lint": "<command>",
  "test": "<command>",
  "build": "<command>",
  "baseline": "pass"
}
```

Keep secrets out of this file. If the project has no `.idrix/` directory yet,
create it.

## 7. Confirm with the user

Report the branch, path, base commit, and baseline results. Ask the user to
confirm before planning begins. The next stage is `team-plan`.

## Output

```text
Worktree ready.
- Branch: team/<slug>
- Path: <path>
- Base commit: <sha>
- Install: <command and result>
- Typecheck: <command and result>
- Lint: <command and result>
- Tests: <command and result>
- Build: <command and result>
- Baseline: PASS / PASS WITH EXCEPTIONS / FAIL
- Next stage: team-plan
```

## Guardrails

- Never discard, stash, or reset the user's uncommitted work without explicit
  permission.
- Never force-add a worktree or reuse an existing path.
- Never push.
- Do not install global tools or modify the main checkout.
- Do not start feature work on a failing baseline unless the user accepts the
  risk in writing.
- If the repository is not git-backed, stop and explain that isolation and the
  finish menu require git.
