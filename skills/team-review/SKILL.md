---
name: team-review
description: "Use as stage 6 of the Idrix Team workflow. Reviews the whole completed change against the spec and plan, ranks findings by severity, and blocks on critical or high issues before verification."
allowed-tools: [read_file, list_dir, grep, bash]
---

# Team Review

This is the whole-work review after every task has passed its own spec and
quality gates. It checks whether the pieces add up to the approved feature, not
whether each file looks nice in isolation.

## Preconditions

- All plan tasks are done.
- Each task passed its spec and quality reviews.
- The worktree is clean or its remaining changes are explained.
- The test, build, and lint commands are known.

If a task is still open, do not review the whole work; finish the task first.

## 1. Gather the evidence

Collect:

- the approved spec and plan;
- the diff from the worktree base commit to the current head;
- the commit list;
- the latest test, build, lint, and typecheck results;
- screenshots or manual evidence for UI changes;
- any accepted exceptions or follow-ups.

```bash
git log --oneline <base>..HEAD
git diff --stat <base>...HEAD
git diff <base>...HEAD
```

Read the full diff and the surrounding code for each changed area. Do not
review only the added lines when the change alters an existing contract.

## 2. Spec-compliance matrix

For every acceptance criterion, record:

| Criterion | Implementation | Evidence | Status |
|---|---|---|---|
| <criterion> | <files and behaviour> | <test, command, or manual check> | PASS/FAIL |

A criterion without evidence is not met. "The code looks right" is not
evidence. If a criterion was intentionally deferred, the user must have
approved the deferral and the plan must say so.

## 3. Quality review

Check the whole change for:

### Correctness

- All user flows, states, and error paths behave as specified.
- Boundary values, empty states, and malformed input are handled.
- Existing behaviour is preserved unless the spec changes it.
- Resources are closed and async work is awaited.

### Security

- Untrusted input does not reach dangerous sinks.
- Authorization is checked on every object access, not only in the UI.
- No secrets, tokens, or personal data are logged or committed.
- New dependencies are necessary and have no known critical advisory.
- For a deeper pass, load `security-audit` and apply its scope rules.

### Integration

- Tasks that were developed separately fit together.
- Database migrations, config changes, and API contracts are consistent.
- Feature flags, environment variables, and defaults are documented.
- No task left a temporary shim, debug log, or dead branch behind.
- Parallel tasks did not overwrite each other's work.

### Tests

- The suite covers the new behaviour and the important edge cases.
- Tests are deterministic and do not depend on order.
- No test was weakened or skipped to make the build pass.
- The full suite passes, not only the targeted tests.

### Maintainability

- Names and structure match the codebase.
- Duplication is justified or removed.
- Comments explain why, not what.
- Public behaviour is documented where the project expects it.
- The change does not include unrelated refactors.

### User experience

- The rendered result matches the brief and the design system.
- Empty, loading, error, and permission states are present.
- Accessibility checks pass: keyboard, focus, labels, contrast, reduced motion.
- Copy is real and specific; no placeholders remain.

## 4. Severity and blocking

| Level | Meaning | Action |
|---|---|---|
| Critical | Data loss, security vulnerability, broken core flow, or corrupted state | Block; fix before verification |
| High | Major bug, missing acceptance criterion, or likely production failure | Block; fix before verification |
| Medium | Real defect with limited impact or an important missing test | Fix or get explicit user acceptance |
| Low | Style, naming, small documentation gap, or optional simplification | Follow-up allowed |

Critical and high findings always block. Do not approve with a known critical
issue because the tests are green.

## 5. Finding format

```text
[SEVERITY] <short title>
- Location: <path>:<line>
- Problem: <what is wrong>
- Evidence: <reproduction, test output, or call site>
- Impact: <what can go wrong>
- Fix: <smallest correct change>
- Confidence: High / Medium / Low
```

## 6. Fix and re-review

Send blocking findings back to the execution stage. After the fix:

1. re-run the affected tests;
2. re-run the spec matrix for the changed criteria;
3. re-review the changed diff;
4. confirm the finding is actually resolved.

Do not close a finding because code changed. Close it when the evidence shows
the problem is gone.

## 7. Verdict

```text
Team review complete.
- Spec criteria: <n>/<n> met
- Critical: <n>
- High: <n>
- Medium: <n>
- Low: <n>
- Blocking findings: <list or "none">
- Accepted follow-ups: <list or "none">
- Verdict: APPROVE / CHANGES REQUIRED
- Next stage: team-verify
```

`APPROVE` means the work is ready for the verification stage, not that it is
ready to merge. `CHANGES REQUIRED` means return to execute and fix the blockers.

## Guardrails

- No rubber-stamp review. Read the diff and the evidence.
- No approval with failing tests, missing criteria, or unresolved critical/high
  findings.
- No scope creep: do not demand unrelated refactors.
- No style nitpick presented as a blocker.
- No secret values in the review output.
- No push or merge during review.
