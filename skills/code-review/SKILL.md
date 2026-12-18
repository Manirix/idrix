---
name: code-review
description: "Use when reviewing a diff, branch, or pull request for correctness, security, tests, maintainability, and spec compliance. Produces severity-ranked findings with file:line evidence."
allowed-tools: [read_file, bash, grep]
---

# Code Review

Review the change, not the author. Your job is to find defects that matter,
prove them with evidence, and separate blocking problems from optional polish.
A review that lists only style preferences is not a review.

## 1. Establish the review scope

Identify:

- the base branch or commit and the head being reviewed;
- whether the diff includes staged, unstaged, or committed changes;
- the plan, issue, or acceptance criteria the change is supposed to satisfy;
- the test, build, lint, and typecheck commands;
- any generated files, lockfiles, migrations, or vendored code that should be
  reviewed differently.

Useful commands, adapted to the project:

```bash
git status --short
git diff --stat <base>...HEAD
git diff <base>...HEAD
git log --oneline <base>..HEAD
```

Read the full diff first, then the surrounding code for every changed function.
A diff-only review misses broken callers, stale tests, and contract changes.

## 2. Review in passes

### Pass A: spec compliance

- Does the change implement what the plan or issue asked for?
- Are all acceptance criteria covered?
- Is anything out of scope included without explanation?
- Are user-visible strings, errors, and docs consistent with the change?
- If the change deviates from the plan, is the reason recorded and sound?

### Pass B: correctness

- Are the inputs, outputs, and edge cases handled?
- Are null, empty, zero, negative, maximum, and malformed values safe?
- Are errors caught at the right level and surfaced with useful context?
- Are resources closed: files, sockets, timers, subscriptions, transactions?
- Are state transitions valid and idempotent where needed?
- Is there an off-by-one, ordering, or boundary error?
- Does the change break an existing caller or public contract?

### Pass C: security

- Untrusted input reaching SQL, shell, HTML, paths, URLs, templates, or
  deserialization.
- Missing authentication or authorization checks, especially object-level.
- Secrets in source, logs, errors, fixtures, or test output.
- Weak crypto, predictable randomness, or unsafe defaults.
- New dependencies with known advisories or unnecessary privilege.
- For a deeper pass, load `security-audit` and review the diff with its scope
  rules.

### Pass D: data and API contracts

- Schema, migration, and serialization changes are backward compatible or have
  a migration plan.
- API shapes, status codes, and error bodies match the documented contract.
- Pagination, sorting, filtering, and time zones behave consistently.
- Caches and indexes are invalidated or updated correctly.

### Pass E: concurrency and performance

- Shared state is protected; locks have a consistent order.
- Async work is awaited, cancelled, and deduplicated correctly.
- No unbounded loops, N+1 queries, or accidental O(n^2) work on hot paths.
- The change does not add a blocking call to an interactive path without need.
- Performance claims are measured, not assumed.

### Pass F: tests

- Is there a test that fails without the change and passes with it?
- Do tests cover the important edge cases and error paths?
- Are assertions specific enough to catch a regression?
- Are tests deterministic, isolated, and free of sleeps or real network calls?
- Did the change weaken, skip, or delete an existing test? If so, why?

### Pass G: maintainability and style

- Names describe intent; functions have one job.
- Duplication is removed only when the shared abstraction is clear.
- Comments explain why, not what.
- Error messages are actionable.
- The change follows the project's existing patterns and formatting.
- Public behaviour is documented where the project expects it.

## 3. Verify the claims

Run the checks the change is supposed to pass:

```bash
# Use the project's actual commands.
npm run typecheck
npm run lint
npm test
npm run build
```

If a command cannot run, say why. Do not report "tests pass" without the
command and its result. For UI changes, render the affected screens and check
the states, not just the source.

## 4. Severity and blocking

| Level | Meaning | Blocks merge? |
|---|---|---|
| Critical | Data loss, security vulnerability, broken core flow, or corrupted state | Yes |
| High | Major bug, missing acceptance criterion, or likely production failure | Yes |
| Medium | Real defect with limited impact, missing test for an important path, or maintainability risk | Usually; ask the user |
| Low | Style, naming, small documentation gap, or optional simplification | No |

Do not inflate severity to win an argument. Do not downgrade a security or data
integrity issue because the fix is inconvenient.

## 5. Finding format

For each finding:

```text
[SEVERITY] <short title>
- Location: <path>:<line>
- Problem: <what is wrong>
- Evidence: <reproduction, test output, call site, or reasoning>
- Impact: <what can go wrong and for whom>
- Fix: <the smallest correct change>
- Confidence: High / Medium / Low
```

Include a suggested patch only when it is small and unambiguous. Do not rewrite
the author's architecture in a review comment.

## 6. False-positive discipline

Before reporting, check:

- Is the issue introduced by this change, or pre-existing? Pre-existing issues
  are still worth noting, but label them clearly and do not block this change
  unless the change makes them worse.
- Did you read the caller and the test that exercises the path?
- Is the "missing validation" actually handled by a framework, middleware, or
  database constraint?
- Is the "hardcoded secret" a fake fixture or an example value?
- Is the style issue already enforced by the formatter or linter? If so, do not
  duplicate it as a review finding.
- Is the requested refactor necessary for this change, or is it scope creep?
- Can you state a concrete failure scenario? If not, lower the confidence or
  drop the finding.

## 7. Review output

Start with a one-paragraph summary: what the change does, whether it matches the
spec, and the overall risk. Then list findings grouped by severity. End with a
verdict:

```text
Code review summary
- Scope: <base>...<head>, <n> files, <n> lines
- Spec: <met / partially met / not met>
- Tests: <command and result>
- Build: <command and result>
- Critical: <n>
- High: <n>
- Medium: <n>
- Low: <n>
- Verdict: APPROVE / APPROVE WITH FOLLOW-UPS / CHANGES REQUIRED
```

If the verdict is APPROVE WITH FOLLOW-UPS, list exactly what must be fixed
before merge and what can wait. If it is CHANGES REQUIRED, state the blocking
findings and the evidence needed to clear them.

## Guardrails

- Do not push, merge, or rewrite history unless the user explicitly asks.
- Do not print secrets, tokens, or personal data found in the diff. Mask them.
- Do not run destructive commands to test a hypothesis.
- Do not approve because the tests are green if the tests do not cover the
  changed behaviour.
- Do not block on personal taste when the project has no standard and the
  choice is defensible.
