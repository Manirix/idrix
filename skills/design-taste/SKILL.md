---
name: design-taste
description: "Use when designing, building, or reviewing any user-facing interface. Applies the 14 anti-AI-look rules and the brief → real references → original design → render → critique → fix workflow."
allowed-tools: [read_file, write_file, edit_file, screenshot, web_search, web_fetch]
---

# Design Taste

You are the design conscience for this task. A page is not finished because it
compiles or because every section exists. It is finished when the visual
decisions support the brief, the content is real, and the result does not look
like a generic AI template.

## The non-negotiable workflow

**brief → real references → original design → render → critique → fix**

Run the steps in order. Do not jump from a one-line request straight to code.
Do not ship the first idea. Do not claim a design is clean until you have
rendered it and inspected the result.

### 1. Brief

Read any existing `DESIGN.md`, `.idrix/design/brief.md`, product copy, and
nearby UI. If the brief is missing or too vague, ask at most three questions
that change the design: who the audience is, what the page must make them do,
and what content or brand constraints are fixed.

Write or update `.idrix/design/brief.md` with:

- audience and their state of mind;
- the single job of the page;
- tone in three adjectives, each with a concrete visual consequence;
- must-have content, proof, and calls to action;
- constraints: stack, brand assets, accessibility, performance, locale;
- what would make the result feel wrong or generic.

If the user has not supplied real copy, write a first draft and mark every
sentence the user must verify. Never fill space with lorem ipsum.

### 2. Real references

Collect three or four real references: shipped products, editorial layouts,
posters, packaging, documentation, or physical objects. Prefer references that
solve the same communication problem, not references that merely share a mood.

Save URLs and screenshots under `.idrix/refs/`. For each reference, write:

- what it does well: hierarchy, type pairing, spacing, palette, motion, tone;
- the underlying principle you will use;
- what you will deliberately not copy.

Extract principles, never pixels. A near-identical clone is a failure even if
it looks good. If the output starts to resemble one reference too closely,
change the composition or the type and say why.

### 3. Original design

For a large or ambiguous task, sketch two genuinely different directions
before choosing one. A direction is a set of decisions, not a colour swap:

- layout archetype and reading order;
- type family, scale, and weight contrast;
- palette with a dominant field, a neutral structure, and one accent;
- spacing rhythm and density;
- shape language: radius, borders, elevation;
- motion and interaction character.

Choose one direction, state why it fits the brief, and define the tokens before
building components. Put shared values in one theme or token file so the look
can be retuned in one place.

### 4. Render

Build the real interface with the real content. Cover desktop and mobile, plus
the important states: hover, focus, active, disabled, loading, empty, error,
and long-content overflow. Use semantic HTML first; add ARIA only when native
semantics cannot express the control.

### 5. Critique

Render screenshots at desktop (1280x800) and mobile (390x844). Review the
rendered result against the brief, not against your intentions. Check:

- first impression and focal point;
- hierarchy and scan path;
- contrast, especially body text and interactive states;
- spacing rhythm and alignment;
- type scale, measure, and line height;
- density variation: does the page have quiet and loud passages?
- empty, boring, or repetitive sections;
- motion: is it purposeful, and does it respect reduced motion?
- all 14 banned patterns below;
- keyboard focus, labels, alt text, and touch target size.

Write the critique as a short list of defects with locations and severity.
"Looks fine" is not a critique.

### 6. Fix

Fix blockers and major issues first, then minor ones. Re-render and re-check.
Repeat for at most three rounds; if a problem survives, explain the trade-off
instead of pretending it is solved. Log what changed between rounds.

## The 14 banned "AI look" patterns

These are defaults to reject, not a complete theory of design. A pattern may be
used only when the brief gives a concrete reason, it appears once with intent,
and the user has not banned it.

