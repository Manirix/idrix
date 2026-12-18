---
name: design-md
description: "Use when a project has a DESIGN.md brand spec, or when the user wants to create or update one. Reads and writes the open DESIGN.md format without copying proprietary text."
allowed-tools: [read_file, list_dir, write_file, edit_file]
---

# Design MD

`DESIGN.md` is the project's design contract: a human-readable brand and UI
specification that both people and agents can follow. This skill explains how
to read it, obey it, create it, and keep it consistent with the code.

## Precedence

Use this order when instructions conflict:

1. An explicit, current instruction from the user.
2. The project's `DESIGN.md`.
3. Existing design tokens and component conventions.
4. This skill's defaults.
5. Framework defaults.

If the user asks for something that contradicts `DESIGN.md`, point out the
conflict and ask whether to update the spec or make a one-off exception. Never
silently fork the system.

## Reading an existing DESIGN.md

1. Locate `DESIGN.md` at the project root. If the user names another path, use
   that path.
2. Read the whole file before touching UI code.
3. Summarise the active values you will use:
   - colour tokens and their roles;
   - type families, sizes, weights, and line heights;
   - spacing base and scale;
   - radii, borders, shadows, and elevation;
   - component patterns and states;
   - motion durations, easing, and reduced-motion rules;
   - voice, copy rules, imagery, and iconography.
4. Check for gaps or contradictions. If a needed value is missing, propose an
   addition to `DESIGN.md` rather than inventing a one-off value in a
   component.
5. Apply the spec consistently. When you use a token, use its semantic name,
   not a raw hex value copied into a component.

If the file is empty or only a stub, treat it as a request to create a spec and
follow the writing workflow below.

## Writing or updating DESIGN.md

### 1. Gather the inputs

Collect the brief, existing screens, brand assets, logo usage, typography,
colour values, component library, accessibility requirements, and any copy
guidelines. If a value is unknown, mark it as an open question; do not invent a
brand fact and present it as settled.

### 2. Propose the structure

Show the user the sections you intend to write and the values you have. Get
approval before replacing an existing spec. For a new spec, write a draft and
ask for corrections.

### 3. Write the spec

Use Markdown with short prose, tables, and code fences. A complete spec usually
contains:

| Section | What to include |
|---|---|
| Overview | What the product is, who it serves, and the feeling the design should create |
| Principles | Three to six design principles with practical consequences |
| Colour | Semantic tokens, exact values, usage rules, contrast notes, dark-mode mapping |
| Typography | Families, fallback stacks, scale, weights, line heights, measure, usage |
| Spacing | Base unit, scale, section rhythm, density rules |
| Shape and elevation | Radius scale, border widths, shadow scale, when to use each |
| Components | Buttons, links, forms, cards, navigation, tables, dialogs, feedback |
| States | Hover, focus, active, disabled, loading, empty, error, success |
| Motion | Durations, easing, choreography, reduced-motion behaviour |
| Voice and copy | Tone, sentence style, terminology, capitalisation, error wording |
| Imagery and icons | Style, stroke, colour, aspect ratios, alt-text rules |
| Accessibility | Contrast targets, focus rules, keyboard requirements, target sizes |
| Do and don't | Short examples of correct and incorrect application |
| Tokens | Mapping from semantic names to CSS variables or theme keys |

### 4. Use exact, testable values

- Write colours as hex, RGB, or OKLCH values, not "brand blue".
- Write type sizes and line heights in concrete units.
- Write spacing as a scale, not "generous".
- Write motion as duration plus easing, not "smooth".
- Write copy examples, not adjectives about the voice.
- Give every token a semantic name and a role.

### 5. Keep it original

`DESIGN.md` is an open specification format. Follow the format semantics of the
file in front of you. Do not paste proprietary text, brand guidelines, or
another company's design system into the project. When you reference an
external source, record the URL and the licence in a short source note.

## Format rules

- Start with a title and a one-paragraph overview.
- Use tables for tokens and scales; use code fences for CSS variables, JSON, or
  token exports.
- Keep one source of truth per value. If a token appears in code, link to the
  token file rather than duplicating the value in prose.
- Date or version breaking changes in a short changelog at the end.
- Mark unresolved decisions with `Open question:` and an owner.
- Do not include secrets, private customer data, or unreleased brand assets
  without permission.

## Validation checklist

Before declaring the spec complete:

- [ ] Every colour has a value, a semantic name, and a usage rule.
- [ ] Every type size has a weight, line height, and intended use.
- [ ] Spacing has a base unit and a named scale.
- [ ] Radius, border, and shadow values form a coherent scale.
- [ ] Components list their states, not just their default appearance.
- [ ] Motion includes reduced-motion behaviour.
- [ ] Voice guidance includes real before/after examples.
- [ ] Contrast targets are stated and checked.
- [ ] Tokens map to the actual theme or CSS variables used by the code.
- [ ] No placeholder copy or unresolved contradictions remain.

## Output

For a read task:

```text
DESIGN.md applied.
- Path: <path>
- Tokens used: <list>
- Gaps or conflicts: <list or "none">
```

For a write task:

```text
DESIGN.md updated.
- Path: <path>
- Sections changed: <list>
- Open questions: <list or "none">
- Follow-up code changes: <list or "none">
```
