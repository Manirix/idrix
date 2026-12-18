#!/usr/bin/env node
/**
 * Phase 2 acceptance runner.
 *
 * Runs test/phase2-acceptance.test.ts with Vitest's JSON reporter and prints
 * one explicit PASS/FAIL line per "Done when" check. Exits non-zero if any
 * check fails.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = process.cwd()
const reportDir = mkdtempSync(join(tmpdir(), 'idrix-p2-report-'))
const reportFile = join(reportDir, 'report.json')
const vitest = join(root, 'node_modules', 'vitest', 'vitest.mjs')

const result = spawnSync(
  process.execPath,
  [
    vitest,
    'run',
    'test/phase2-acceptance.test.ts',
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
          console.log(`FAIL — ${title}`)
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
  console.log('FAIL — no Phase 2 checks ran')
}

if (failures > 0 || result.status !== 0) {
  console.log(`\nPhase 2 done-when verification: FAIL (${failures} failure(s))`)
  process.exit(1)
}

console.log(`\nPhase 2 done-when verification: PASS (${checks}/${checks} checks)`)
