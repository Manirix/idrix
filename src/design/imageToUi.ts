/**
 * Image-to-UI rebuilds for the three sample screenshots in test/fixtures/images
 * (DES-8). Each screen is rebuilt as self-contained web HTML with tokens kept
 * at the top of the file (colours, type, spacing, radii).
 */
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import * as path from 'node:path'

import { capturePageScreenshot, launchDesignBrowser, localFileUrl } from './screenshot.js'
import { comparePngFiles, type MatchScores } from './visualCompare.js'

export interface ImageToUiFixture {
  id: string
  fixtureFile: string
  title: string
  viewport: { name: string; width: number; height: number }
  html: string
}

const LANDING_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mama Tee's — Fresh Bread, Made Daily</title>
<style>
  :root {
    --bg: #1a1a2e;
    --card: #252540;
    --card-border: #3a3a5a;
    --ink: #eaeaea;
    --muted: #888888;
    --accent: #e8b04a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; background: var(--bg); overflow: hidden; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); }
  .stage { position: relative; width: 1280px; height: 800px; background: var(--bg); overflow: hidden; }
  .brand { position: absolute; left: 60px; top: 27px; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 600; }
  .nav { position: absolute; right: 180px; top: 30px; font-size: 16px; line-height: 1.2; }
  .hero-title {
    position: absolute; left: 640px; top: 150px; width: 1000px; margin: 0;
    transform: translateX(-50%); text-align: center;
    font-size: 56px; line-height: 1.1; font-weight: 700; white-space: nowrap;
  }
  .hero-sub {
    position: absolute; left: 640px; top: 243px; width: 900px; margin: 0;
    transform: translateX(-50%); text-align: center;
    font-size: 20px; line-height: 1.2; color: var(--muted); white-space: nowrap;
  }
  .cta {
    position: absolute; top: 290px; height: 56px; border-radius: 8px;
    display: flex; align-items: center; justify-content: center;
    font-family: inherit; font-size: 16px; font-weight: 600; cursor: pointer;
  }
  .cta-primary { left: 540px; width: 200px; background: var(--accent); color: #1a1a2e; border: none; }
  .cta-secondary { left: 760px; width: 160px; background: transparent; color: var(--accent); border: 2px solid var(--accent); }
  .section-title {
    position: absolute; left: 640px; top: 376px; width: 600px; margin: 0;
    transform: translateX(-50%); text-align: center;
    font-size: 32px; line-height: 1.15; font-weight: 600;
  }
  .cards { position: absolute; left: 140px; top: 440px; display: flex; gap: 50px; }
  .card {
    position: relative; width: 300px; height: 200px;
    background: var(--card); border: 1px solid var(--card-border); border-radius: 12px;
  }
  .icon {
    position: absolute; left: 110px; top: 10px; width: 80px; height: 80px;
    border: 3px solid var(--accent); border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
  }
  .icon svg { width: 30px; height: 30px; display: block; }
  .card h3 {
    position: absolute; left: 0; right: 0; top: 123px; margin: 0;
    text-align: center; font-size: 18px; line-height: 1.2; font-weight: 600;
  }
  .card p {
    position: absolute; left: 0; right: 0; top: 169px; margin: 0;
    text-align: center; font-size: 14px; line-height: 1.2; color: var(--muted);
  }
  .rule { position: absolute; left: 60px; top: 720px; width: 1160px; height: 1px; background: var(--card-border); }
  .footer {
    position: absolute; left: 640px; top: 745px; width: 1100px; margin: 0;
    transform: translateX(-50%); text-align: center;
    font-size: 14px; line-height: 1.2; color: var(--muted); white-space: nowrap;
  }
</style>
</head>
<body>
<div class="stage" role="img" aria-label="Mama Tee's landing page rebuild">
  <p class="brand">Mama Tee's</p>
  <nav class="nav" aria-label="Menu">Menu • About • Contact</nav>
  <h1 class="hero-title">Fresh Bread, Made Daily</h1>
  <p class="hero-sub">Hand-kneaded in Freetown since 1998. Order via WhatsApp for pickup.</p>
  <button class="cta cta-primary" type="button">Order on WhatsApp</button>
  <button class="cta cta-secondary" type="button">View Menu</button>
  <h2 class="section-title">Why Choose Us</h2>
  <div class="cards">
    <article class="card">
      <div class="icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="#e8b04a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 19c0-6.5 4.5-11 11-11s11 4.5 11 11c0 4.5-4.5 6.5-11 6.5S5 23.5 5 19Z"/>
          <path d="M10 17c2.5 2 4.5 2.8 6 2.8s3.5-.8 6-2.8"/>
          <path d="M12 12.5 14 15M18 11l2 3"/>
        </svg>
      </div>
      <h3>Fresh Daily</h3>
      <p>Baked at 4am every morning</p>
    </article>
    <article class="card">
      <div class="icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="#e8b04a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M7 12h16v10a5 5 0 0 1-5 5h-6a5 5 0 0 1-5-5V12Z"/>
          <path d="M23 15h2.5a3 3 0 0 1 0 6H23"/>
          <path d="M11 8c-1.5-1.5 1.5-2.5 0-5M16 8c-1.5-1.5 1.5-2.5 0-5M21 8c-1.5-1.5 1.5-2.5 0-5"/>
        </svg>
      </div>
      <h3>Local Coffee</h3>
      <p>Sourced from Sierra Leone growers</p>
    </article>
    <article class="card">
      <div class="icon" aria-hidden="true">
        <svg viewBox="0 0 32 32" fill="none" stroke="#e8b04a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 9h20v15H6z"/>
          <path d="M6 10l10 7 10-7"/>
          <path d="M20 20h3M21.5 18.5v3"/>
        </svg>
      </div>
      <h3>Easy Ordering</h3>
      <p>WhatsApp us anytime</p>
    </article>
  </div>
  <div class="rule"></div>
  <p class="footer">Mama Tee's Bakery • 12 Wilkinson Rd, Freetown • +232 76 123 456</p>
</div>
</body>
</html>
`

const MENU_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mama Tee's — Our Menu</title>
<style>
  :root {
    --bg: #f5f5f0;
    --card: #ffffff;
    --border: #e0dcc7;
    --ink: #121211;
    --body: #1a1a1e;
    --muted: #77746a;
    --subtitle: #d9d5c9;
    --accent: #e8b04a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; background: var(--bg); overflow: hidden; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--body); }
  .stage { position: relative; width: 1280px; height: 800px; background: var(--bg); overflow: hidden; }
  .title { position: absolute; left: 60px; top: 45px; margin: 0; font-family: Georgia, "Times New Roman", serif; font-size: 40px; line-height: 1.1; font-weight: 700; color: var(--ink); }
  .subtitle { position: absolute; left: 60px; top: 101px; margin: 0; font-size: 18px; line-height: 1.2; color: var(--subtitle); }
  .category { position: absolute; left: 60px; margin: 0; font-size: 24px; line-height: 1.2; font-weight: 600; color: var(--ink); }
  .category.breads { top: 180px; }
  .category.pastries { top: 440px; }
  .category.cakes { top: 680px; }
  .card { position: absolute; background: var(--card); border: 1px solid var(--border); }
  .card h3 { position: absolute; left: 20px; top: 9px; margin: 0; font-size: 18px; line-height: 1.2; font-weight: 600; color: var(--body); white-space: nowrap; }
  .card p { position: absolute; left: 20px; top: 34px; margin: 0; font-size: 14px; line-height: 1.2; color: var(--muted); white-space: nowrap; }
  .card .price { position: absolute; top: 106px; margin: 0; font-size: 18px; line-height: 1.2; font-weight: 600; color: var(--accent); white-space: nowrap; }
  .card.pastry h3 { top: 9px; }
  .card.pastry p { top: 28px; font-size: 14px; }
  .card.pastry .price { top: 86px; }
  .card.cake h3 { top: 5px; font-size: 16px; }
  .card.cake p { top: 21px; font-size: 12px; }
  .footer { position: absolute; left: 60px; top: 776px; margin: 0; font-size: 14px; line-height: 1.2; color: var(--muted); }
</style>
</head>
<body>
<div class="stage" role="img" aria-label="Mama Tee's menu page rebuild">
  <h1 class="title">Our Menu</h1>
  <p class="subtitle">Everything we bake, made fresh each day in Freetown</p>

  <h2 class="category breads">Breads</h2>
  <article class="card" style="left:60px;top:230px;width:380px;height:180px">
    <h3>Sourdough Loaf</h3>
    <p>48-hour fermentation, local whole wheat</p>
    <div class="price" style="left:220px">$4.50</div>
  </article>
  <article class="card" style="left:460px;top:230px;width:380px;height:180px">
    <h3>Chinchinga Bread</h3>
    <p>Grilled sugar cane loaf, street food favorite</p>
    <div class="price" style="left:220px">$5.00</div>
  </article>
  <article class="card" style="left:860px;top:230px;width:360px;height:180px">
    <h3>Garlic Naan</h3>
    <p>Fresh herbs, baked in wood oven</p>
    <div class="price" style="left:300px">$3.75</div>
  </article>

  <h2 class="category pastries">Pastries</h2>
  <article class="card pastry" style="left:60px;top:490px;width:380px;height:160px">
    <h3>Butter Croissant</h3>
    <p>Layers of butter, golden flaky crust</p>
    <div class="price" style="left:220px">$2.50</div>
  </article>
  <article class="card pastry" style="left:460px;top:490px;width:380px;height:160px">
    <h3>Pain au Chocolat</h3>
    <p>Dark chocolate, buttery laminated dough</p>
    <div class="price" style="left:220px">$3.25</div>
  </article>
  <article class="card pastry" style="left:860px;top:490px;width:360px;height:160px">
    <h3>Apple Danish</h3>
    <p>Local apples, cinnamon, cardamom</p>
    <div class="price" style="left:300px">$4.00</div>
  </article>

  <h2 class="category cakes">Cakes</h2>
  <article class="card cake" style="left:60px;top:730px;width:380px;height:50px">
    <h3>Custom Orders Available</h3>
    <p>Birthday, wedding, celebration cakes — call ahead</p>
  </article>
  <p class="footer">Order via WhatsApp: +232 76 123 456</p>
</div>
</body>
</html>
`

const MOBILE_ORDER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mama Tee's — Order on WhatsApp</title>
<style>
  :root {
    --bg: #121211;
    --card: #1e1e24;
    --border: #2d2d35;
    --ink: #d9d5c9;
    --muted: #77746a;
    --accent: #e8b04a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; background: var(--bg); overflow: hidden; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--ink); }
  .stage { position: relative; width: 390px; height: 844px; background: var(--bg); overflow: hidden; }
  .brand { position: absolute; left: 20px; top: 20px; margin: 0; font-size: 24px; line-height: 1.1; font-weight: 700; }
  .place { position: absolute; right: 20px; top: 27px; margin: 0; font-size: 14px; line-height: 1.1; color: var(--muted); }
  .card { position: absolute; background: var(--card); border: 1px solid var(--border); }
  .order-card { left: 20px; top: 70px; width: 350px; height: 50px; border-radius: 8px; }
  .order-card h2 { position: absolute; left: 14px; top: 7px; margin: 0; font-size: 14px; line-height: 1.2; font-weight: 400; }
  .order-card p { position: absolute; left: 14px; top: 26px; margin: 0; font-size: 12px; line-height: 1.2; color: var(--muted); }
  .recent-title { position: absolute; left: 20px; top: 112px; margin: 0; font-size: 18px; line-height: 1.2; font-weight: 600; }
  .recent { border-radius: 6px; width: 150px; height: 45px; }
  .recent span { position: absolute; left: 10px; top: 7px; font-size: 12px; line-height: 1.2; }
  .menu-title { position: absolute; left: 20px; top: 232px; margin: 0; font-size: 18px; line-height: 1.2; font-weight: 600; }
  .menu-main { left: 20px; top: 280px; width: 150px; height: 180px; border-radius: 8px; }
  .menu-main h3 { position: absolute; left: 8px; top: 7px; margin: 0; font-size: 14px; line-height: 1.2; font-weight: 400; }
  .menu-main p { position: absolute; left: 8px; top: 27px; margin: 0; width: 134px; font-size: 12px; line-height: 1.2; color: var(--muted); }
  .menu-item { left: 20px; width: 150px; height: 45px; border-radius: 6px; }
  .menu-item h3 { position: absolute; left: 8px; top: 4px; margin: 0; font-size: 14px; line-height: 1.2; font-weight: 400; }
  .menu-item p { position: absolute; left: 8px; top: 22px; margin: 0; font-size: 12px; line-height: 1.2; color: var(--muted); white-space: nowrap; }
  .summary-title { position: absolute; left: 20px; top: 562px; margin: 0; font-size: 18px; line-height: 1.2; font-weight: 600; }
  .summary-card { left: 20px; top: 610px; width: 150px; height: 80px; border-radius: 8px; }
  .summary-card h3 { position: absolute; left: 8px; top: 7px; margin: 0; width: 210px; font-size: 14px; line-height: 1.2; font-weight: 400; white-space: nowrap; }
  .summary-card p { position: absolute; left: 8px; top: 29px; margin: 0; font-size: 12px; line-height: 1.2; color: var(--muted); white-space: nowrap; }
  .total-card { left: 20px; top: 690px; width: 350px; height: 100px; border-radius: 8px; }
  .total-card h3 { position: absolute; left: 16px; top: 15px; margin: 0; font-size: 16px; line-height: 1.2; font-weight: 400; }
  .total-card p { position: absolute; left: 16px; top: 37px; margin: 0; font-size: 12px; line-height: 1.2; color: var(--muted); }
  .rule { position: absolute; left: 20px; top: 820px; width: 350px; height: 1px; background: var(--border); }
  .footer { position: absolute; left: 20px; top: 828px; margin: 0; font-size: 10px; line-height: 1.2; color: var(--muted); }
</style>
</head>
<body>
<div class="stage" role="img" aria-label="Mama Tee's mobile order screen rebuild">
  <p class="brand">Mama Tee's</p>
  <p class="place">Freetown</p>
  <section class="card order-card">
    <h2>Order on WhatsApp</h2>
    <p>Send: "I want 2 loaves"</p>
  </section>
  <h2 class="recent-title">Recent Orders</h2>
  <div class="card recent" style="top:160px"><span>Kofi: 1 loaf</span></div>
  <div class="card recent" style="top:190px"><span>Aisha: 2 loaves</span></div>
  <h2 class="menu-title">Menu</h2>
  <article class="card menu-main">
    <h3>Bread Loaf</h3>
    <p>Local ingredients, sourdough</p>
  </article>
  <article class="card menu-item" style="top:320px">
    <h3>Croissant</h3>
    <p>Butter from local farms</p>
  </article>
  <article class="card menu-item" style="top:370px">
    <h3>Chinchinga Bread</h3>
    <p>Sugar cane flavor, grilled</p>
  </article>
  <h2 class="summary-title">Order Summary</h2>
  <section class="card summary-card">
    <h3>2x Bread Loaf @ $5.00 each = $10.00</h3>
    <p>Delivery to: 12 Wilkinson Rd</p>
  </section>
  <section class="card total-card">
    <h3>Total: $10.00</h3>
    <p>Order via WhatsApp Pay</p>
  </section>
  <div class="rule"></div>
  <p class="footer">Mama Tee's • +232 76 123 456</p>
</div>
</body>
</html>
`

export const IMAGE_TO_UI_FIXTURES: readonly ImageToUiFixture[] = [
  {
    id: 'landing-page',
    fixtureFile: 'landing-page.svg',
    title: 'Landing page (desktop)',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    html: LANDING_PAGE_HTML,
  },
  {
    id: 'menu-page',
    fixtureFile: 'menu-page.svg',
    title: 'Menu page (desktop)',
    viewport: { name: 'desktop', width: 1280, height: 800 },
    html: MENU_PAGE_HTML,
  },
  {
    id: 'mobile-order',
    fixtureFile: 'mobile-order.svg',
    title: 'Mobile order screen',
    viewport: { name: 'mobile', width: 390, height: 844 },
    html: MOBILE_ORDER_HTML,
  },
]

export interface ImageToUiResult {
  id: string
  title: string
  fixtureFile: string
  sourceScreenshot: string
  rebuiltHtml: string
  rebuiltScreenshot: string
  scores: MatchScores
}

export interface ImageToUiRunOptions {
  root?: string
  fixturesDir?: string
  outDir?: string
}

/** Write the rebuilt screens under `.idrix/design/image-to-ui/`. */
export async function writeImageToUiScreens(root = process.cwd()): Promise<
  Array<{ fixture: ImageToUiFixture; htmlPath: string }>
> {
  const outDir = path.join(root, '.idrix', 'design', 'image-to-ui')
  await mkdir(outDir, { recursive: true })
  const written = []
  for (const fixture of IMAGE_TO_UI_FIXTURES) {
    const htmlPath = path.join(outDir, `${fixture.id}.html`)
    await writeFileText(htmlPath, fixture.html)
    written.push({ fixture, htmlPath })
  }
  return written
}

async function writeFileText(filePath: string, content: string): Promise<void> {
  await writeFile(filePath, content, 'utf8')
}

function sourceWrapperHtml(fixture: ImageToUiFixture, sourceFile: string): string {
  const data = localFileUrl(sourceFile)
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:${fixture.viewport.width}px;height:${fixture.viewport.height}px;overflow:hidden;background:#fff}img{display:block;width:${fixture.viewport.width}px;height:${fixture.viewport.height}px}</style></head><body><img src="${data}" alt=""></body></html>`
}

/** Capture source + rebuilt screenshots and compare each pair. */
export async function runImageToUiAcceptance(
  options: ImageToUiRunOptions = {},
): Promise<ImageToUiResult[]> {
  const root = options.root ?? process.cwd()
  const fixturesDir = options.fixturesDir ?? path.join(root, 'test', 'fixtures', 'images')
  const outDir = options.outDir ?? path.join(root, '.idrix', 'design', 'image-to-ui')
  await mkdir(outDir, { recursive: true })
  const screens = await writeImageToUiScreens(root)
  const sourceDir = path.join(outDir, 'source')
  const screenshotDir = path.join(outDir, 'screenshots')
  await mkdir(sourceDir, { recursive: true })
  await mkdir(screenshotDir, { recursive: true })

  const browser = await launchDesignBrowser()
  try {
    const results: ImageToUiResult[] = []
    for (const { fixture, htmlPath } of screens) {
      const fixturePath = path.join(fixturesDir, fixture.fixtureFile)
      if (!existsSync(fixturePath)) {
        throw new Error(`Missing image-to-UI fixture: ${fixturePath}`)
      }
      const wrapperPath = path.join(sourceDir, `${fixture.id}.html`)
      await writeFileText(wrapperPath, sourceWrapperHtml(fixture, fixturePath))
      const sourceShot = path.join(screenshotDir, `${fixture.id}-source.png`)
      const rebuiltShot = path.join(screenshotDir, `${fixture.id}-rebuilt.png`)
      await capturePageScreenshot(browser, {
        url: localFileUrl(wrapperPath),
        outPath: sourceShot,
        viewport: fixture.viewport,
      })
      await capturePageScreenshot(browser, {
        url: localFileUrl(htmlPath),
        outPath: rebuiltShot,
        viewport: fixture.viewport,
      })
      const scores = comparePngFiles(sourceShot, rebuiltShot)
      results.push({
        id: fixture.id,
        title: fixture.title,
        fixtureFile: `test/fixtures/images/${fixture.fixtureFile}`,
        sourceScreenshot: path.relative(root, sourceShot).replace(/\\/g, '/'),
        rebuiltHtml: path.relative(root, htmlPath).replace(/\\/g, '/'),
        rebuiltScreenshot: path.relative(root, rebuiltShot).replace(/\\/g, '/'),
        scores,
      })
    }
    return results
  } finally {
    await browser.close()
  }
}

/** List the fixture image files (useful for diagnostics). */
export async function listImageFixtures(fixturesDir = 'test/fixtures/images'): Promise<string[]> {
  const files = await readdir(fixturesDir)
  return files.filter((file) => /\.(svg|png|jpe?g|webp)$/i.test(file)).sort()
}

// Keep readFile referenced for callers that preload fixtures.
export const readFixtureText = (filePath: string) => readFile(filePath, 'utf8')
