# Third-Party Notices

Idrix is licensed under the MIT License (see `LICENSE`). Third-party works
adapted or referenced by Idrix remain under their own licences and are credited
here.

## Superpowers

- **Used by:** the `team-*` skills (dev-team workflow).
- **Licence:** MIT.
- **Author / project:** Jesse Vincent and Prime Radiant (Superpowers).
- **Note:** The `team-*` skills implement the workflow stages in Idrix's own
  words: brainstorm, isolate, plan, execute, TDD, review, debug, verify and
  finish. No Superpowers source code, prompts or skill text is copied. The
  methodology is credited here and the skills remain original Idrix prose.

## claude-code-security-review

- **Used by:** the `security-audit` skill and security review classes.
- **Licence:** MIT.
- **Author / project:** Anthropic (`claude-code-security-review`).
- **Note:** Vulnerability classes and false-positive filter categories are
  adapted. The skill text is original Idrix prose; no upstream prompts or source
  code are copied.

## Third-party design skills

`impeccable` and `design-motion-principles` are third-party works. They are not
bundled or copied in this repository. Idrix's own design guidance is provided by
the bundled `design-taste`, `frontend-design`, `design-md` and `ui-ux-review`
skills. These are original Idrix equivalents for the craft, layout, critique
and motion concerns those third-party skills cover. Users who want the
third-party works can install them after reviewing their licences when the
`idrix skills add` review flow is available.

## Craft Pack and Idrix Hub items

The Craft Pack items (third-party design, motion, process and MCP items) and
Idrix Hub catalogue items are **not bundled** in the `idrixai` npm package.
They are fetched on the user's machine at a pinned commit, with their licence
shown before installation. Their notices are recorded in the local Idrix cache
when installed.

## Runtime dependencies

The npm package depends on third-party libraries (including the Vercel AI SDK,
Ink, React and Zod). Their licences are distributed with those packages in
`node_modules`; the authoritative licence texts are included in each package.
