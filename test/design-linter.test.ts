import { describe, expect, it } from 'vitest'

import { lintFile } from '../src/design/linter.js'

/**
 * The design linter is a Phase 7 (DES-1..10) deliverable. These tests cover the
 * rules currently implemented; the full 14-pattern suite is completed in Phase 7.
 */
describe('design linter', () => {
  it('flags banned patterns in the ai-look fixture', () => {
    const results = lintFile('test/fixtures/ai-look-page.html')
    const uniqueRules = new Set(results.hits.map((h) => h.rule))

    expect(results.score).toMatch(/^\d+\/14$/)
    expect(results.hits.length).toBeGreaterThan(0)
    expect(uniqueRules.has('gradient')).toBe(true)
    expect(uniqueRules.has('glassmorphism')).toBe(true)
    expect(uniqueRules.has('rounded-2xl')).toBe(true)
    expect(uniqueRules.has('lorem-ipsum')).toBe(true)
  })
})
