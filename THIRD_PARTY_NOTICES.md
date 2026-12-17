# Third-Party Notices

Idrix is licensed under the MIT License (see `LICENSE`). Third-party works
adapted or referenced by Idrix remain under their own licences and are credited
here.

## Superpowers

- **Used by:** the `team-*` skills (dev-team workflow).
- **Licence:** MIT.
- **Author / project:** Jesse Vincent and Prime Radiant (Superpowers).
- **Note:** Workflow stages and wording are adapted for Idrix's own skill
  formats; Idrix does not copy source code or prompts from Claude Code.

## claude-code-security-review

- **Used by:** the `security-audit` skill and security review classes.
- **Licence:** MIT.
- **Author / project:** Anthropic (`claude-code-security-review`).
- **Note:** Vulnerability classes and false-positive filter ideas are adapted.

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
