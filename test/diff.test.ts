import { describe, expect, it } from 'vitest'

import { diffStats, unifiedDiff } from '../src/core/diff.js'

describe('unifiedDiff (HIST-3)', () => {
  it('shows changed lines with headers and a hunk', () => {
    const diff = unifiedDiff('src/a.ts', 'one\ntwo\nthree\n', 'one\nTWO\nthree\n')
    expect(diff).toContain('--- a/src/a.ts')
    expect(diff).toContain('+++ b/src/a.ts')
    expect(diff).toContain('@@')
    expect(diff).toContain('-two')
    expect(diff).toContain('+TWO')
    expect(diff).toContain(' one')
    expect(diffStats(diff)).toEqual({ added: 1, removed: 1 })
  })

  it('marks a new file with /dev/null', () => {
    const diff = unifiedDiff('new.txt', undefined, 'hello\nworld\n')
    expect(diff).toContain('--- /dev/null')
    expect(diff).toContain('+++ b/new.txt')
    expect(diff).toContain('+hello')
    expect(diff).toContain('+world')
    expect(diffStats(diff)).toEqual({ added: 2, removed: 0 })
  })

  it('splits distant changes into separate hunks', () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
    const after = before.replace('line 1\n', 'LINE ONE\n').replace('line 28', 'LINE 28')
    const diff = unifiedDiff('big.txt', before, after)
    const hunks = diff.split('\n').filter((l) => l.startsWith('@@'))
    expect(hunks).toHaveLength(2)
    expect(diffStats(diff)).toEqual({ added: 2, removed: 2 })
  })

  it('handles a large rewrite without a quadratic table', () => {
    const before = Array.from({ length: 1600 }, (_, i) => `old ${i}`).join('\n')
    const after = Array.from({ length: 1600 }, (_, i) => `new ${i}`).join('\n')
    const diff = unifiedDiff('huge.txt', before, after)
    expect(diffStats(diff)).toEqual({ added: 1600, removed: 1600 })
  })
})