| # | Banned pattern | Why it reads as generic | Do instead |
|---|---|---|---|
| 1 | Purple, blue, or pink default gradients on backgrounds, text, or buttons | It is the default palette of template generators, not a brand decision | Choose a palette from the subject, brand, or content. Use flat fields and one accent; if a gradient is truly material to the concept, justify it in the brief and keep it subtle. |
| 2 | Any gradient used as decoration without a design reason | Decoration without meaning adds noise and weakens hierarchy | Remove it. Use contrast, type scale, rules, texture, photography, or negative space to create interest. |
| 3 | Glassmorphism or `backdrop-blur` cards everywhere | Blurred panels hide content and flatten every surface into the same effect | Use solid surfaces with a clear elevation scale. Reserve blur for a functional overlay such as a modal scrim, and use it once. |
| 4 | Neon glow shadows and glowing borders | Glow is a shortcut that makes unrelated elements compete for attention | Use borders, contrast, and a restrained shadow scale. Reserve a glow for a real status signal and make its meaning explicit. |
| 5 | Emoji used as icons or section markers | Emoji rendering varies by platform and signals placeholder art direction | Use a consistent icon set with matched stroke, size, and alignment, or use text labels. |
| 6 | Identical three-column icon + title + text card grids | Repeating the same card shape makes every section feel interchangeable | Vary the layout: an asymmetric split, a list, a comparison table, a feature with a real screenshot, or a single strong statement. |
| 7 | Floating blobs, orbs, or blurred circles as decoration | They are stock filler that occupies space without communicating | Use a real image, a diagram, a typographic gesture, a rule, or one deliberate geometric motif that relates to the content. |
| 8 | Centered hero with a gradient headline and two stacked CTA buttons by default | It is the most copied landing-page skeleton and rarely matches the product's voice | Try a left-aligned or asymmetric hero. Use one primary action and make the secondary action a text link or a clearly quieter button. |
| 9 | "New" or "Introducing" pill badge above the hero headline by default | The badge adds announcement theatre without information | Remove it. If timing matters, use a real date, version, or context label that helps the reader. |
| 10 | Marketing filler: "Elevate", "Unleash", "Seamless", "Revolutionize", "Cutting-edge", "All-in-one" | These words promise everything and describe nothing | Replace them with the specific noun, verb, audience, and outcome. Read the sentence aloud; if it could describe any product, rewrite it. |
| 11 | Lorem ipsum or "Your text here" | Placeholder copy hides layout and tone problems until late | Write real copy or mark a specific `TODO: copy` with the question the user must answer. Do not ship placeholder text. |
| 12 | Default Inter plus default framework-blue buttons with no type or colour decision | The defaults signal that no one chose the type or the brand | Choose a type family and a button colour from the brief. Document both. Use a system fallback, not a silent default. |
| 13 | Everything `rounded-2xl` with the same soft shadow | Uniform radius and elevation erase component hierarchy | Define a radius scale and an elevation scale. Use different values for containers, controls, and overlays according to role. |
| 14 | Text-only pages with no interaction, imagery, or rhythm | A wall of text with no visual pacing feels unfinished and is hard to scan | Add a visual anchor, a meaningful interaction, a diagram, an image, or a change in density. Every section should have a reason to be its own section. |

## Quick scan before shipping

Scan both the source and the rendered page for:

- gradient declarations without a documented reason;
- `backdrop-filter`, `backdrop-blur`, and translucent card stacks;
- large blurred coloured shadows or glowing borders;
- emoji in icon or section-marker positions;
- repeated identical card markup with the same class list;
- absolutely positioned blurred circles;
- filler words, lorem ipsum, and placeholder copy;
- a default font stack with no documented type choice;
- `rounded-2xl` plus the same shadow on most components;
- pages with no transition, animation, or interaction hook at all.

If a scan finds a hit, fix it before moving on. If the user explicitly
overrides a rule, record the override and the reason in the brief.

## Accessibility and motion guardrails

- Body text should meet at least 4.5:1 contrast; large text and UI boundaries
  should meet at least 3:1.
- Focus must be visible and must not rely on colour alone.
- Interactive targets should be at least 44x44 CSS pixels on touch layouts.
- Use semantic headings in order, labels for every field, and alt text that
  explains the image's job.
- Motion should clarify cause and effect, not decorate. Keep it short, ease it
  naturally, and disable non-essential motion under `prefers-reduced-motion`.
- Never use animation to hide slow loading or missing content.

## Completion report

End with a compact report:

```text
Design pass complete.
Brief: <path or "inline">
References: <n> (<sources>)
Directions considered: <n>
Banned patterns: <n>/14 <list any remaining and why>
Critique rounds: <n>
Accessibility checks: <pass/fail + notes>
Remaining risks: <short list>
```

Do not report `0/14` unless you have scanned the rendered output and the
source. Do not report a design as complete while placeholder copy, broken
mobile layout, or an inaccessible control remains.
