---
name: team-plan
description: "Use as stage 3 of the Idrix Team workflow. Breaks the approved spec into 2–5 minute tasks with exact file paths, code outlines, verification commands, and dependencies, then gets plan approval."
allowed-tools: [read_file, list_dir, glob, grep, write_file]
---

# Team Plan

Turn the approved spec into a plan that a fresh subagent can execute without
guessing. Every task must be small, independently verifiable, and explicit
about the files it touches. No production code is written during planning.

## Preconditions

- The spec is approved.
- The worktree exists and the baseline is green, or the user has accepted a
  documented exception.
- The repository has been read enough to know the real paths and conventions.

## 1. Read the spec and the code

Read the spec, the relevant source files, the test layout, and the project
commands. Identify:

- the files that must change;
- the files that must not change;
- existing patterns to follow;
- the tests that already cover the area;
- the commands that prove each task works.

Do not invent file paths. Confirm them with `read_file`, `grep`, or a directory
listing.

## 2. Decompose into small tasks

A task should take roughly 2–5 minutes of focused work. Split by behaviour, not
by layer alone. Prefer a vertical slice that can be verified end to end.

Each task must have:

- a stable id and a short name;
- the user-visible or system behaviour it delivers;
- exact files to create or modify;
- a code outline: functions, types, data shapes, or component structure;
- the test to write first or alongside the change;
- the exact verification command and expected result;
- dependencies on other tasks;
- whether it can run in parallel;
- a rollback or revert note for risky changes.

If a task cannot be verified, it is not a task yet. If it takes longer than
five minutes, split it.

## 3. Task format

```markdown
### Task 3: Reject expired invitation tokens

- **Depends on:** Task 2
- **Parallel-safe:** no (touches `src/auth/invite.ts`)
- **Files:**
  - `src/auth/invite.ts` (modify `acceptInvite`)
  - `test/auth/invite.test.ts` (add expired-token case)
- **Outline:**
  - Add `isExpired(invite, now)` and call it before the database write.
  - Return `InviteExpiredError` with a stable code.
- **Test first:** `acceptInvite rejects an expired token` must fail before the
  change and pass after it.
- **Verify:** `npx vitest run test/auth/invite.test.ts` -> all tests pass.
- **Estimate:** 4 minutes.
- **Rollback:** revert the two files; no migration.
```

## 4. Order and parallelise

Build a dependency graph. Put foundational changes first: schema, types, shared
helpers, and test fixtures. Then implement behaviour. Then integration and
polish.

Tasks may run in parallel only when:

- they do not touch the same file;
- they do not depend on each other's output;
- they do not race on the same database, fixture, or generated file;
- each has its own verification command.

When in doubt, serialise. A parallel conflict costs more than a few minutes of
sequential work.

## 5. Write the plan

Save it to `.idrix/plans/YYYY-MM-DD-<slug>.md` with:

```markdown
# Plan: <feature>

- Spec: <link>
- Worktree: <path>
- Baseline: <commands and results>
- Branch: team/<slug>

## Goal
<one paragraph>

## Task graph
<ordered list or small diagram>

## Tasks
<the task blocks>

## Acceptance criteria mapping
| Criterion | Tasks | Evidence |
|---|---|---|

## Risks
<what could go wrong and the mitigation>

## Out of scope
<what this plan deliberately does not do>

## Done when
<the commands and manual checks that prove the whole feature works>
```

## 6. Self-review the plan

Before showing it, check:

- [ ] Every acceptance criterion maps to at least one task.
- [ ] Every task has exact file paths, not "the auth module".
- [ ] Every task has a verification command and expected result.
- [ ] Every task is 2–5 minutes; oversized tasks are split.
- [ ] Tests are written before or with the behaviour, not after everything.
- [ ] Dependencies and parallel-safe flags are accurate.
- [ ] No task modifies files outside the worktree.
- [ ] Risky tasks have a rollback note.
- [ ] The plan does not include unrelated refactors or scope creep.
- [ ] The final verification includes the full suite and build.

If a task is vague, rewrite it. If the spec is too vague to produce a task,
return to `team-brainstorm` with the specific gap.

## 7. Approval gate

Show the task list, the dependency order, the estimated effort, and the
riskiest task. Ask for explicit approval. Revise until the user says yes. Do
not start execution on a plan the user has not approved.

## Output

```text
Plan ready.
- Spec: <path>
- Plan: <path>
- Tasks: <n>
- Parallel batches: <n>
- Estimated effort: <rough>
- Riskiest task: <id and why>
- Approval: pending / approved
- Next stage: team-execute
```

## Guardrails

- No production code during planning.
- No vague tasks, invented paths, or missing verification.
- No task larger than roughly five minutes.
- No plan that silently drops an acceptance criterion.
- No execution before explicit plan approval.
