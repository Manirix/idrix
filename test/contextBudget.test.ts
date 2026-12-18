import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelMessage } from 'ai'

import {
  autoCompactSession,
  contextBudget,
  estimateModelTokens,
  estimateSessionTokens,
  estimateTextTokens,
  overContextBudget,
} from '../src/core/contextBudget.js'
import { Session } from '../src/core/session.js'

const dirs: string[] = []
const originalHome = process.env.IDRIX_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.IDRIX_HOME
  else process.env.IDRIX_HOME = originalHome
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function tempHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'idrix-ctxbudget-'))
  dirs.push(home)
  process.env.IDRIX_HOME = home
  return home
}

describe('context budget estimation (CORE-5)', () => {
  it('estimates text tokens at roughly 4 characters per token', () => {
    expect(estimateTextTokens('')).toBe(0)
    expect(estimateTextTokens('abcd')).toBe(1)
    expect(estimateTextTokens('a'.repeat(400))).toBe(100)
  })

  it('estimates model messages including images and tool records', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'hello world' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'look at this' },
          { type: 'image', image: new Uint8Array([1, 2, 3]), mediaType: 'image/png' },
        ],
      },
      { role: 'assistant', content: 'ok' },
    ]
    const tokens = estimateModelTokens(messages)
    // 3 messages * overhead + text + image allowance (>= 1000)
    expect(tokens).toBeGreaterThan(1000)
    expect(tokens).toBeLessThan(1200)

    const toolCall = [
      {
        role: 'assistant' as const,
        content: [
          {
            type: 'tool-call' as const,
            toolCallId: '1',
            toolName: 'read_file',
            input: { path: 'a.ts' },
          },
        ],
      },
    ]
    expect(estimateModelTokens(toolCall)).toBeGreaterThan(20)
  })

  it('computes thresholds from ratio and reserve tokens', () => {
    expect(contextBudget(32_000)).toBe(25_600)
    expect(contextBudget(32_000, { autoCompactAt: 0.5, reserveTokens: 1000 })).toBe(16_000)
    // Reserve caps the threshold when the window is small.
    expect(contextBudget(4_000, { autoCompactAt: 0.8, reserveTokens: 2_048 })).toBe(1_952)
    // Never returns less than the 256-token floor.
    expect(contextBudget(1_000, { reserveTokens: 2_000 })).toBe(256)
    expect(overContextBudget(25_601, 32_000)).toBe(true)
    expect(overContextBudget(25_600, 32_000)).toBe(false)
  })
})

describe('automatic session compaction (CORE-5)', () => {
  it('does nothing for a short conversation', () => {
    tempHome()
    const session = Session.create('/project', 'short')
    session.append({ role: 'user', content: 'one' })
    session.append({ role: 'assistant', content: 'two' })
    const result = autoCompactSession(session, { contextWindow: 32_000 })
    expect(result).toEqual({ compacted: false, rounds: 0, removedCount: 0 })
    expect(session.messages()).toHaveLength(2)
  })

  it('auto-compacts older turns when over the model context budget', () => {
    tempHome()
    const session = Session.create('/project', 'long')
    for (let i = 1; i <= 20; i++) {
      session.append({ role: 'user', content: `request ${i} ${'x'.repeat(400)}` })
      session.append({ role: 'assistant', content: `response ${i} ${'y'.repeat(400)}` })
    }
    const before = estimateSessionTokens(session.messages())
    expect(before).toBeGreaterThan(contextBudget(4_000, { autoCompactAt: 0.8 }))

    const result = autoCompactSession(session, {
      contextWindow: 4_000,
      autoCompactAt: 0.8,
      reserveTokens: 500,
    })
    expect(result.compacted).toBe(true)
    expect(result.removedCount).toBeGreaterThan(0)
    const active = session.messages()
    expect(active[0]?.role).toBe('system')
    expect(active[0]?.meta?.kind).toBe('compaction-summary')
    expect(active.length).toBeLessThanOrEqual(5)
    expect(estimateSessionTokens(active)).toBeLessThan(before)

    // Reloading replays the compaction control record, so the budget holds.
    const reloaded = Session.load(session.id)
    expect(reloaded.messages()[0]?.content).toContain('Conversation summary')
  })

  it('keeps a long 32k-model session bounded across many turns', () => {
    tempHome()
    const session = Session.create('/project', 'marathon')
    let compactions = 0
    for (let i = 1; i <= 120; i++) {
      session.append({ role: 'user', content: `turn ${i} ${'u'.repeat(600)}` })
      session.append({ role: 'assistant', content: `reply ${i} ${'a'.repeat(600)}` })
      const result = autoCompactSession(session, { contextWindow: 32_000 })
      if (result.compacted) compactions += 1
    }
    expect(compactions).toBeGreaterThan(0)
    expect(estimateSessionTokens(session.messages())).toBeLessThanOrEqual(contextBudget(32_000))
    // The append-only log keeps every original record plus compaction markers.
    expect(session.rawMessages().length).toBeGreaterThan(240)
  })
})
