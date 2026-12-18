import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runAgent } from '../src/core/agent.js'
import { Session } from '../src/core/session.js'
import {
  emptyUsage,
  estimateUsageCost,
  formatCost,
  formatCostLabel,
  formatCostReport,
  summarizeUsage,
  type UsageRecord,
} from '../src/core/cost.js'
import { DEFAULT_CAPABILITIES } from '../src/providers/capabilities.js'
import { MockLanguageModel } from './mock-provider.js'

const dirs: string[] = []
const originalHome = process.env.IDRIX_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.IDRIX_HOME
  else process.env.IDRIX_HOME = originalHome
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const usage = { inputTokens: 1000, outputTokens: 500, totalTokens: 1500 }

describe('token usage and cost (PROV-7)', () => {
  it('estimates free, priced and unknown-cost models', () => {
    expect(estimateUsageCost(usage, { ...DEFAULT_CAPABILITIES, free: true })).toEqual({
      costUSD: 0,
      free: true,
    })
    expect(estimateUsageCost(usage, DEFAULT_CAPABILITIES)).toEqual({
      costUSD: null,
      free: false,
    })
    const priced = estimateUsageCost(usage, {
      ...DEFAULT_CAPABILITIES,
      inputCostPerMTok: 2,
      outputCostPerMTok: 10,
    })
    expect(priced.free).toBe(false)
    expect(priced.costUSD).toBeCloseTo((1000 * 2 + 500 * 10) / 1_000_000, 10)
  })

  it('formats costs and status labels', () => {
    expect(formatCost(0, true)).toBe('free')
    expect(formatCost(null, false)).toBe('pricing unknown')
    expect(formatCost(0.0042, false)).toBe('$0.0042')
    expect(formatCost(1.234, false)).toBe('$1.23')
    expect(formatCostLabel(summarizeUsage([]))).toBeUndefined()
    expect(
      formatCostLabel(
        summarizeUsage([{ provider: 'p', model: 'm', ...usage, costUSD: 0, free: true }]),
      ),
    ).toBe('free')
    expect(
      formatCostLabel(
        summarizeUsage([{ provider: 'p', model: 'm', ...usage, costUSD: 0.002, free: false }]),
      ),
    ).toBe('$0.0020')
    expect(
      formatCostLabel(
        summarizeUsage([{ provider: 'p', model: 'm', ...usage, costUSD: null, free: false }]),
      ),
    ).toBe('1500 tokens')
  })

  it('renders /cost reports with totals and per-model breakdown', () => {
    const records: UsageRecord[] = [
      { provider: 'openrouter', model: 'free-model', ...usage, costUSD: 0, free: true },
      {
        provider: 'openai',
        model: 'gpt-4o-mini',
        inputTokens: 2000,
        outputTokens: 1000,
        totalTokens: 3000,
        costUSD: 0.001,
        free: false,
      },
    ]
    const summary = summarizeUsage(records)
    expect(summary.totalTokens).toBe(4500)
    expect(summary.costUSD).toBeCloseTo(0.001, 10)
    const report = formatCostReport(summary)
    expect(report).toContain('Session usage:')
    expect(report).toContain('Input tokens: 3000')
    expect(report).toContain('Total tokens: 4500')
    expect(report).toContain('openrouter/free-model')
    expect(report).toContain('openai/gpt-4o-mini')
    expect(formatCostReport(summarizeUsage([]))).toMatch(/No usage recorded/)
  })

  it('records usage in the session log and restores it after reload', () => {
    const home = mkdtempSync(join(tmpdir(), 'idrix-cost-'))
    dirs.push(home)
    process.env.IDRIX_HOME = home
    const session = Session.create('/project', 'calculate cost')
    session.append({ role: 'user', content: 'calculate cost' })
    session.recordUsage({
      provider: 'openai',
      model: 'gpt-4o-mini',
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      costUSD: 0.00045,
      free: false,
    })

    const reloaded = Session.load(session.id)
    const summary = reloaded.usage()
    expect(summary.records).toHaveLength(1)
    expect(summary.totalTokens).toBe(1500)
    expect(summary.costUSD).toBeCloseTo(0.00045, 10)
    // Usage control records never leak into active conversation messages.
    expect(reloaded.messages().map((m) => m.role)).toEqual(['user'])
  })
})

describe('agent usage accounting', () => {
  it('sums token usage across all model steps in a turn', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'read_file', input: { path: 'a.ts' } },
      { type: 'text', text: 'done' },
    ])
    const result = await runAgent({
      model,
      tools: {},
      messages: [{ role: 'user', content: 'read it' }],
      maxSteps: 4,
      executeTool: async (call) => ({
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: call.input,
        result: { type: 'text', text: 'contents' },
        denied: false,
      }),
    })
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10, totalTokens: 30 })
    expect(emptyUsage()).toEqual({ inputTokens: 0, outputTokens: 0, totalTokens: 0 })
  })
})
