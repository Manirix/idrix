---
name: team-execute
description: "Use as stage 4 of the Idrix Team workflow. Runs the approved plan with a fresh subagent per task, then a spec-compliance review and a separate quality review before moving on."
allowed-tools: [task, read_file, list_dir, grep, write_file, bash]
---

# Team Execute

You are the orchestrator. The main context holds the plan and the review
decisions; implementation happens in fresh subagents with their own context and
tool limits. Every task passes two gates before the next task starts: **spec
compliance**, then **quality**.

## Preconditions

- The plan is approved.
- The worktree exists and the baseline is green.
- The task graph and parallel-safe flags are recorded.
- The user has agreed to the commit policy and knows nothing will be pushed.

If the plan is missing or unapproved, stop and return to `team-plan`.

## 1. Build the task queue

Read the plan and create a queue with statuses:

```text
pending -> in_progress -> spec_review -> quality_review -> done
                         \-> changes_requested
```

Respect dependencies. Do not start a task whose prerequisites are not done.
Update the queue after every transition so a resumed session can continue.

## 2. Dispatch one task to a fresh subagent

For each task, spawn a new implementation subagent. Do not reuse a subagent
from a previous task; fresh context prevents drift and keeps the main context
small.

The prompt must contain:

- the task id, goal, and the exact files to touch;
- the code outline and the relevant existing code;
- the test-first requirement and the verification command;
- the acceptance criteria and what is out of scope;
- the project conventions and commands;
- the worktree path and branch;
- the rule: do not push, do not touch unrelated files, do not widen
  permissions;
- the required return format: summary, changed files, commands run, output,
  remaining risks.

Give the subagent only the tools the task needs. A skill or subagent may narrow
the session's permissions, never widen them.

## 3. Spec-compliance review

When the implementation returns, review the diff against the task before
looking at style:

- Were only the approved files touched?
- Does the implementation match the outline and data shapes?
- Is every acceptance criterion met?
- Is the required test present and failing before the change / passing after?
- Did the verification command run, and what was the result?
- Is anything unrelated or out of scope included?

The orchestrator may perform this check because it holds the plan. For a large
or ambiguous task, use a fresh read-only reviewer instead.

Result:

```text
Task <id> spec review: PASS / FAIL
- Files: <expected vs actual>
- Criteria: <covered / missing>
- Tests: <evidence>
- Gaps: <list>
```

If FAIL, send the exact gaps back to the implementation subagent (or a fresh
fixer), then re-run the spec review. Do not start the quality review while the
spec is unmet.

## 4. Quality review

After the spec passes, spawn a **fresh, read-only quality reviewer**. It should
not be the implementer and should not edit code. Ask it to check:

- correctness and edge cases;
- error handling and failure modes;
- security implications, including input handling and secrets;
- test quality: would the test catch a regression?
- maintainability and consistency with the codebase;
- performance or resource risks;
- documentation or migration gaps.

The reviewer returns findings with severity, file:line, evidence, and a
suggested fix. Critical and high findings block. Medium findings block unless
the user accepts them; low findings may be follow-ups.

```text
Task <id> quality review: PASS / FAIL
- Critical: <n>
- High: <n>
- Medium: <n>
- Low: <n>
- Blocking findings: <list>
```

If FAIL, send the blocking findings to a fresh fixer, then re-run the spec and
quality reviews for the changed work. Do not skip the re-review because the fix
"looks small".

## 5. Commit the task

Only after both gates pass:

```bash
git status --short
git add <the task's files>
git commit -m "<type>(<scope>): <task summary>"
```

Keep the commit scoped to the task. Do not include unrelated changes. Never
push. If the user asked for one final commit instead of per-task commits,
respect that and keep the working tree clean between tasks.

## 6. Parallel dispatch

Run tasks concurrently only when the plan marks them independent and:

- they touch disjoint files;
- they do not share a mutable fixture, database, or generated output;
- each has its own verification command;
- you can review each result separately.

Assign one writer per file. If two tasks need the same file, serialise them.
After each parallel task returns, run its spec and quality reviews before
merging the result into the queue state.

## 7. Log and continue

Append to `.idrix/plans/<slug>/execute.log`:

```text
<timestamp> task <id> <name> spec=PASS quality=PASS commit=<sha>
```

Update the plan checkboxes and the session todo list. Move to the next ready
task. If a task is blocked, record the blocker and ask the user rather than
inventing a workaround.

## 8. Handoff

When every task is done, run a quick whole-suite check and hand off to
`team-review`. Do not claim the feature is complete; that is the review and
verify stages' job.

## Output

```text
Execution complete.
- Tasks done: <n>/<n>
- Commits: <list of shas>
- Spec failures resolved: <n>
- Quality failures resolved: <n>
- Blocked tasks: <list or "none">
- Working tree: clean / dirty
- Next stage: team-review
```

## Guardrails

- Fresh subagent per task; do not let one subagent carry context across tasks.
- Spec review before quality review, every time.
- No task is done until both gates pass and evidence is recorded.
- No push, no force, no history rewrite.
- No subagent may widen permissions or touch files outside its task.
- Do not combine tasks to save time; split them instead.
- Do not hide a failed verification behind a later green run.
