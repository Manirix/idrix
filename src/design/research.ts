/**
 * Design research notes (DES-2).
 *
 * The offline fallback records the reference URLs, what was observed and what
 * not to copy. When the web tool is available the same shape can be filled with
 * live screenshots saved under `.idrix/refs/`.
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'

export interface DesignReference {
  id: string
  title: string
  url: string
  source: string
  observations: string[]
  borrow: string[]
  avoid: string[]
}

export const BAKERY_REFERENCES: readonly DesignReference[] = [
  {
    id: 'ref-1',
    title: 'Tartine Bakery — editorial restraint',
    url: 'https://www.tartinebakery.com/',
    source: 'Bakery website (public reference)',
    observations: [
      'Large serif headlines over a quiet cream background; food photography carries the colour.',
      'Generous white space between the masthead and the product list.',
      'Navigation is short and literal — bread, pastry, visit — not slogan-led.',
    ],
    borrow: ['Serif display voice', 'Quiet cream + one warm accent', 'Literal navigation labels'],
    avoid: ['Copying photography or brand assets', 'Using a full-bleed hero when we have no photograph'],
  },
  {
    id: 'ref-2',
    title: 'King Arthur Baking — practical menu structure',
    url: 'https://www.kingarthurbaking.com/',
    source: 'Baking resource (public reference)',
    observations: [
      'Dense information is made readable with clear section headings and consistent row rhythm.',
      'Prices and practical details sit close to the item name rather than in separate badges.',
      'The tone is helpful and specific: ingredients, timing, method.',
    ],
    borrow: ['Scannable menu rows', 'Specific, plain-spoken copy', 'Consistent vertical rhythm'],
    avoid: ['Cloning the site layout', 'Dense multi-column mega-menus'],
  },
  {
    id: 'ref-3',
    title: 'Awwwards — Food & Drink collection',
    url: 'https://www.awwwards.com/websites/food-drink/',
    source: 'Design gallery (public reference)',
    observations: [
      'Motion that works is restrained: small reveal offsets and confident hover responses.',
      'The strongest food sites use one dominant visual idea rather than many decorative effects.',
      'Colour palettes stay narrow: one background, one ink, one accent.',
    ],
    borrow: ['Short scroll-reveal offset', 'One primary action per view', 'Narrow flat palette'],
    avoid: ['Award-site spectacle', 'Gradient text, glow, glass and blob decoration'],
  },
  {
    id: 'ref-4',
    title: 'Siteinspire — Food & Drink websites',
    url: 'https://www.siteinspire.com/websites?categories=17',
    source: 'Design gallery (public reference)',
    observations: [
      'Local businesses feel credible when address, hours and phone are visible without hunting.',
      'Asymmetry — a wide text column beside a narrower illustration — reads more human than a centred stack.',
      'A single illustrated object can replace a stock photo when it matches the brand’s hand-made tone.',
    ],
    borrow: ['Asymmetric desktop masthead', 'Visible practical details', 'Hand-drawn inline SVG illustration'],
    avoid: ['Stock-photo clichés', 'Pill badges and centred hero + two-button stacks'],
  },
] as const

export function formatReferenceNotes(
  task: string,
  references: readonly DesignReference[],
  generatedAt = new Date().toISOString(),
): string {
  const lines = [
    '# Design references',
    '',
    `Task: ${task}`,
    `Collected: ${generatedAt}`,
    '',
    'These references are for structural and tonal analysis only. No assets, copy or layouts are copied; the build is an original design.',
    '',
  ]
  for (const ref of references) {
    lines.push(
      `## ${ref.id} — ${ref.title}`,
      '',
      `- URL: ${ref.url}`,
      `- Source: ${ref.source}`,
      '- Observations:',
      ...ref.observations.map((item) => `  - ${item}`),
      '- Borrow:',
      ...ref.borrow.map((item) => `  - ${item}`),
      '- Do not copy:',
      ...ref.avoid.map((item) => `  - ${item}`),
      '',
    )
  }
  return lines.join('\n')
}

export interface WriteReferencesResult {
  filePath: string
  references: readonly DesignReference[]
}

export async function writeBakeryReferences(root = process.cwd()): Promise<WriteReferencesResult> {
  const target = path.join(root, '.idrix', 'refs', 'mama-tee-bakery-ref.md')
  await fs.mkdir(path.dirname(target), { recursive: true })
  const content = formatReferenceNotes(
    "Build a landing page for Mama Tee's Bakery in Freetown. Warm, local, orders by WhatsApp.",
    BAKERY_REFERENCES,
  )
  await fs.writeFile(target, content, 'utf8')
  return { filePath: target, references: BAKERY_REFERENCES }
}
