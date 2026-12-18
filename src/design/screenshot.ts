/**
 * Page screenshots for the design render-critique loop (DES-5, TOOL-4).
 * Uses an installed Chrome/Edge/Chromium through playwright-core so no browser
 * download is needed.
 */
import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright-core'

import { findBrowserExecutable } from './browser.js'

export interface DesignViewport {
  name: string
  width: number
  height: number
}

export const DESKTOP_VIEWPORT: DesignViewport = { name: 'desktop', width: 1280, height: 800 }
export const MOBILE_VIEWPORT: DesignViewport = { name: 'mobile', width: 390, height: 844 }

export interface ScreenshotOptions {
  /** Page URL or local file path. */
  url: string
  /** Directory to write PNGs into. */
  outDir: string
  /** File stem, e.g. "desktop" or "home". */
  baseName?: string
  viewports?: DesignViewport[]
  /** Capture the full scrollable page instead of the viewport. */
  fullPage?: boolean
  /** Scroll through the page first so IntersectionObserver reveals fire. */
  primeScrollReveal?: boolean
  /** Optional selector to wait for before capturing. */
  waitForSelector?: string
  timeoutMs?: number
}

export interface ScreenshotResult {
  path: string
  viewport: DesignViewport
  fullPage: boolean
}

export function localFileUrl(filePath: string): string {
  return pathToFileURL(filePath).href
}

export async function launchDesignBrowser(): Promise<Browser> {
  const executablePath = findBrowserExecutable()
  if (!executablePath) {
    throw new Error(
      'No Chrome, Edge or Chromium executable found. Set IDRIX_BROWSER_PATH to a Chrome-compatible browser.',
    )
  }
  return chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
  })
}

export async function withDesignBrowser<T>(fn: (browser: Browser) => Promise<T>): Promise<T> {
  const browser = await launchDesignBrowser()
  try {
    return await fn(browser)
  } finally {
    await browser.close()
  }
}

async function primeReveals(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const root = document.documentElement
    const previous = root.style.scrollBehavior
    root.style.scrollBehavior = 'auto'
    const step = Math.max(180, Math.floor(window.innerHeight * 0.7))
    const max = Math.max(root.scrollHeight, document.body.scrollHeight)
    for (let y = 0; y <= max; y += step) {
      window.scrollTo(0, y)
      await new Promise((resolve) => setTimeout(resolve, 35))
    }
    window.scrollTo(0, 0)
    await new Promise((resolve) => setTimeout(resolve, 160))
    root.style.scrollBehavior = previous
  })
}

export async function capturePageScreenshot(
  browser: Browser,
  options: {
    url: string
    outPath: string
    viewport: DesignViewport
    fullPage?: boolean
    primeScrollReveal?: boolean
    waitForSelector?: string
    timeoutMs?: number
  },
): Promise<string> {
  const timeout = options.timeoutMs ?? 30_000
  let context: BrowserContext | undefined
  try {
    context = await browser.newContext({
      viewport: { width: options.viewport.width, height: options.viewport.height },
      deviceScaleFactor: 1,
      reducedMotion: 'no-preference',
    })
    const page = await context.newPage()
    await page.goto(options.url, { waitUntil: 'load', timeout })
    await page.evaluate(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready
    })
    if (options.waitForSelector) {
      await page.waitForSelector(options.waitForSelector, { timeout })
    }
    if (options.primeScrollReveal) await primeReveals(page)
    await page.waitForTimeout(options.primeScrollReveal ? 700 : 200)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    if (overflow > 2) {
      throw new Error(
        `Horizontal overflow of ${overflow}px at ${options.viewport.width}x${options.viewport.height}`,
      )
    }
    await page.screenshot({ path: options.outPath, fullPage: options.fullPage ?? false })
    return options.outPath
  } finally {
    await context?.close()
  }
}

/** Capture one or more viewports from the same URL. */
export async function captureScreenshots(
  options: ScreenshotOptions,
): Promise<ScreenshotResult[]> {
  const viewports = options.viewports ?? [DESKTOP_VIEWPORT, MOBILE_VIEWPORT]
  const fullPage = options.fullPage ?? false
  const baseName = options.baseName ?? 'screen'
  await mkdir(options.outDir, { recursive: true })
  return withDesignBrowser(async (browser) => {
    const results: ScreenshotResult[] = []
    for (const viewport of viewports) {
      const suffix = `${baseName}-${viewport.name}${fullPage ? '-full' : ''}.png`
      const outPath = `${options.outDir.replace(/[\\/]$/, '')}/${suffix}`
      await capturePageScreenshot(browser, {
        url: options.url,
        outPath,
        viewport,
        fullPage,
        primeScrollReveal: options.primeScrollReveal,
        waitForSelector: options.waitForSelector,
        timeoutMs: options.timeoutMs,
      })
      results.push({ path: outPath, viewport, fullPage })
    }
    return results
  })
}
