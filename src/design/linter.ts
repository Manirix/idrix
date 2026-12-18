/**
 * Design linter — scans CSS/TSX/HTML for the 14 banned "AI look" patterns
 * (PRD §5.6.1). Returns hits with relative file paths and 1-based line numbers,
 * plus a `"n/14"` score counting the distinct rules that fired.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

export type DesignRuleId =
  | 'gradient'
  | 'gradient-decoration'
  | 'glassmorphism'
  | 'glow'
  | 'emoji-icon'
  | 'three-column-cards'
  | 'blob'
  | 'centered-hero-cta'
  | 'intro-pill'
  | 'filler-copy'
  | 'lorem-ipsum'
  | 'default-blue'
  | 'rounded-2xl'
  | 'no-interaction'

export interface DesignRule {
  number: number
  id: DesignRuleId
  label: string
}

export const DESIGN_RULES: readonly DesignRule[] = [
  { number: 1, id: 'gradient', label: 'Purple/blue/pink default gradients' },
  { number: 2, id: 'gradient-decoration', label: 'Decorative gradient without a design reason' },
  { number: 3, id: 'glassmorphism', label: 'Glassmorphism / backdrop blur cards' },
  { number: 4, id: 'glow', label: 'Neon glow shadows or glowing borders' },
  { number: 5, id: 'emoji-icon', label: 'Emoji used as icons or section markers' },
  { number: 6, id: 'three-column-cards', label: 'Identical three-column icon/title/text cards' },
  { number: 7, id: 'blob', label: 'Floating blurred blobs/orbs' },
  { number: 8, id: 'centered-hero-cta', label: 'Centered gradient hero with two stacked CTAs' },
  { number: 9, id: 'intro-pill', label: '"New" / "Introducing" pill above hero' },
  { number: 10, id: 'filler-copy', label: 'Marketing filler copy' },
  { number: 11, id: 'lorem-ipsum', label: 'Lorem ipsum or placeholder copy' },
  { number: 12, id: 'default-blue', label: 'Default Inter + framework-blue buttons' },
  { number: 13, id: 'rounded-2xl', label: 'Uniform rounded-2xl with the same soft shadow' },
  { number: 14, id: 'no-interaction', label: 'Text-only page with no imagery, motion or interaction' },
] as const

const RULE_BY_ID = new Map(DESIGN_RULES.map((rule) => [rule.id, rule]))

export interface LintHit {
  /** Stable rule id, e.g. "gradient". */
  rule: DesignRuleId
  /** Human label. */
  label: string
  /** File path as passed in (relative paths are preserved). */
  file: string
  /** 1-indexed line number, or null when not line-specific. */
  line: number | null
  /** Short excerpt that triggered the rule. */
  evidence?: string
}

export interface LintResult {
  hits: LintHit[]
  /** Distinct rule ids that fired, in rule-number order. */
  rules: DesignRuleId[]
  /** Format `"n/14"` where n is the number of distinct rules hit. */
  score: string
  /** Number of files scanned. */
  files: number
}

const GRADIENT_RE = /(?:linear|radial|conic)-gradient\s*\(|bg-gradient-to-|from-(?:purple|blue|pink|indigo|violet|fuchsia)-\d|to-(?:purple|blue|pink|indigo|violet|fuchsia)-\d/i
const DEFAULT_GRADIENT_COLOR_RE =
  /#(?:667eea|764ba2|a855f7|8b5cf6|6366f1|3b82f6|2563eb|ec4899|d946ef|f472b6|7c3aed|818cf8|60a5fa|93c5fd|c084fc|e879f9|f0abfc)\b|\b(?:purple|violet|indigo|blue|pink|fuchsia)\b/i
const BACKDROP_RE = /(?:-webkit-)?backdrop-filter\s*:|backdrop-blur|glassmorphism/i
const EMOJI_RE = /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}/u
const FILLER_RE =
  /\b(?:Elevate|Elevating|Unleash|Unleashing|Seamless|Seamlessly|Revolutionize|Revolutionary|Cutting-edge|All-in-one)\b/i
const LOREM_RE = /lorem\s+ipsum|dolor\s+sit\s+amet|your\s+(?:text|content|copy)\s+here|placeholder\s+text/i
const FRAMEWORK_BLUE_RE =
  /#(?:3b82f6|2563eb|1d4ed8|60a5fa)\b|\b(?:bg|text|border)-blue-(?:500|600)\b/i
