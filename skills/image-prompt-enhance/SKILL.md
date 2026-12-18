---
name: image-prompt-enhance
description: "Use when a user gives a vague image request and needs a precise, reusable prompt for an image generator, vision model, or design mockup."
allowed-tools: [read_file, web_fetch]
---

# Image Prompt Enhance

A good image prompt is a compact art direction brief. It tells the generator
what the image is for, what must be visible, how it should be composed, and
what to avoid. Your job is to turn a vague request into a prompt that another
person could evaluate and another model could reproduce.

## 1. Classify the output

Identify which kind of image the user actually needs:

- UI or product mockup;
- hero or editorial image;
- product photograph;
- illustration or poster;
- icon or icon set;
- diagram, map, or infographic;
- texture, pattern, or background;
- character or mascot;
- logo concept or wordmark exploration.

The category determines which details matter. A UI mockup needs layout,
typography, and component states. A product photo needs material, lighting, and
camera angle. A diagram needs information hierarchy and labels.

## 2. Gather constraints

Ask at most three questions if the answer changes the prompt. Otherwise state
your assumptions and proceed. Useful constraints:

- where the image will appear and at what size;
- aspect ratio and required resolution;
- brand colours, fonts, logo, and existing art direction;
- text that must appear, and whether spelling must be exact;
- audience and tone;
- must-include and must-exclude elements;
- whether the result is a concept, a production asset, or a reference;
- whether people, faces, or real products are involved.

Do not ask a questionnaire. If the user says "just make it", make reasonable
assumptions and label them.

## 3. Build the prompt

Use this order. Omit a section only when it genuinely does not apply.

1. **Subject**: the main thing, described with nouns and measurable details.
2. **Context**: where it sits, what surrounds it, and what story it tells.
3. **Composition**: framing, crop, viewpoint, focal point, balance, negative
   space, and leading lines.
4. **Camera or view**: lens, distance, angle, depth of field, perspective, or
   orthographic/flat view for UI and diagrams.
5. **Lighting**: direction, quality, time of day, contrast, shadows, and mood.
6. **Palette**: dominant, secondary, and accent colours, with material or brand
   references.
7. **Materials and texture**: surface qualities, finish, grain, fabric, glass,
   paper, metal, or paint behaviour.
8. **Style and medium**: photography, 3D render, vector, gouache, ink, collage,
   editorial illustration, or interface screenshot. Describe the traits, not
   just the label.
9. **Detail level**: what is crisp, what is soft, and what is deliberately
   omitted.
10. **Typography**: only if text is required. Give exact words, hierarchy,
    alignment, and a fallback instruction if the generator cannot spell.
11. **Output specs**: aspect ratio, resolution, background, transparency, and
    safe margins.
12. **Negative constraints**: what must not appear.

### Make every adjective testable

Replace vague praise with a visual consequence:

- "modern" -> "geometric sans-serif, 8px grid, flat surfaces, one accent colour";
- "premium" -> "low-key lighting, deep shadow, restrained palette, fine grain";
- "friendly" -> "rounded forms, warm mid-tones, open body language, soft edges";
- "clean" -> "few elements, generous negative space, crisp edges, no texture";
- "dynamic" -> "diagonal composition, motion blur on one element, off-centre
  subject".

If an adjective cannot be photographed or drawn, it is not doing work in the
prompt.

## 4. Avoid generic AI imagery

Do not ask for, and actively suppress:

- purple-blue-pink gradient washes used as a default mood;
- glowing orbs, floating blobs, and neon halos;
- glassmorphism panels and lens flares with no light source;
- emoji used as icons or decorative elements;
- identical three-card compositions;
- generic "futuristic" cityscapes or stock-business people;
- meaningless particles, circuitry, or network lines;
- text-like gibberish where a real label should be.

Choose a specific art direction instead: a documentary photograph, a risograph
poster, a technical diagram, a paper cut-out, a studio product shot, a
high-contrast editorial portrait, or a flat interface mockup.

## 5. Offer controlled variants

When the user is exploring, produce two or three variants that change one
variable at a time:

- composition: centred vs asymmetric;
- lighting: soft daylight vs hard directional;
- palette: warm neutral vs cool neutral;
- medium: photograph vs illustration;
- density: minimal vs detailed.

Do not produce three random prompts and call them options. State what each
variant tests.

## 6. Templates

### UI or product mockup

```text
A <product type> interface for <audience>, showing <key screen and task>.
Layout: <structure, navigation, content hierarchy>. Typography: <family style,
scale, weight contrast>. Palette: <dominant, neutral, accent>. Components:
<buttons, cards, forms, data display>. Style: <flat, editorial, tactile,
technical>. View: straight-on screenshot, <aspect ratio>, <resolution>.
Include: <real labels and content>. Avoid: placeholder text, generic gradient
backgrounds, glass panels, emoji icons, floating blobs.
```

### Editorial illustration

```text
An editorial illustration about <idea>, for <publication and audience>.
Composition: <focal point, negative space, diagonal or grid>. Medium:
<gouache, ink, collage, vector, pencil>. Palette: <three to five colours>.
Texture: <paper grain, halftone, brush edges>. Lighting: <flat or directional>.
Style references: <descriptive traits, not living artists>. Aspect ratio:
<ratio>. Avoid: generic gradients, glowing particles, stock 3D shapes.
```

### Product photograph

```text
A <product> on <surface> in <environment>. Camera: <angle, lens, distance,
depth of field>. Lighting: <key, fill, rim, time of day>. Materials: <surface
finish, reflections, texture>. Palette: <colours>. Composition: <placement,
negative space for copy>. Output: <aspect ratio, resolution, background>.
Avoid: fake reflections, impossible shadows, floating objects, extra products.
```

### Icon set

```text
A set of <n> icons for <purpose>. Style: <stroke width, corner style, grid,
optical size>. Consistent metaphors: <list>. Colour: <single colour or limited
palette>. Output: <SVG or PNG, size, padding>. Avoid: mixed stroke weights,
emoji, detailed illustrations at small sizes, inconsistent perspectives.
```

### Diagram or infographic

```text
A <diagram type> explaining <process or relationship>. Structure: <nodes,
edges, hierarchy, reading order>. Labels: <exact text>. Visual language:
<lines, shapes, colour coding>. Typography: <hierarchy>. Output: <aspect ratio,
resolution, background>. Avoid: decorative 3D, unreadable labels, unnecessary
icons, ambiguous arrows.
```

## 7. Output format

Return the prompt in a copy-ready block, followed by the decisions behind it:

```text
Prompt:
<the complete prompt>

Negative prompt:
<what to suppress>

Assumptions:
- <assumption and why>

Recommended settings:
- Aspect ratio: <ratio>
- Resolution: <size>
- Variants: <what to change and why>

Quality check:
- Is the subject specific? <yes/no>
- Is the composition described? <yes/no>
- Is the lighting described? <yes/no>
- Is the palette constrained? <yes/no>
- Are text and spelling requirements explicit? <yes/no>
- Are the negatives specific? <yes/no>
```

## Guardrails

- Do not name living artists as style targets. Describe the visual traits
  instead.
- Do not ask for a real person's likeness, a trademark, or a copyrighted
  character without confirming the user has the right to use it.
- Do not include private or sensitive information in a prompt sent to an
  external service.
- If the request is for a UI, remember that an image generator produces a
  picture, not working code. Offer to turn the approved direction into a real
  interface with the design and frontend skills.
