---
name: frontend-design
description: "Use when building or reviewing the craft of a user interface: layout, typography, spacing, colour, components, motion, responsiveness, and accessibility."
allowed-tools: [read_file, write_file, edit_file, bash, screenshot]
---

# Frontend Design

Design is a series of decisions. Defaults are decisions someone else made for a
different product. This skill helps you make deliberate choices about layout,
type, spacing, colour, components, and motion, then carry them through the
implementation consistently.

## 1. Read the context before choosing a look

Collect:

- the brief, `DESIGN.md`, brand assets, and existing screens;
- the content: headings, body copy, data, images, empty states;
- the stack, component library, and styling system already in use;
- the constraints: accessibility, performance, locales, breakpoints, dark mode;
- the job of the page and the action the user should take.

If the page must fit an existing product, extend its system rather than
inventing a second one. If there is no system, define a small one before
building many components.

## 2. Choose a layout archetype

Name the archetype and say why it fits:

- editorial or narrative;
- product marketing with a strong proof section;
- dashboard or workspace;
- documentation or reference;
- commerce or catalogue;
- app shell with navigation and a work area;
- portfolio or case study.

Avoid starting from a centred hero by reflex. Ask what the reader needs first:
a claim, a demonstration, a comparison, a search box, a data summary, or a
task. Put that thing in the strongest position.

### Layout rules

- Use CSS Grid for page structure and Flexbox for one-dimensional alignment.
- Establish a maximum content width and a consistent gutter system.
- Create one dominant focal point per view, then a clear second and third.
- Let the reading order follow the DOM order; do not use visual order to hide
  a confusing structure.
- Use asymmetry when it helps hierarchy, not as decoration.
- Vary section rhythm: dense proof, quiet statement, visual break, detailed
  explanation. A page of identical sections has no rhythm.
- Design the mobile layout as a real layout, not a squeezed desktop.

## 3. Typography

- Choose typefaces for a reason: subject, era, voice, legibility, or brand.
  "Inter because it is the default" is not a reason.
- Define a scale, for example 12, 14, 16, 20, 25, 31, 39, 49, using a consistent
  ratio. Use no more than three or four sizes in one view.
- Body text is usually 16-18px with a line height of 1.5-1.7. Long-form measure
  is roughly 45-75 characters.
- Use weight, size, and space together for hierarchy. Do not rely on colour
  alone.
- Pair at most two families unless the brand already has a larger system. Check
  that the pairing has contrast in structure, not just in name.
- Set headings with tighter line height than body text, but not so tight that
  descenders collide.
- Provide a real fallback stack and test the layout with the fallback.
- Avoid all-caps for long text; use letter spacing deliberately when you do.

## 4. Colour

- Choose a dominant field, a neutral structure, and one accent. A 60-30-10
  balance is a useful starting point, not a law.
- Derive the palette from the subject, brand, or content. Do not default to
  purple-blue gradients.
- Define semantic tokens: background, surface, text, muted text, border,
  accent, accent-contrast, success, warning, danger, focus.
- Check contrast: 4.5:1 for normal text, 3:1 for large text and essential UI
  boundaries.
- Do not use colour as the only signal for state or meaning.
- If you support dark mode, design it as a separate set of tokens and check
  contrast again; do not simply invert the light palette.

## 5. Spacing and rhythm

- Use a spacing scale such as 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Use tighter spacing inside a component and larger spacing between sections.
- Align related elements to a shared edge or baseline; avoid arbitrary offsets.
- Let important elements breathe. Crowding is usually a hierarchy problem, not
  a reason to shrink type.
- Use optical adjustments only when the mathematical alignment looks wrong, and
  comment on them.

## 6. Components

Build from the smallest reusable pieces:

- **Buttons:** one primary action per view; secondary actions are quieter;
  destructive actions are clearly marked. Include hover, focus, active,
  disabled, and loading states.
- **Links:** distinguishable without colour alone, with a visible focus state.
- **Forms:** visible labels, helpful errors next to the field, sensible input
  types, and a clear submit state. Never use placeholder text as the only label.
- **Cards:** use a card only when the content needs a boundary. If spacing can
  group it, use spacing. Vary card structure by content instead of repeating
  the same icon-title-text block.
- **Navigation:** show current location, keep the number of primary items
  small, and make the mobile pattern obvious.
- **Tables and data:** align numbers, provide empty and loading states, and
  make overflow usable on small screens.
- **Feedback:** design empty, loading, error, success, and permission-denied
  states before you need them.
- **Overlays:** use a dialog only for a focused decision; return focus to the
  trigger when it closes.

Define radius, border, and shadow scales. Use them by component role, not by
copy-paste.

## 7. Motion

- Use motion to show cause and effect, spatial relationships, or progress.
- Keep interface transitions short: roughly 120-250ms for small changes and
  200-350ms for larger surfaces.
- Use ease-out for entering, ease-in for leaving, and a smooth standard curve
  for movement. Avoid linear motion for interface elements.
- Animate transform and opacity where possible; avoid layout-thrashing
  properties.
- Respect `prefers-reduced-motion` and provide a non-animated path.
- Do not animate everything. If motion does not clarify something, remove it.

## 8. Responsive behaviour

- Start with the smallest usable layout and add complexity at wider widths.
- Choose breakpoints from content pressure, not from device names.
- Reflow navigation, tables, cards, and forms intentionally.
- Keep touch targets at least 44x44 CSS pixels.
- Test long words, long labels, missing images, and zoomed text.
- Avoid horizontal scrolling unless the content is genuinely two-dimensional.

## 9. Accessibility

- Use native elements first: `button`, `a`, `input`, `label`, `nav`, `main`,
  `header`, `footer`, `dialog`.
- Keep a logical heading order and one main landmark.
- Every form control needs a programmatic label.
- Every image needs alt text that serves its purpose; decorative images use
  empty alt text.
- Keyboard access must reach every action, with a visible focus indicator.
- Do not trap focus except inside a modal, and always provide an escape.
- Announce dynamic status changes when they matter.
- Test with keyboard only and at 200% zoom.

## 10. Implementation order

1. Define tokens: colour, type, spacing, radius, shadow, motion.
2. Build the page shell and navigation.
3. Build the highest-value section with real content.
4. Add the remaining sections in reading order.
5. Add states: hover, focus, active, disabled, loading, empty, error.
6. Reflow for mobile and tablet.
7. Polish alignment, rhythm, and copy.
8. Render and critique; fix what the render reveals.

## Review checklist

- [ ] The layout archetype fits the content and the brief.
- [ ] One clear focal point and a deliberate scan path.
- [ ] Type scale, measure, and line height are intentional.
- [ ] Palette has a dominant field, neutrals, and one accent.
- [ ] Spacing follows a scale and section rhythm varies.
- [ ] One primary action per view; all states are designed.
- [ ] Motion is purposeful and respects reduced motion.
- [ ] Mobile is a real layout, not a squeezed desktop.
- [ ] Keyboard, focus, labels, alt text, and contrast pass.
- [ ] No banned "AI look" patterns remain (see `design-taste`).

## Output

When you finish, state the decisions a reviewer needs to trace:

```text
Frontend design decisions
- Archetype: <name and reason>
- Type: <families, scale, fallback>
- Colour: <dominant, neutral, accent, contrast notes>
- Spacing: <scale and section rhythm>
- Components: <key patterns and states>
- Motion: <approach and reduced-motion handling>
- Responsive: <breakpoints and reflow strategy>
- Known gaps: <short list>
```