const ROUNDED_2XL_RE = /border-radius\s*:\s*(?:1\.5rem|24px)|rounded-2xl\b/i
const MOTION_RE =
  /(?:transition|animation)\s*:|@keyframes|IntersectionObserver|scroll-behavior\s*:\s*smooth|:\s*hover\b|motion-safe/i
const IMAGERY_RE = /<(?:img|svg|picture|video|canvas)\b|background-image\s*:\s*url\(|role=["']img["']/i
const INTERACTIVE_RE = /<(?:button|a|input|select|textarea)\b/i

/** Replace comments with spaces while keeping line numbers intact. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/<!--[\s\S]*?-->/g, (match) => match.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (match, prefix: string) =>
      prefix + ' '.repeat(Math.max(0, match.length - prefix.length)),
    )
}

function lineOfIndex(text: string, index: number): number {
  let line = 1
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line += 1
  }
  return line
}

function firstLineMatching(lines: string[], re: RegExp): number | null {
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i]!)) return i + 1
  }
  return null
}

function excerpt(line: string): string {
  const trimmed = line.trim().replace(/\s+/g, ' ')
  return trimmed.length > 140 ? `${trimmed.slice(0, 137)}...` : trimmed
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  switch (max) {
    case rn:
      h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60
      break
    case gn:
      h = ((bn - rn) / d + 2) * 60
      break
    default:
      h = ((rn - gn) / d + 4) * 60
  }
  return [h, s, l]
}

interface ParsedColor {
  r: number
  g: number
  b: number
  a: number
}

function parseColorTokens(text: string): ParsedColor[] {
  const colors: ParsedColor[] = []
  const hexRe = /#([0-9a-f]{3,8})\b/gi
  let match: RegExpExecArray | null
  while ((match = hexRe.exec(text))) {
    let hex = match[1]!
    if (hex.length === 3) {
      hex = hex
        .split('')
        .map((ch) => ch + ch)
        .join('')
    }
    if (hex.length === 6 || hex.length === 8) {
      colors.push({
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
      })
    }
  }

  const rgbRe = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)/gi
  while ((match = rgbRe.exec(text))) {
    let alpha = 1
    if (match[4]) {
      alpha = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4])
    }
    colors.push({
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: alpha,
    })
  }

  const hslRe = /hsla?\(\s*([\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:\s*[/,]\s*([\d.]+%?))?\s*\)/gi
  while ((match = hslRe.exec(text))) {
    const h = Number(match[1])
    const s = Number(match[2]) / 100
    const l = Number(match[3]) / 100
    const c = (1 - Math.abs(2 * l - 1)) * s
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
    const m = l - c / 2
    let r = 0
    let g = 0
    let b = 0
    if (h < 60) [r, g, b] = [c, x, 0]
    else if (h < 120) [r, g, b] = [x, c, 0]
    else if (h < 180) [r, g, b] = [0, c, x]
    else if (h < 240) [r, g, b] = [0, x, c]
    else if (h < 300) [r, g, b] = [x, 0, c]
    else [r, g, b] = [c, 0, x]
    let alpha = 1
    if (match[4]) {
      alpha = match[4].endsWith('%') ? parseFloat(match[4]) / 100 : parseFloat(match[4])
    }
    colors.push({
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255),
      a: alpha,
    })
  }
  return colors
}

function hasDefaultGradientPalette(line: string): boolean {
  if (DEFAULT_GRADIENT_COLOR_RE.test(line)) return true
  for (const color of parseColorTokens(line)) {
    const [hue, saturation, lightness] = rgbToHsl(color.r, color.g, color.b)
    if (hue >= 215 && hue <= 340 && saturation >= 0.35 && lightness >= 0.3 && lightness <= 0.85) {
      return true
    }
  }
  return false
}

function hasNeonGlow(line: string): boolean {
  if (!/(?:box-shadow|text-shadow|drop-shadow)/i.test(line)) return false
  const hasBlur = /\b(?:[1-9]\d|\d{3,})px\b|\b0\s+0\b/.test(line)
  if (!hasBlur) return false
  for (const color of parseColorTokens(line)) {
    if (color.a < 0.25) continue
    const [, saturation, lightness] = rgbToHsl(color.r, color.g, color.b)
    if (saturation >= 0.55 && lightness >= 0.35 && lightness <= 0.85) return true
  }
  return false
}

interface HtmlElement {
  tag: string
  attrs: string
  inner: string
  index: number
}

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

/** Small stack-based HTML element extractor (enough for structural lint rules). */
function extractHtmlElements(html: string): HtmlElement[] {
  const elements: HtmlElement[] = []
  const stack: Array<{ tag: string; attrs: string; index: number; innerStart: number }> = []
  const tagRe = /<!--[\s\S]*?-->|<\/?([a-zA-Z][\w-]*)\b[^>]*>/g
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(html))) {
    const raw = match[0]
    if (raw.startsWith('<!--')) continue
    const tag = (match[1] ?? '').toLowerCase()
    if (!tag) continue
    const isClosing = raw.startsWith('</')
    const isSelfClosing = /\/\s*>$/.test(raw) || VOID_TAGS.has(tag)
    if (isClosing) {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]!.tag !== tag) continue
        const open = stack[i]!
        stack.length = i
        elements.push({
          tag,
          attrs: open.attrs,
          inner: html.slice(open.innerStart, match.index),
          index: open.index,
        })
        break
      }
    } else if (!isSelfClosing) {
      const attrs = raw.slice(raw.indexOf(tag) + tag.length, raw.length - 1)
      stack.push({ tag, attrs, index: match.index, innerStart: match.index + raw.length })
    }
  }
  return elements
}

