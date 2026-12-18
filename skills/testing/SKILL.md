---
name: testing
description: "Use when writing, running, or fixing tests. Follows red-green-refactor, favours behaviour over implementation, and requires real command output as evidence."
allowed-tools: [read_file, write_file, edit_file, bash]
---

# Testing

Tests are how you know the change works and how you keep it working. Write the
smallest test that expresses the required behaviour, watch it fail for the right
reason, make it pass, then clean up. Do not use tests as a transcript of the
implementation.

## 1. Choose the test level

- **Unit:** pure logic, parsing, validation, formatting, state transitions.
- **Integration:** a real boundary such as a database, filesystem, HTTP handler,
  or component with its dependencies.
- **End-to-end:** a user-visible flow through the running app.
- **Contract:** the shape and behaviour of a public API or module boundary.
- **Regression:** a specific bug that must never return.

Prefer the lowest level that can catch the bug. Use an end-to-end test when the
risk is in the wiring, not in the unit.

## 2. Red-green-refactor

### Red

1. Write one test for one behaviour.
2. Give it a name that states the behaviour and the condition, for example
   `rejects an expired token`.
3. Run the exact test command.
4. Confirm it fails for the expected reason: a missing behaviour, not a typo,
   missing import, or broken fixture.
5. Record the failing output.

If the test passes immediately, either the behaviour already exists or the test
is not exercising the change. Investigate before writing production code.

### Green

1. Write the minimum production code that makes the test pass.
2. Do not add speculative features or unrelated refactors.
3. Run the test again and confirm it passes.
4. Run the surrounding test file to catch collateral damage.

### Refactor

1. Improve names, structure, and duplication without changing behaviour.
2. Keep the test green after each small step.
3. Run the full suite before declaring the cycle complete.

Repeat for the next behaviour. Keep the loop short; a long red phase hides
mistakes.

## 3. Test design checklist

- One behaviour per test. Multiple assertions are fine when they describe the
  same outcome.
- Arrange, act, assert: make the setup, action, and result easy to see.
- Use real values that a reader can understand; avoid magic numbers without a
  comment.
- Test the public behaviour, not private implementation details.
- Make the test deterministic: no real clock, random seed, network, or shared
  mutable state unless the test is explicitly an integration test.
- Create and clean up fixtures; do not depend on test order.
- Prefer factories and builders over copy-pasted object literals.
- Assert the important thing, not merely that no error was thrown.
- For error paths, assert the error type and the useful message or code.
- For async code, await the actual completion; do not use arbitrary sleeps.
- For UI, query by role, label, or visible text; assert what the user sees.

## 4. Edge cases worth covering

- empty, null, undefined, and missing values;
- zero, one, many, and the maximum allowed;
- negative and out-of-range values;
- malformed input, wrong types, and unexpected fields;
- unicode, long strings, and whitespace-only input;
- permission denied and unauthenticated access;
- network failure, timeout, and retry;
- duplicate submission and idempotency;
- concurrent access and race conditions;
- partial failure and rollback;
- time zones, daylight saving, and date boundaries;
- large data sets and pagination boundaries.

Not every case needs a test in every change. Cover the cases that can plausibly
break the behaviour you are changing.

## 5. Run the tests correctly

Discover the project's commands from `package.json`, `pyproject.toml`,
`Cargo.toml`, `go.mod`, the Makefile, or CI configuration. Do not invent a
command.

Typical sequence:

```bash
# Fast feedback on the file you changed.
<targeted test command>

# Then the full suite.
<full test command>

# Then the build or typecheck if the project treats it as a gate.
<typecheck command>
<build command>
```

Capture the command, exit code, and relevant output. If a test is skipped, say
why. If the suite cannot run in this environment, say what is missing and what
you verified instead.

## 6. Triage failures

1. Read the failure message and the stack trace before changing anything.
2. Reproduce the failure in isolation.
3. Decide whether the test or the production code is wrong.
4. If the test is wrong, explain why and fix the test. Do not weaken an
   assertion just to get green.
5. If the code is wrong, fix the root cause, not the symptom.
6. Re-run the failing test, then the full suite.
7. If the failure is flaky, find the source of nondeterminism. Retries are not
   a fix.

Never delete, skip, or loosen a test to make a failing build pass unless the
user explicitly approves and the reason is recorded.

## 7. Coverage

Coverage is a diagnostic, not a goal. Use it to find untested branches and
error paths, not to justify tests that assert nothing. Report:

- the behaviours covered;
- the important behaviours still untested;
- any coverage number the project already measures, with the command used.

Do not chase 100% by testing getters and framework code.

## 8. Output

After a testing cycle:

```text
Testing complete.
- Behaviour: <what was tested>
- Test file: <path>
- Red: <command and expected failure>
- Green: <command and result>
- Refactor: <what changed, tests still green>
- Full suite: <command and result>
- Coverage or gaps: <notes>
```

## Guardrails

- Do not write production code before the failing test, unless the user
  explicitly approves an exception and the reason is recorded.
- Do not test implementation details that make refactoring painful.
- Do not use sleeps, arbitrary timeouts, or real external services in unit
  tests.
- Do not accept a snapshot blindly; inspect the diff.
- Do not add test-only branches to production code.
- Do not claim a suite passes without showing the command and the result.
