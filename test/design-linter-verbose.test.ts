import { describe, expect, it } from 'vitest'

import { lintFile } from '../src/design/linter.js'

const results = lintFile('test/fixtures/ai-look-page.html')

describe('design linter on ai-look-page.html', () => {
  it('detects banned patterns and reports score', () => {
    expect(results.score).toMatch(/^\d+\/14$/)
    // The fixture intentionally contains banned AI-look patterns, so score must be > 0
    expect(Number.parseInt(results.score, 10)).toBeGreaterThan(0)
  })

  it('hits cover multiple rule numbers', () => {
    const uniqueRules = new Set(results.hits.map((h) => h.rule))
    expect(uniqueRules.size).toBeGreaterThanOrEqual(2)
  })
})
