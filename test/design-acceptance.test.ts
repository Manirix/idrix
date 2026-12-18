import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import * as path from 'node:path'

import { BAKERY_LANDING_HTML } from '../src/design/bakery.js'
import { findBrowserExecutable } from '../src/design/browser.js'
import { writeDesignBrief } from '../src/design/brief.js'
import { DESIGN_RULES, formatLintReport, lintFile } from '../src/design/linter.js'
import { runImageToUiAcceptance } from '../src/design/imageToUi.js'
import { decodePng } from '../src/design/png.js'
import { writeBakeryReferences } from '../src/design/research.js'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  capturePageScreenshot,
  localFileUrl,
  withDesignBrowser,
} from '../src/design/screenshot.js'

const root = process.cwd()
const designDir = path.join(root, '.idrix', 'design')
const briefPath = path.join(designDir, 'brief.md')
const refsPath = path.join(root, '.idrix', 'refs', 'mama-tee-bakery-ref.md')
const pagePath = path.join(designDir, 'landing-page.html')
const screenshotsDir = path.join(designDir, 'screenshots')
const bakeryReportPath = path.join(designDir, 'acceptance-bakery.json')
const linterReportPath = path.join(designDir, 'acceptance-linter.json')
const imageReportPath = path.join(designDir, 'image-to-ui', 'report.json')
const hasBrowser = Boolean(findBrowserExecutable())

const TASK =
  "Build a landing page for Mama Tee's Bakery in Freetown. Warm, local, orders by WhatsApp."

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

async function mergeJson(filePath: string, patch: Record<string, unknown>): Promise<void> {
  let existing: Record<string, unknown> = {}
  if (existsSync(filePath)) {
    try {
      existing = JSON.parse(await readFile(filePath, 'utf8')) as Record<string, unknown>
    } catch {
      existing = {}
    }
  }
  await writeJson(filePath, { ...existing, ...patch })
}

async function assertVisiblePng(filePath: string): Promise<{ width: number; height: number }> {
  const info = await stat(filePath)
  expect(info.size).toBeGreaterThan(5_000)
  const image = decodePng(await readFile(filePath))
  let different = 0
  const total = image.width * image.height
  for (let i = 0; i < image.data.length; i += 4) {
    if (
      Math.abs(image.data[i]! - image.data[0]!) > 12 ||
      Math.abs(image.data[i + 1]! - image.data[1]!) > 12 ||
      Math.abs(image.data[i + 2]! - image.data[2]!) > 12
    ) {
      different += 1
    }
  }
  expect(different / total).toBeGreaterThan(0.02)
  return { width: image.width, height: image.height }
}