function hasThreeColumnCards(html: string): { line: number; evidence: string } | null {
  const gridThree =
    /grid-template-columns\s*:\s*repeat\(\s*3\s*,|grid-cols-3\b/i.test(html) ||
    /class=["'][^"']*\b(?:feature-grid|services)\b/i.test(html)
  if (!gridThree) return null

  const counts = new Map<string, { count: number; line: number; evidence: string }>()
  for (const element of extractHtmlElements(html)) {
    const classMatch = element.attrs.match(/class=["']([^"']+)["']/i)
    if (!classMatch) continue
    const classes = classMatch[1]!
      .split(/\s+/)
      .filter((c) => c && !/^(?:glass|neon|rounded-card|cta|pill)$/.test(c))
    if (classes.length === 0) continue
    const hasHeading = /<h[1-6]\b/i.test(element.inner)
    const hasParagraph = /<p\b/i.test(element.inner)
    const hasIcon = /<(?:svg|img|i)\b|<span\b|class=["'][^"']*(?:icon|emoji)/i.test(element.inner)
    if (!hasHeading || !hasParagraph || !hasIcon) continue
    const key = [...classes].sort().join(' ')
    const entry = counts.get(key)
    if (entry) entry.count += 1
    else {
      counts.set(key, {
        count: 1,
        line: lineOfIndex(html, element.index),
        evidence: `<${element.tag} class="${classMatch[1]}">…</${element.tag}>`,
      })
    }
  }
  for (const entry of counts.values()) {
    if (entry.count >= 3) return { line: entry.line, evidence: entry.evidence }
  }
  return null
}

function hasCenteredGradientHero(html: string): boolean {
  if (!GRADIENT_RE.test(html)) return false
  if (!/\bhero\b/i.test(html)) return false
  const heroRule = /\.hero\b[^{]*\{([^}]*)\}/i.exec(html)
  const centered =
    (heroRule ? /text-align\s*:\s*center/i.test(heroRule[1]!) : false) ||
    /\.hero\b[^{]*\{[^}]*align-items\s*:\s*center/is.test(html)
  if (!centered) return false
  const heroHasGradient = heroRule ? GRADIENT_RE.test(heroRule[1]!) : false
  const globalGradient = GRADIENT_RE.test(html)
  const ctaMatches = html.match(/<button\b|class=["'][^"']*\b(?:cta|btn|button)\b/gi) ?? []
  return (heroHasGradient || globalGradient) && ctaMatches.length >= 2
}

function lintText(text: string, file: string): LintResult {
  const clean = stripComments(text)
  const lines = clean.split(/\r?\n/)
  const rawLines = text.split(/\r?\n/)
  const hits: LintHit[] = []

  const add = (rule: DesignRuleId, line: number | null, evidence?: string) => {
    const def = RULE_BY_ID.get(rule)!
    hits.push({ rule, label: def.label, file, line, evidence })
  }

  // Rules 1 and 2: gradients.
  let gradientLine: number | null = null
  let defaultGradientLine: number | null = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!GRADIENT_RE.test(line)) continue
    if (gradientLine === null) gradientLine = i + 1
    if (defaultGradientLine === null && hasDefaultGradientPalette(line)) defaultGradientLine = i + 1
    const previous = i > 0 ? lines[i - 1]! : ''
    const reason =
      /design\s+reason|gradient\s+reason|justified\s+gradient/i.test(line) ||
      /design\s+reason|gradient\s+reason|justified\s+gradient/i.test(previous)
    if (!reason) {
      add('gradient-decoration', i + 1, excerpt(rawLines[i] ?? line))
    }
  }
  if (defaultGradientLine !== null) {
    add('gradient', defaultGradientLine, excerpt(rawLines[defaultGradientLine - 1] ?? ''))
  }

  // Rule 3: glassmorphism.
  for (let i = 0; i < lines.length; i++) {
    if (BACKDROP_RE.test(lines[i]!)) {
      add('glassmorphism', i + 1, excerpt(rawLines[i] ?? lines[i]!))
    }
  }

  // Rule 4: neon glows.
  for (let i = 0; i < lines.length; i++) {
    if (hasNeonGlow(lines[i]!)) {
      add('glow', i + 1, excerpt(rawLines[i] ?? lines[i]!))
    }
  }

  // Rule 5: emoji as icons / markers.
  for (let i = 0; i < lines.length; i++) {
    if (EMOJI_RE.test(lines[i]!)) {
      add('emoji-icon', i + 1, excerpt(rawLines[i] ?? lines[i]!))
    }
  }

  // Rule 6: identical three-column icon/title/text cards.
  const cards = hasThreeColumnCards(clean)
  if (cards) add('three-column-cards', cards.line, cards.evidence)

  // Rule 7: floating blurred blobs.
  const hasBlobClass = /\b(?:class=["'][^"']*\b(?:blob|orb)\b|\.(?:blob|orb)\b)/i.test(clean)
  const hasBlurCircle =
    /(?:filter\s*:\s*blur\(|blur-(?:2xl|3xl)\b)/i.test(clean) &&
    /border-radius\s*:\s*(?:50%|9999px)|rounded-full\b/i.test(clean) &&
    /position\s*:\s*absolute|\babsolute\b/i.test(clean)
  if (hasBlobClass || hasBlurCircle) {
    const line =
      firstLineMatching(lines, /blob|orb|filter\s*:\s*blur\(|border-radius\s*:\s*50%/i) ?? 1
    add('blob', line, excerpt(rawLines[line - 1] ?? ''))
  }

  // Rule 8: centered gradient hero with two stacked CTAs.
  if (hasCenteredGradientHero(clean)) {
    const line = firstLineMatching(lines, /\.hero\b|class=["'][^"']*\bhero\b/i) ?? 1
    add('centered-hero-cta', line, 'Centered hero combines a gradient with two CTA buttons')
  }

  // Rule 9: "New"/"Introducing" pill above hero.
  const pillRe =
    /<[a-z][^>]*class=["'][^"']*(?:pill|badge)[^"']*["'][^>]*>\s*(?:New|Introducing)\b/i
  const pillMatch = pillRe.exec(clean)
  if (pillMatch) {
    add('intro-pill', lineOfIndex(clean, pillMatch.index), excerpt(pillMatch[0]))
  }

  // Rules 10 and 11: filler copy and lorem ipsum.
  for (let i = 0; i < lines.length; i++) {
    if (FILLER_RE.test(lines[i]!)) {
      add('filler-copy', i + 1, excerpt(rawLines[i] ?? lines[i]!))
      break
    }
  }
  for (let i = 0; i < lines.length; i++) {
    if (LOREM_RE.test(lines[i]!)) {
      add('lorem-ipsum', i + 1, excerpt(rawLines[i] ?? lines[i]!))
      break
    }
  }

  // Rule 12: default Inter + framework blue with no type decision.
  const blueLine = firstLineMatching(lines, FRAMEWORK_BLUE_RE)
  if (blueLine !== null) {
    const hasFontDeclaration = /font-family\s*:\s*[^;]+/i.test(clean)
    const interOnly =
      /font-family\s*:\s*['"]?Inter\b/i.test(clean) ||
      /font-inter\b|font-\[Inter\]/i.test(clean)
    const customFont =
      hasFontDeclaration && !/font-family\s*:\s*['"]?Inter\s*['"]?\s*(?:,|;|$)/i.test(clean)
    if (interOnly || !customFont) {
      add('default-blue', blueLine, excerpt(rawLines[blueLine - 1] ?? ''))
    }
  }

  // Rule 13: uniform rounded-2xl with the same soft shadow.
  const roundedLine = firstLineMatching(lines, ROUNDED_2XL_RE)
  if (
    roundedLine !== null &&
    (/box-shadow\s*:/i.test(clean) || /shadow-(?:lg|xl|md)\b|class=["'][^"']*rounded-card/i.test(clean))
  ) {
    add('rounded-2xl', roundedLine, excerpt(rawLines[roundedLine - 1] ?? ''))
  }

  // Rule 14: text-only with no imagery, motion or interaction.
  if (!IMAGERY_RE.test(clean) && !MOTION_RE.test(clean)) {
    add(
      'no-interaction',
      null,
      `imagery=${IMAGERY_RE.test(clean)} motion=${MOTION_RE.test(clean)} interactive=${INTERACTIVE_RE.test(clean)}`,
    )
  }

  const unique = new Set(hits.map((hit) => hit.rule))
  const rules = DESIGN_RULES.filter((rule) => unique.has(rule.id)).map((rule) => rule.id)
  return { hits, rules, score: `${rules.length}/14`, files: 1 }
}

/** Lint a single file. Missing files return a clean 0/14 result. */
export function lintFile(filePath: string): LintResult {
  let text: string
  try {
    text = fs.readFileSync(filePath, 'utf8')
  } catch {
    return { hits: [], rules: [], score: '0/14', files: 0 }
  }
  return lintText(text, filePath)
}

/** Lint an in-memory HTML/CSS snippet (useful while writing components). */
export function lintQuickScan(htmlCssText: string, filename = 'inline.html'): LintHit[] {
  return lintText(htmlCssText, filename).hits
}

function mergeResults(results: LintResult[]): LintResult {
  const hits = results.flatMap((result) => result.hits)
  const unique = new Set(hits.map((hit) => hit.rule))
  const rules = DESIGN_RULES.filter((rule) => unique.has(rule.id)).map((rule) => rule.id)
  return {
    hits,
    rules,
    score: `${rules.length}/14`,
    files: results.reduce((sum, result) => sum + result.files, 0),
  }
}

export interface LintFilesOptions {
  /** Root used to display relative file names. */
  root?: string
}

/** Lint a list of files and combine into one report. */
export function lintFiles(filePaths: string[], options: LintFilesOptions = {}): LintResult {
  const results = filePaths.map((filePath) => {
    const result = lintFile(filePath)
    if (!options.root) return result
    const relative = path.relative(options.root, filePath).replace(/\\/g, '/')
    return { ...result, hits: result.hits.map((hit) => ({ ...hit, file: relative })) }
  })
  return mergeResults(results)
}

const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'dist-src', '.git', '.idrix', 'coverage'])
const LINT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.jsx',
  '.tsx',
  '.js',
  '.ts',
  '.vue',
  '.svelte',
])

/** Recursively lint design source files under a directory. */
export function lintProject(root: string, options: LintFilesOptions = {}): LintResult {
  const files: string[] = []
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIPPED_DIRS.has(entry.name)) continue
        walk(path.join(dir, entry.name))
      } else if (entry.isFile() && LINT_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(path.join(dir, entry.name))
      }
    }
  }
  walk(root)
  return lintFiles(files, { root: options.root ?? root })
}

/** Human-readable report used in CLI output and acceptance artifacts. */
export function formatLintReport(result: LintResult): string {
  const lines = [`Design linter: ${result.score} across ${result.files} file(s)`]
  if (result.hits.length === 0) {
    lines.push('No banned patterns found.')
    return lines.join('\n')
  }
  for (const number of DESIGN_RULES) {
    const ruleHits = result.hits.filter((hit) => hit.rule === number.id)
    if (ruleHits.length === 0) continue
    const first = ruleHits[0]!
    const count = ruleHits.length > 1 ? ` (${ruleHits.length} hits)` : ''
    const location = first.line ? `${first.file}:${first.line}` : first.file
    lines.push(`${number.number}. ${number.label}${count} — ${location}`)
  }
  return lines.join('\n')
}
