---
name: team-brainstorm
description: "Use as stage 1 of the Idrix Team workflow. Turns a non-trivial request into an approved spec by asking one clarifying question at a time, proposing 2–3 approaches, and stopping before any code."
allowed-tools: [read_file, list_dir, grep, web_fetch, ask_user]
---

# Team Brainstorm

This is the first stage of the Idrix Team workflow. The output is an approved
spec, not code. If the task is small enough for a single edit, say so and offer
the simple path instead of forcing the full team process.

## Stage 0: Confirm the process

Tell the user what will happen:

1. clarify the goal;
2. compare two or three approaches;
3. write a spec;
4. get explicit approval;
5. only then move to isolation and planning.

Ask whether they want the full team workflow or a direct implementation. Do not
start either until they choose.

## Stage 1: Read the context

Before asking anything, inspect:

- the request and any linked issue or document;
- the repository structure, README, and `IDRIX.md`;
- existing patterns that a solution should fit;
- the test, build, and run commands;
- constraints the user has already stated.

Write a short restatement:

```text
Goal: <one sentence>
Users: <who benefits>
Constraints: <known limits>
Unknowns: <what could change the design>
```

If the restatement is wrong, the user can correct it before the questions
begin.

## Stage 2: Ask one question at a time

Ask **one** clarifying question per turn. Wait for the answer before asking the
next. Do not send a numbered questionnaire, and do not bundle a question with a
proposed solution.

Good questions change the design:

- Who is the primary user, and what are they trying to finish?
- What must stay unchanged for this to be safe to ship?
- Which failure would be worst: wrong output, slow response, data loss, or a
  confusing experience?
- Is this a new surface or a change to an existing one?
- What is explicitly out of scope?
- What does "done" look like in observable behaviour?

Avoid questions whose answer is already in the repository. Avoid asking for
preferences you can decide yourself. Stop when you can write a spec without
guessing; usually three to seven questions is enough.

## Stage 3: Propose 2–3 approaches

Present 2–3 genuinely different approaches. A different colour, name, or
library is not a different approach.

```text
Approach A: <short name>
- Shape: <the core technical or product idea>
- Pros: <what it makes easy>
- Cons: <what it makes hard>
- Risks: <what could fail>
- Effort: <rough size>
- Best when: <condition>

Approach B: <short name>
...

Recommendation: <A/B/C> because <reason tied to the goal and constraints>.
```

Include the option of doing less, if a smaller change would solve the problem.
State which approach you recommend and why. Do not hide a weak option behind
neutral language.

## Stage 4: Approval gate

Ask the user to choose an approach or request changes. Do not start writing the
spec until they choose. If they ask you to decide, choose and state the
trade-off they are accepting.

## Stage 5: Write the spec

Save the approved direction to
`.idrix/specs/YYYY-MM-DD-<slug>.md` with:

```markdown
# <Feature name>

## Problem
<the user problem and why it matters>

## Users and jobs
<who needs it and what they are trying to do>

## Goals
<observable outcomes>

## Non-goals
<explicitly out of scope>

## Chosen approach
<the selected direction and why>

## Alternatives considered
<the rejected approaches and why>

## Behaviour
<user flows, states, errors, edge cases>

## Interface and data
<APIs, schemas, events, file formats, or UI surfaces>

## File map
<likely files and directories; exact paths where known>

## Acceptance criteria
<testable statements>

## Test plan
<unit, integration, end-to-end, manual checks>

## Risks and mitigations
<what could go wrong and how to reduce it>

## Open questions
<anything still unresolved and who decides>
```

Keep the spec concrete enough that a planner can turn it into tasks without
re-interviewing the user.

## Stage 6: Spec review and approval

Read the spec back in a short summary, point out the riskiest assumption, and
ask for explicit approval. Revise until the user says yes. Do not treat silence
as approval.

Only after approval may the workflow move to `team-worktree`. Do not write
production code, create branches, or install dependencies during brainstorm.

## Output

```text
Brainstorm complete.
- Goal: <one sentence>
- Questions asked: <n>
- Approaches presented: <n>
- Chosen approach: <name>
- Spec: <path>
- Approved: yes/no
- Open questions: <list or "none">
- Next stage: team-worktree
```

## Guardrails

- One question at a time. No questionnaires.
- Two or three real approaches, not cosmetic variants.
- No code and no implementation during this stage.
- No spec approval without an explicit yes.
- Do not invent user requirements to avoid asking.
- If the request is too vague to spec, say what is missing and stop.
