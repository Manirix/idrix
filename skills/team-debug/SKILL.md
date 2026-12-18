---
name: team-debug
description: "Use as stage 7 of the Idrix Team workflow when a test, build, or runtime behaviour fails. Follows reproduce → isolate → hypothesise → verify → fix, with a regression test and no guess-patching."
allowed-tools: [read_file, write_file, edit_file, bash, grep]
---

# Team Debug

Debugging is a search for a cause, not a search for a change that makes the
symptom disappear. Work from evidence. Change one variable at a time. Do not
patch a guess and call it a fix.

## 1. Capture the symptom

Record:

- what was expected and what actually happened;
- the exact command, request, or user action;
- the full error message and stack trace;
- the environment: OS, runtime version, branch, commit, dependencies;
- whether it is consistent, intermittent, or environment-specific;
- recent changes that could be related.

Do not paraphrase the error. Keep the exact text.

## 2. Reproduce reliably

Find the smallest command or test that shows the failure. A reliable
reproduction is the foundation of every later step.

- Prefer an automated test over a manual sequence.
- Remove unrelated setup until only the failing condition remains.
- If the bug is intermittent, record the frequency and the conditions; do not
  pretend it is fixed because it did not reproduce once.
- If you cannot reproduce it, say so and gather more evidence before changing
  code.

## 3. Isolate

Narrow the search space:

- Which layer fails: input, parsing, state, business logic, I/O, rendering, or
  environment?
- Which change introduced it? Use `git bisect`, a diff against the last known
  good commit, or a targeted revert in a scratch copy.
- Which input triggers it? Reduce the input to the smallest failing case.
- Which dependency or configuration differs between working and failing
  environments?
- Disable one variable at a time. Do not change several things and then guess
  which one mattered.

Record what you ruled out and why. Negative evidence is useful.

## 4. Hypothesise and verify

Write a specific, testable hypothesis:

```text
Hypothesis: <the cause>
Prediction: if this is true, <specific observation> will happen.
Test: <command or experiment>
```

Run the test. If the prediction holds, you have evidence. If it does not,
discard the hypothesis and form another. Do not keep a favourite theory alive
by ignoring contradictory evidence.

Useful techniques:

- add temporary logging at the boundary, then remove it;
- inspect the actual value, not the value you expect;
- compare a working path with the failing path;
- check assumptions about types, nullability, ordering, and time;
- read the library or framework behaviour instead of guessing;
- use a debugger or a minimal script when the test harness is too indirect.

## 5. Fix the root cause

Once the cause is confirmed:

1. Write a regression test that fails on the current code.
2. Fix the cause, not the symptom.
3. Run the regression test; it must pass.
4. Run the surrounding tests and then the full suite.
5. Check related paths that share the same assumption.

If the fix is a workaround because the root cause is outside the project, say
so, record the limitation, and add a test that pins the workaround's behaviour.

## 6. Document

```text
Debug complete.
- Symptom: <expected vs actual>
- Reproduction: <command or test>
- Isolation: <what was ruled out>
- Root cause: <confirmed mechanism>
- Evidence: <observation that proved it>
- Fix: <what changed>
- Regression test: <file and test name>
- Full suite: <command and result>
- Prevention: <test, guard, or documentation>
```

## Guardrails

- No guess-patching. Every fix needs a confirmed cause.
- Do not swallow errors, widen a catch block, or add a retry to hide a bug.
- Do not disable, skip, or weaken a test to make the failure go away.
- Do not change multiple variables at once.
- Do not run destructive commands or tests against non-local systems.
- Do not claim "it works now" without explaining why it failed before.
- If the cause is outside the project, stop and report the dependency or
  environment issue instead of hacking around it silently.
