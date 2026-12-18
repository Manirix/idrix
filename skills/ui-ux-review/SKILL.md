---
name: ui-ux-review
description: "Use when critiquing a rendered interface against its brief. Checks hierarchy, layout, typography, contrast, states, accessibility, responsiveness, and the 14 banned AI-look patterns."
allowed-tools: [read_file, bash, grep, screenshot]
---

# UI/UX Review

A review is evidence, not a vibe. Inspect the rendered interface at real sizes,
compare it with the brief, and report defects with locations and proof. Do not
rewrite the design from memory; look at what the user will actually see.

## Inputs

Collect:

- the brief, `DESIGN.md`, and any acceptance criteria;
- the rendered page or app, not only the source;
- screenshots at desktop and mobile, plus tablet if the layout changes;
- the component and token files;
- the interactive states: hover, focus, active, disabled, loading, empty, error;
- light and dark mode if both are supported.

If the brief is missing, state the criteria you are using and mark them as
assumptions.

## Capture the evidence

1. Render the page in a real browser at 1280x800 desktop and 390x844 mobile.
   Add 768x1024 tablet if the layout has a middle breakpoint.
2. Capture the full page and the first viewport. Keep the images with the
   review.
3. Exercise the main interaction: open the menu, submit the form, trigger an
   error, reach the empty state, tab through the controls.
4. Test long content, missing images, zoomed text, and a narrow viewport.
5. Record the URL, viewport, theme, and build or commit you reviewed.

## Review dimensions

### 1. Brief fit and first impression

- Does the page communicate its purpose within a few seconds?
- Is the primary action obvious?
- Does the visual tone match the audience and the brief?
- Is there a focal point, or does everything compete equally?
- Does the page feel specific to this product, or could it be any product?

### 2. Hierarchy and scan path

- Is there one dominant heading per section?
- Does the eye move in a deliberate order?
- Are secondary actions visibly quieter than the primary?
- Is hierarchy carried by size, weight, and space, not colour alone?
- Are labels, captions, and metadata distinguishable from body copy?

### 3. Layout and responsiveness

- Is the grid consistent and the alignment intentional?
- Does the mobile layout reflow rather than shrink?
- Are there overflow, clipping, or horizontal-scroll problems?
- Do cards, tables, and forms remain usable at narrow widths?
- Is the content width appropriate for reading and for data?

### 4. Typography

- Is the type scale distinct and consistent?
- Is body text comfortable to read: size, line height, measure?
- Are headings tight enough to group with their content?
- Is the fallback stack acceptable if the webfont fails?
- Are there widows, orphans, awkward line breaks, or cramped labels?

### 5. Colour and contrast

- Measure body text at 4.5:1 and large text or essential UI at 3:1.
- Check muted text, placeholder text, borders, icons, and disabled states.
- Is colour ever the only signal for meaning or state?
- Does dark mode preserve hierarchy and contrast?
- Are focus rings visible against every background?

### 6. Spacing and rhythm

- Does spacing follow a scale, or are there ad-hoc values?
- Are related elements closer than unrelated ones?
- Do sections breathe, and does density vary?
- Are repeated components aligned to the same baseline and edges?

### 7. Components and states

- Buttons: primary, secondary, destructive, disabled, loading.
- Forms: labels, help text, validation, error recovery, success.
- Navigation: current location, overflow, mobile pattern.
- Cards: does each card need a boundary, or is spacing enough?
- Tables: alignment, sorting, empty state, small-screen behaviour.
- Feedback: loading, empty, error, permission denied, offline.
- Overlays: focus trap, escape, return focus, scroll lock.

### 8. Content and copy

- Is the copy real, specific, and tied to the product?
- Are there filler words, lorem ipsum, or generic placeholders?
- Are headings descriptive rather than clever but empty?
- Are error messages actionable and human?
- Is terminology consistent across the page?

### 9. Motion and interaction

- Does motion clarify cause and effect, or decorate?
- Are durations and easing appropriate?
- Does `prefers-reduced-motion` disable non-essential motion?
- Are hover and focus states present and distinct?
- Does anything move unexpectedly or trap attention?

### 10. Accessibility

- Semantic landmarks and heading order.
- Keyboard access to every action; no invisible focus.
- Programmatic labels for every form control.
- Alt text that serves the image's purpose.
- Touch targets at least 44x44 CSS pixels.
- Text resize and 200% zoom without loss of content.
- Status messages announced when they matter.
- No autoplaying media with sound; no seizure-inducing flashing.

### 11. The 14 banned patterns

Check the rendered page and the source for the patterns in `design-taste`.
Report the exact location: a file and line for source, or a selector and
screenshot region for the rendered page. A pattern is only acceptable when the
brief gives a concrete reason and the user has approved the exception.

### 12. Robustness

- Long words, long labels, and missing translations.
- Empty lists, zero results, and first-run states.
- Slow network and failed requests.
- Images that fail to load.
- Very large and very small data sets.
- Browser back/forward and deep links.

## Severity

| Level | Meaning | Action |
|---|---|---|
| Blocker | The page cannot be used, is inaccessible, or violates a hard requirement | Fix before release |
| Major | The page works but a core task, hierarchy, or accessibility requirement is undermined | Fix before release unless the user accepts the risk |
| Minor | Local quality issue that does not block the task | Fix in this pass if cheap |
| Polish | Taste-level refinement or nice-to-have | Optional; state the rationale |

Tie every finding to the brief or to a measurable standard. "I would have used
a different blue" is not a defect unless the brief or contrast check says so.

## Finding format

```text
[SEVERITY] <short title>
- Location: <file:line or selector / screenshot region>
- Evidence: <measurement, screenshot, or reproduction>
- Issue: <what is wrong and why it matters>
- Fix: <specific change>
- Status: open / fixed / accepted
```

## Fix loop

1. Fix blockers and majors first.
2. Re-render at the same viewports and re-measure.
3. Compare the new screenshot with the old one and with the brief.
4. Repeat for at most three rounds.
5. If a finding remains, state the trade-off and who accepted it.

Do not mark a finding fixed because the code changed. Mark it fixed when the
rendered evidence shows the problem is gone.

## Output

```text
UI/UX review
- Scope: <URL, viewports, theme, commit>
- Brief fit: <pass/needs work>
- Banned patterns: <n>/14 <locations>
- Blockers: <n>
- Major: <n>
- Minor: <n>
- Polish: <n>
- Accessibility: <pass/fail + key evidence>
- Responsiveness: <pass/fail + key evidence>
- Verdict: <ship / fix blockers / redesign>
```

Attach or reference the screenshots used. If you could not render the page,
say so and downgrade the confidence of visual findings; do not pretend a source
review is a rendered review.