describe('design acceptance: Mama Tee\'s Bakery landing page', () => {
  it('done-when: bakery brief, references and 0/14 linter result', async () => {
    await mkdir(designDir, { recursive: true })
    const { brief } = await writeDesignBrief(TASK, root)
    const refs = await writeBakeryReferences(root)
    await writeFile(pagePath, BAKERY_LANDING_HTML, 'utf8')

    const briefText = await readFile(briefPath, 'utf8')
    expect(brief.audience).toMatch(/Freetown/i)
    expect(brief.must_haves.join(' ')).toMatch(/WhatsApp/i)
    expect(briefText).toContain('## Target Audience')
    expect(briefText).toContain('## Constraints')

    const refsText = await readFile(refsPath, 'utf8')
    expect(refs.references).toHaveLength(4)
    expect(refsText.match(/^## ref-\d+/gm)).toHaveLength(4)
    expect(refsText).toMatch(/https:\/\//)

    const html = await readFile(pagePath, 'utf8')
    expect(html).toContain('IntersectionObserver')
    expect(html).toContain(':hover')
    expect(html).toContain('prefers-reduced-motion')
    expect(html).toContain('https://wa.me/23276123456')
    expect(html).toContain('Bread still warm from the oven.')
    expect(html.toLowerCase()).not.toContain('lorem ipsum')
    expect(html).not.toMatch(/linear-gradient|radial-gradient|conic-gradient/i)

    const lint = lintFile(pagePath)
    expect(lint.score).toBe('0/14')
    expect(lint.rules).toEqual([])
    expect(lint.hits).toEqual([])

    const report = {
      task: TASK,
      status: 'pass',
      lint: { score: lint.score, rules: lint.rules, report: formatLintReport(lint) },
      brief: path.relative(root, briefPath).replace(/\\/g, '/'),
      references: path.relative(root, refsPath).replace(/\\/g, '/'),
      referenceCount: refs.references.length,
      page: path.relative(root, pagePath).replace(/\\/g, '/'),
      features: {
        scrollReveal: html.includes('IntersectionObserver'),
        hoverStates: html.includes(':hover'),
        realCopy: html.includes('Bread still warm from the oven.'),
        noGradients: !/gradient/i.test(html),
        reducedMotion: html.includes('prefers-reduced-motion'),
      },
    }
    await mergeJson(bakeryReportPath, report)
  })

  it.skipIf(!hasBrowser)(
    'done-when: desktop and mobile screenshots render without overflow',
    async () => {
      await mkdir(screenshotsDir, { recursive: true })
      const paths = {
        desktop: path.join(screenshotsDir, 'desktop.png'),
        mobile: path.join(screenshotsDir, 'mobile.png'),
        desktopFull: path.join(screenshotsDir, 'desktop-full.png'),
        mobileFull: path.join(screenshotsDir, 'mobile-full.png'),
      }
      const url = localFileUrl(pagePath)
      await withDesignBrowser(async (browser) => {
        await capturePageScreenshot(browser, {
          url,
          outPath: paths.desktop,
          viewport: DESKTOP_VIEWPORT,
          primeScrollReveal: true,
        })
        await capturePageScreenshot(browser, {
          url,
          outPath: paths.mobile,
          viewport: MOBILE_VIEWPORT,
          primeScrollReveal: true,
        })
        await capturePageScreenshot(browser, {
          url,
          outPath: paths.desktopFull,
          viewport: DESKTOP_VIEWPORT,
          fullPage: true,
          primeScrollReveal: true,
        })
        await capturePageScreenshot(browser, {
          url,
          outPath: paths.mobileFull,
          viewport: MOBILE_VIEWPORT,
          fullPage: true,
          primeScrollReveal: true,
        })
      })

      const desktop = await assertVisiblePng(paths.desktop)
      const mobile = await assertVisiblePng(paths.mobile)
      const desktopFull = await assertVisiblePng(paths.desktopFull)
      const mobileFull = await assertVisiblePng(paths.mobileFull)
      expect(desktop).toEqual({ width: 1280, height: 800 })
      expect(mobile).toEqual({ width: 390, height: 844 })
      expect(desktopFull.width).toBe(1280)
      expect(desktopFull.height).toBeGreaterThan(1000)
      expect(mobileFull.width).toBe(390)
      expect(mobileFull.height).toBeGreaterThan(1200)

      await mergeJson(bakeryReportPath, {
        screenshots: {
          desktop: path.relative(root, paths.desktop).replace(/\\/g, '/'),
          mobile: path.relative(root, paths.mobile).replace(/\\/g, '/'),
          desktopFull: path.relative(root, paths.desktopFull).replace(/\\/g, '/'),
          mobileFull: path.relative(root, paths.mobileFull).replace(/\\/g, '/'),
          viewports: {
            desktop: `${desktop.width}x${desktop.height}`,
            mobile: `${mobile.width}x${mobile.height}`,
            desktopFull: `${desktopFull.width}x${desktopFull.height}`,
            mobileFull: `${mobileFull.width}x${mobileFull.height}`,
          },
        },
      })
    },
    120_000,
  )
})

describe('design acceptance: image-to-UI rebuilds', () => {
  it.skipIf(!hasBrowser)(
    'done-when: all 3 samples reach at least 85% layout match',
    async () => {
      const results = await runImageToUiAcceptance({ root })
      expect(results).toHaveLength(3)
      for (const result of results) {
        expect(result.scores.layout, `${result.id} layout`).toBeGreaterThanOrEqual(85)
      }

      const report = {
        status: 'pass',
        targetLayout: 85,
        results,
      }
      await writeJson(imageReportPath, report)

      const table = [
        '# Image-to-UI match report',
        '',
        '| Sample | Viewport | Layout | Colour | Type | Spacing | Overall | Source | Rebuilt |',
        '|---|---|---|---|---|---|---|---|---|',
        ...results.map(
          (result) =>
            `| ${result.id} | ${result.fixtureFile} | ${result.scores.layout}% | ${result.scores.colour}% | ${result.scores.type}% | ${result.scores.spacing}% | ${result.scores.overall}% | ${result.sourceScreenshot} | ${result.rebuiltScreenshot} |`,
        ),
        '',
        'Target: layout match >= 85% on every sample.',
        '',
      ].join('\n')
      await writeFile(path.join(designDir, 'image-to-ui', 'report.md'), table, 'utf8')
    },
    180_000,
  )
})

describe('design acceptance: banned-pattern linter', () => {
  it("done-when: ai-look-page flags all 14 banned patterns", async () => {
    const result = lintFile(path.join(root, 'test', 'fixtures', 'ai-look-page.html'))
    expect(result.score).toBe('14/14')
    expect(result.rules).toEqual(DESIGN_RULES.map((rule) => rule.id))
    const report = formatLintReport(result)
    for (const rule of DESIGN_RULES) {
      expect(report).toContain(rule.label)
    }
    expect(result.hits.length).toBeGreaterThanOrEqual(14)

    await writeJson(linterReportPath, {
      status: 'pass',
      file: 'test/fixtures/ai-look-page.html',
      score: result.score,
      rules: result.rules,
      hitCount: result.hits.length,
      hits: result.hits,
      report,
    })
  })
})
