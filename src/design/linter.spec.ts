import { describe, expect, it } from 'vitest'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'

import { lintFile } from './linter.js'

/**
 * Smoke tests for the design linter (Phase 7 completes the full 14-rule set).
 */
describe('design linter', () => {
  it('detects gradients, backdrop blur, rounded-2xl, emojis, filler copy and lorem ipsum', () => {
    const html = [
      '<style>',
      '.bg { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); }',
      '.card { background: rgba(255,255,255,0.1); backdrop-filter: blur(20px); border-radius: 1.5rem; box-shadow: 0 10px 25px rgba(0,0,0,0.2); }',
      '</style>',
      '<h3>✨Amazing Feature</h3>',
      '<p>Lorem ipsum dolor sit amet</p>',
    ].join('\n')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idrix-lint-'))
    const file = path.join(dir, 'page.html')
    fs.writeFileSync(file, html, 'utf8')

    const result = lintFile(file)
    fs.rmSync(dir, { recursive: true, force: true })

    expect(result.score).not.toBe('0/14')
    expect(result.hits.some((h) => h.rule === 'gradient')).toBe(true)
    expect(result.hits.some((h) => h.rule === 'glassmorphism')).toBe(true)
    expect(result.hits.some((h) => h.rule === 'rounded-2xl')).toBe(true)
    expect(result.hits.some((h) => h.rule === 'emoji-icon')).toBe(true)
    expect(result.hits.some((h) => h.rule === 'lorem-ipsum')).toBe(true)
  })

  it('returns an empty 0/14 result for a missing file', () => {
    const result = lintFile(path.join(os.tmpdir(), 'idrix-lint-does-not-exist.html'))
    expect(result.score).toBe('0/14')
    expect(result.hits).toEqual([])
  })
})
