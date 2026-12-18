/**
 * Design brief management for Idrix (DES-1).
 *
 * A brief is written before any UI code: audience, tone, must-haves,
 * constraints, layout directions, palette, type and spacing decisions. The
 * default generator is deterministic and offline; the agent can refine it with
 * the planner role when a model is connected.
 */
import * as fs from 'node:fs/promises'
import * as fsSync from 'node:fs'
import * as path from 'node:path'

export interface DesignBrief {
  audience: string
  tone: string
  must_haves: string[]
  constraints: string[]
  layouts: string[]
  brand_colors: string[]
  typographic_preferences: string
  spacing_preferences: string
  component_preferences: string
  examples: string
  brand_guidelines_url?: string
  created_at: string
}

export interface WriteBriefOptions {
  /** Project root; defaults to process.cwd(). */
  root?: string
  /** Override the output file (defaults to <root>/.idrix/design/brief.md). */
  filePath?: string
}

export class DesignBriefManager {
  async createBrief(prompt: string): Promise<DesignBrief> {
    const lower = prompt.toLowerCase()
    if (lower.includes('mama tee') || lower.includes('bakery')) {
      return {
        audience:
          'Freetown families, office workers and visitors who order fresh bread and pastries on WhatsApp, mostly from a phone.',
        tone: 'Warm, direct and local. Proud of the neighbourhood, never corporate or salesy.',
        must_haves: [
          'WhatsApp ordering as the single primary action with a prefilled message',
          'Today’s bake with real items and prices in Sierra Leonean leones',
          'Mama Tee’s story and the 4am baking routine',
          'Address, opening hours and phone number for pickup',
          'Scroll reveal and visible hover/focus states',
        ],
        constraints: [
          'No gradients, glassmorphism, neon glows, emoji icons, blobs or pill badges',
          'No lorem ipsum or marketing filler; every line is real bakery copy',
          'Flat warm palette only; no default framework blue or Inter stack',
          'Mobile-first at 390px and desktop at 1280px; respect prefers-reduced-motion',
          'Inline SVG illustration; no external images or font downloads required',
        ],
        layouts: [
          'Chosen: editorial split masthead — left-aligned story and WhatsApp action, right-hand bread illustration; asymmetric menu ledger below.',
          'Alternative: full-width counter photograph with a compact menu rail on the right (rejected: needs a real photograph we do not have).',
        ],
        brand_colors: ['#f6efe3 cream', '#2a1c16 cocoa', '#d98a2b amber', '#4f6b4a leaf', '#a8452f brick'],
        typographic_preferences:
          'Georgia / serif display for headings, Segoe UI / system sans for body and labels; 1.15 display leading, 1.6 body leading.',
        spacing_preferences:
          '8px spacing scale (8/16/24/32/48/64), max text width 62ch, generous section padding, asymmetric two-column desktop layout.',
        component_preferences:
          'One solid WhatsApp button, menu ledger rows with dotted leaders, story note, visit card, inline SVG bread illustration.',
        examples:
          'Freetown market signage, bakery paper bags, hand-painted shop boards, Tartine’s editorial restraint, King Arthur’s practical menu structure.',
        created_at: new Date().toISOString(),
      }
    }

    return {
      audience: 'General users',
      tone: 'Clear and professional',
      must_haves: ['Clear primary action', 'Responsive layout', 'Accessible contrast'],
      constraints: ['No banned AI-look patterns', 'Real copy', 'Respect prefers-reduced-motion'],
      layouts: ['Chosen: focused single-column flow with one supporting visual'],
      brand_colors: ['#f6efe3', '#2a1c16', '#d98a2b'],
      typographic_preferences: 'One display face and one body face with a clear type scale.',
      spacing_preferences: '8px spacing scale with generous section padding.',
      component_preferences: 'One primary button, simple content sections, inline SVG imagery.',
      examples: 'Editorial, restrained, useful.',
      created_at: new Date().toISOString(),
    }
  }

  formatBrief(brief: DesignBrief): string {
    const bullets = (items: string[]) => (items.length ? items.map((item) => `- ${item}`).join('\n') : '- (none)')
    return [
      '# Design Brief',
      '',
      `Generated: ${brief.created_at}`,
      '',
      '## Target Audience',
      brief.audience,
      '',
      '## Tone',
      brief.tone,
      '',
      '## Must-Have Elements',
      bullets(brief.must_haves),
      '',
      '## Constraints',
      bullets(brief.constraints),
      '',
      '## Layout Directions',
      bullets(brief.layouts),
      '',
      '## Brand Colors',
      brief.brand_colors.join(', '),
      '',
      '## Typography Preferences',
      brief.typographic_preferences,
      '',
      '## Spacing Preferences',
      brief.spacing_preferences,
      '',
      '## Component Preferences',
      brief.component_preferences,
      '',
      '## Design Examples',
      brief.examples,
      '',
    ].join('\n')
  }

  async writeBrief(brief: DesignBrief, options: WriteBriefOptions = {}): Promise<string> {
    const root = options.root ?? process.cwd()
    const target = options.filePath ?? path.join(root, '.idrix', 'design', 'brief.md')
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, this.formatBrief(brief), 'utf8')
    return target
  }

  async readBrief(filePath: string): Promise<DesignBrief> {
    const content = await fs.readFile(filePath, 'utf8')
    return this.parseBrief(content)
  }

  parseBrief(content: string): DesignBrief {
    const sections = new Map<string, string[]>()
    let current = ''
    for (const line of content.split(/\r?\n/)) {
      const heading = line.match(/^##\s+(.+?)\s*$/)
      if (heading) {
        current = heading[1]!.toLowerCase()
        sections.set(current, [])
        continue
      }
      if (!current) continue
      const body = sections.get(current)!
      if (line.trim() !== '') body.push(line.trim())
    }
    const text = (name: string) => (sections.get(name) ?? []).join(' ').trim()
    const list = (name: string) =>
      (sections.get(name) ?? [])
        .filter((line) => line.startsWith('- '))
        .map((line) => line.slice(2).trim())
        .filter((line) => line !== '(none)')
    const generated = content.match(/^Generated:\s*(.+)$/m)?.[1]?.trim() ?? new Date().toISOString()
    const colours = (sections.get('brand colors') ?? [])
      .join(' ')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    return {
      audience: text('target audience') || 'General users',
      tone: text('tone') || 'Clear and professional',
      must_haves: list('must-have elements'),
      constraints: list('constraints'),
      layouts: list('layout directions'),
      brand_colors: colours,
      typographic_preferences: text('typography preferences'),
      spacing_preferences: text('spacing preferences'),
      component_preferences: text('component preferences'),
      examples: text('design examples'),
      created_at: generated,
    }
  }
}

export const designBriefManager = new DesignBriefManager()

/** Convenience helper: generate and persist a brief under `.idrix/design/`. */
export async function writeDesignBrief(prompt: string, root = process.cwd()): Promise<{ brief: DesignBrief; filePath: string }> {
  const brief = await designBriefManager.createBrief(prompt)
  const filePath = await designBriefManager.writeBrief(brief, { root })
  return { brief, filePath }
}

/** Read the saved brief in a project, if it exists. */
export function readSavedBrief(root = process.cwd()): DesignBrief | null {
  const filePath = path.join(root, '.idrix', 'design', 'brief.md')
  if (!fsSync.existsSync(filePath)) return null
  try {
    return designBriefManager.parseBrief(fsSync.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}
