---
name: team-finish
description: "Use as stage 9, the final stage, of the Idrix Team workflow. Confirms verification, presents the merge / PR / keep / discard menu, executes the user's choice, and cleans up the worktree safely."
allowed-tools: [bash, read_file]
---

# Team Finish

The work is verified; now decide what happens to it. Present the options
clearly, wait for an explicit choice, and never push, merge, or delete anything
by default.

## Preconditions

- `team-verify` passed.
- `team-review` is approved.
- The branch and worktree path are known.
- The working tree is clean or its remaining changes are explained.

If verification failed, stop and return to the failing stage. Do not offer the
finish menu for unfinished work.

## 1. Final audit

Before presenting options:

```bash
git status --short
git log --oneline <base>..HEAD
git diff --stat <base>...HEAD
git worktree list
```

Check:

- all intended commits are present;
- no secrets, debug logs, or temporary files are staged or committed;
- no unrelated changes slipped in;
- the branch is the expected one;
- the worktree path is correct;
- no push has happened unless the user requested it.

If something is wrong, fix it or report it before the menu.

## 2. Summarise the work

Give the user a compact handoff:

```text
Feature: <name>
Branch: team/<slug>
Worktree: <path>
Commits: <n> (<shas>)
Files changed: <n>
Verification: PASS (<commands>)
Review: APPROVED
Known follow-ups: <list or "none">
Risks: <list or "none">
```

## 3. Present the finish menu

Show exactly these four options and explain the consequence of each:

1. **Merge** - merge the branch into the main branch, run the post-merge
   checks, then remove the worktree and delete the feature branch.
2. **Pull request** - push the branch only if the user explicitly asks, then
   open a PR with a summary and test plan. Keep the worktree until the PR is
   merged or closed.
3. **Keep** - leave the branch and worktree in place for later. Report the path
   and branch.
4. **Discard** - remove the worktree and delete the branch after explicit
   confirmation. Warn that unmerged commits will be lost.

Do not choose for the user. Do not treat silence as a choice.

## 4. Execute the choice

### Merge

```bash
# From the main checkout, with a clean working tree.
git checkout <main-branch>
git merge --no-ff team/<slug>
<post-merge test command>
```

If the post-merge checks fail, stop and report. Do not delete the branch or
worktree until the merge is verified.

After a successful merge:

```bash
git worktree remove <path>
git branch -d team/<slug>
```

Do not push unless the user explicitly asked. If they did, push the main branch
only after the merge checks pass.

### Pull request

- Push only after the user explicitly confirms the remote and branch.
- Create the PR with: summary, motivation, changes, test plan, screenshots for
  UI, risks, and follow-ups.
- Do not merge the PR yourself unless the user asks.
- Keep the worktree until the PR is merged or closed, then offer cleanup.

### Keep

- Leave the branch and worktree untouched.
- Report the path, branch, base commit, and how to resume.
- Do not delete anything.

### Discard

- Ask for explicit confirmation, including the branch name and the fact that
  unmerged commits will be lost.
- If confirmed:

```bash
git worktree remove <path>
git branch -D team/<slug>
```

- If the worktree has uncommitted changes, refuse to force-remove it without a
  second explicit confirmation and a clear warning.
- Never discard the user's main checkout.

## 5. Clean up and log

After the choice:

- remove temporary files created by the workflow;
- keep `.idrix/specs/` and `.idrix/plans/` records unless the user asks to
  delete them;
- append the outcome to `.idrix/plans/<slug>/finish.log`:

```text
<timestamp> finish=<merge|pr|keep|discard> branch=<branch> commit=<sha>
```

- confirm the final git state.

## 6. Final report

```text
Team workflow complete.
- Feature: <name>
- Choice: <merge / PR / keep / discard>
- Branch: <branch>
- Worktree: <path or "removed">
- Merge commit: <sha or "n/a">
- PR: <url or "n/a">
- Pushed: <yes/no>
- Verification: PASS
- Follow-ups: <list or "none">
```

## Guardrails

- No push by default. Push only on an explicit request.
- No merge with failing post-merge checks.
- No force-removal of a dirty worktree without a second explicit confirmation.
- No deletion of the user's main checkout or unrelated branches.
- No secrets in the final report.
- Do not present the finish menu until verification and review have passed.
