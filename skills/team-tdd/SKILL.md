---
name: team-tdd
description: "Use as stage 5 of the Idrix Team workflow, or inside any task. Enforces red-green-refactor: no production code without a failing test first, then minimal code, then a safe refactor."
allowed-tools: [read_file, write_file, edit_file, bash]
---

# Team TDD

TDD is a control loop, not a ritual. Each loop proves one behaviour, keeps the
change small, and leaves the suite green. If you cannot write a failing test,
you do not yet know what the task requires.

## Preconditions

- The task has a concrete, observable behaviour.
- The test command is known and currently green (or the baseline exception is
  recorded).
- The test file location follows the project's convention.

If the task is purely configuration, documentation, or an environment change
with no meaningful automated assertion, ask the user to approve an exception
and record why. Do not silently skip the loop.

## The loop

### 1. Red: write one failing test

1. Pick the smallest behaviour from the task.
2. Add one test with a name that states the behaviour and condition.
3. Run the targeted test command.
4. Confirm the failure is the expected one: the behaviour is missing, not a
   syntax error, missing import, wrong path, or broken fixture.
5. Save the failing output.

```bash
# Example; use the project's actual command.
npx vitest run test/path/to/file.test.ts
```

If the test passes immediately, the behaviour may already exist or the test is
not reaching the change. Investigate before writing production code.

### 2. Green: write the minimum code

1. Implement only what the test requires.
2. Do not add speculative options, abstractions, or unrelated cleanups.
3. Run the targeted test again.
4. Run the surrounding test file to catch collateral damage.
5. Save the passing output.

If the test still fails, read the failure. Fix the code or the test based on
evidence, not on what you hoped would happen.

### 3. Refactor: clean up with the suite green

1. Rename, extract, or simplify without changing behaviour.
2. Run the targeted test after each small step.
3. Run the full suite at the end of the cycle.
4. Stop refactoring when the code is clear enough for the next behaviour.

Do not mix a refactor with a behaviour change. If the refactor reveals a new
behaviour, start a new red step.

### 4. Repeat

Move to the next behaviour. Keep each loop short. A long red phase accumulates
uncertainty and makes failures harder to attribute.

## Test quality

- One behaviour per test; multiple assertions are fine for one outcome.
- Arrange, act, assert; keep the setup readable.
- Test public behaviour, not private implementation details.
- Use deterministic inputs: no real clock, random seed, network, or shared
  mutable state in unit tests.
- Clean up fixtures and do not depend on test order.
- Assert the specific outcome, not merely that no error was thrown.
- For errors, assert the type and the useful message or code.
- For async work, await completion; do not use arbitrary sleeps.
- For UI, query by role, label, or visible text; assert what the user sees.
- Add a regression test for every bug fix.

## Edge cases

Cover the cases that can plausibly break this behaviour:

- empty, null, undefined, and missing values;
- zero, one, many, and the maximum;
- negative, out-of-range, and malformed input;
- unicode, long strings, and whitespace-only input;
- permission denied and unauthenticated access;
- timeout, retry, duplicate submission, and partial failure;
- concurrency and read-modify-write races;
- date, time zone, and daylight-saving boundaries.

## Exceptions

An exception requires explicit user approval and a recorded reason. Valid
examples:

- a generated file or vendor change with no test seam;
- a pure documentation or configuration change;
- an environment limitation that makes the test impossible to run locally.

Even then, add the closest possible regression check and state what remains
unverified. "It is hard to test" is not an exception.

## Evidence

Record for each loop:

```text
TDD cycle
- Behaviour: <one sentence>
- Test: <file and test name>
- Red: <command> -> <expected failure>
- Green: <command> -> <pass>
- Refactor: <what changed> -> <tests still pass>
- Full suite: <command> -> <result>
```

Do not claim red-green-refactor from memory. The commands and outputs are the
proof.

## Guardrails

- No production code before the failing test, unless the user approved an
  exception.
- Do not weaken, skip, or delete a test to get green.
- Do not change the test to match a bug.
- Do not add test-only branches to production code.
- Do not use sleeps, real network calls, or shared state in unit tests.
- Do not accept a snapshot without inspecting the diff.
- Do not refactor and change behaviour in the same step.
