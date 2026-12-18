---
name: team-verify
description: "Use as stage 8 of the Idrix Team workflow. Runs the real test, build, lint, typecheck, and smoke commands, captures evidence, and refuses to claim done when any required check fails."
allowed-tools: [bash, read_file]
---

# Team Verify

**Evidence before claiming done.** Done means the required checks ran and
passed. It does not mean the code looks finished, the tests passed earlier, or
the implementer said so. This stage produces the evidence the finish stage
depends on.

## Preconditions

- The team review is approved.
- The worktree is the one under review.
- The plan records the required commands.
- No task is still in progress.

If the review is not approved, return to `team-review`; do not verify a change
with known blockers.

## 1. Establish the command set

Read the plan, `package.json`, the lockfile, the Makefile, or CI configuration.
Use the project's actual commands; do not invent them. Record:

```text
Install:   <command>
Typecheck: <command>
Lint:      <command>
Tests:     <command>
Build:     <command>
Smoke/E2E: <command>
Security:  <command, if relevant>
```

If a command does not exist, say so and use the closest required gate. Do not
silently skip a gate because it is inconvenient.

## 2. Run the checks in order

Use the worktree, not the main checkout. Capture the command, exit code, and
the relevant output for each.

```bash
# Example sequence; substitute the project's commands.
<install command>
<typecheck command>
<lint command>
<test command>
<build command>
<smoke command>
```

Rules:

- Run the full test suite, not only the targeted tests, unless the plan
  explicitly says otherwise.
- If a check fails, stop and record the failure. Do not continue to later gates
  and present a partial pass as success.
- If a check is flaky, re-run once to confirm; if it remains flaky, report it
  as a failure with the evidence, not as a pass.
- If a check cannot run in this environment, record why and what the user
  accepted as a substitute.
- Do not modify tests or configuration to make a gate pass.

## 3. Verify acceptance criteria

For each criterion in the spec, choose the strongest available evidence:

- an automated test;
- a command with a specific output;
- a rendered screenshot at the required viewport;
- a manual walkthrough with the exact steps and observed result.

Mark each criterion PASS, FAIL, or NOT VERIFIED. A criterion without evidence
is NOT VERIFIED, even if the code looks correct.

## 4. Check the non-functional gates

- No secrets or tokens in the diff, logs, build output, or screenshots.
- No debug logging, temporary files, or commented-out code left behind.
- The working tree contains only intended changes.
- The build artifact starts and the smoke path works.
- UI changes work at desktop and mobile sizes, with keyboard and reduced
  motion.
- Migrations, config, and environment variables are documented.
- The change does not widen permissions or bypass the project's safety rules.

## 5. Clean-install check

When practical, verify from a clean state:

```bash
# In a scratch copy or after removing generated dependencies.
<clean install command>
<build command>
<test command>
```

A green run with stale `node_modules`, a stale build directory, or a local
untracked file is not proof that a fresh checkout works. If a clean install is
too expensive or requires the network, say so and record the limitation.

## 6. Report

```text
Verification complete.
- Worktree: <path>
- Commit: <sha>
- Install:   <PASS/FAIL> - <command>
- Typecheck: <PASS/FAIL> - <command>
- Lint:      <PASS/FAIL> - <command>
- Tests:     <PASS/FAIL> - <command and counts>
- Build:     <PASS/FAIL> - <command>
- Smoke:     <PASS/FAIL> - <command>
- Security:  <PASS/FAIL/N/A> - <command>
- Acceptance criteria: <n>/<n> verified
- Secrets check: <PASS/FAIL>
- Clean install: <PASS/FAIL/N/A> - <note>
- Overall: PASS / FAIL
```

Attach the relevant output tails. Do not replace output with a summary like
"all good".

## 7. Handoff

- **Overall PASS:** hand off to `team-finish` with the evidence.
- **Overall FAIL:** return to the owning task or `team-debug`. Do not present
  the work as done. State exactly which gate failed and what evidence is needed
  to clear it.

## Guardrails

- Never claim a check passed without running it.
- Never hide a skipped, flaky, or partially run test.
- Never change a test or gate just to get a green result.
- Never push, merge, or delete the worktree during verification.
- Never include secrets or personal data in the report.
- If the environment cannot support a required check, say so explicitly and
  mark the overall result accordingly.
