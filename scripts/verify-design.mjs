#!/usr/bin/env node
/**
 * Design engine acceptance runner.
 *
 * Runs test/design-acceptance.test.ts with Vitest's JSON reporter, prints one
 * explicit PASS/FAIL line per acceptance check and then reads the generated
 * reports for lint scores, match percentages and screenshot paths.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.cwd()
const reportDir = mkdtempSync(join(tmpdir(), 'idrix-design-report-'))
const reportFile = join(reportDir, 'report.json')
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs')

const result = spawnSync(
  process.execPath,
  [
    vitest,
    'run',
    'test/design-acceptance.test.ts',
    '--reporter=json',
    `--outputFile=${reportFile}`,
  ],
  { cwd: root, encoding: 'utf8' },
)

let failures = 0
let checks = 0

try {
  if (existsSync(reportFile)) {
    const report = JSON.parse(readFileSync(reportFile, 'utf8'))
    for (const suite of report.testResults ?? []) {
      for (const assertion of suite.assertionResults ?? []) {
        checks += 1
        const title = String(assertion.title ?? '').replace(/^done-when:\s*/i, '')
        if (assertion.status === 'passed') {
          console.log(`PASS — ${title}`)
        } else {
          failures += 1
          console.log(`FAIL — ${title} (${assertion.status})`)
          for (const message of assertion.failureMessages ?? []) {
            console.log(`       ${String(message).split('\n')[0]}`)
          }
        }
      }
      if (suite.status === 'failed' && (suite.assertionResults ?? []).length === 0) {
        failures += 1
        console.log(`FAIL — suite error: ${String(suite.message ?? '').split('\n')[0]}`)
      }
    }
  } else {
    failures += 1
    console.log('FAIL — could not read Vitest JSON report')
    if (result.stdout) console.log(result.stdout)
    if (result.stderr) console.log(result.stderr)
  }
} finally {
  rmSync(reportDir, { recursive: true, force: true })
}

if (checks === 0) {
  failures += 1
  console.log('FAIL — no design acceptance checks ran')
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(join(root, file), 'utf8'))
  } catch {
    return null
  }
}

const bakery = readJson('.idrix/design/acceptance-bakery.json')
const imageToUi = readJson('.idrix/design/image-to-ui/report.json')
const linter = readJson('.idrix/design/acceptance-linter.json')

console.log('\n--- Test 1: Mama Tee\'s Bakery landing page ---')
if (bakery?.status === 'pass') {
  console.log(`Linter: ${bakery.lint.score} (${bakery.lint.rules.length} banned patterns found)`)
  console.log(`Brief: ${bakery.brief}`)
  console.log(`References: ${bakery.references} (${bakery.referenceCount} saved references)`)
  console.log(`Page: ${bakery.page}`)
  console.log(
    `Features: scrollReveal=${bakery.features.scrollReveal} hoverStates=${bakery.features.hoverStates} realCopy=${bakery.features.realCopy} noGradients=${bakery.features.noGradients}`,
  )
  if (bakery.screenshots) {
    console.log(`Desktop screenshot: ${bakery.screenshots.desktop} (${bakery.screenshots.viewports.desktop})`)
    console.log(`Mobile screenshot: ${bakery.screenshots.mobile} (${bakery.screenshots.viewports.mobile})`)
    console.log(`Desktop full page: ${bakery.screenshots.desktopFull} (${bakery.screenshots.viewports.desktopFull})`)
    console.log(`Mobile full page: ${bakery.screenshots.mobileFull} (${bakery.screenshots.viewports.mobileFull})`)
  } else {
    failures += 1
    console.log('FAIL — bakery screenshots were not captured')
  }
} else {
  failures += 1
  console.log('FAIL — bakery report missing')
}

console.log('\n--- Test 2: Image-to-UI rebuilds (target layout >= 85%) ---')
if (imageToUi?.status === 'pass') {
  for (const item of imageToUi.results) {
    const ok = item.scores.layout >= imageToUi.targetLayout
    console.log(
      `${ok ? 'PASS' : 'FAIL'} — ${item.id}: layout ${item.scores.layout}%, colour ${item.scores.colour}%, type ${item.scores.type}%, spacing ${item.scores.spacing}% (overall ${item.scores.overall}%)`,
    )
    console.log(`       rebuilt: ${item.rebuiltScreenshot}`)
    console.log(`       source:  ${item.sourceScreenshot}`)
    if (!ok) failures += 1
  }
} else {
  failures += 1
  console.log('FAIL — image-to-UI report missing')
}

console.log('\n--- Test 3: ai-look-page banned-pattern linter ---')
if (linter?.status === 'pass') {
  console.log(`${linter.score === '14/14' ? 'PASS' : 'FAIL'} — ${linter.file}: ${linter.score} (${linter.hitCount} hits)`)
  console.log(`Rules: ${linter.rules.join(', ')}`)
  if (linter.score !== '14/14') failures += 1
} else {
  failures += 1
  console.log('FAIL — linter report missing')
}

if (failures > 0 || result.status !== 0) {
  console.log(`\nDesign acceptance: FAIL (${failures} failure(s))`)
  process.exit(1)
}

console.log(`\nDesign acceptance: PASS (${checks}/${checks} checks)`)
