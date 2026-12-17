import { describe, expect, it } from 'vitest'

import { scanFile } from '../src/security/scanner.js'

/**
 * Phase 9 (SEC-1..5) completes the diff-aware review plumbing (`runSecurityReview`).
 * These tests cover the scanner's file:line attribution that review relies on.
 */
describe('security scanner file:line attribution', () => {
  it('finds SQLi on the right line', () => {
    const content = `const q = "SELECT * FROM users WHERE name = '" + user + "'" --\n`
    const findings = scanFile('a.js', content)
    const finding = findings.find((f) => f.rule === 'SQLI')
    expect(finding).toBeDefined()
    expect(finding?.line).toBe(1)
  })
})
