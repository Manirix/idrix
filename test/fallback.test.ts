import { describe, expect, it } from 'vitest'
import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3GenerateResult,
  LanguageModelV3StreamResult,
} from '@ai-sdk/provider'
import type { ModelMessage } from 'ai'

import { runAgent } from '../src/core/agent.js'
import { DEFAULT_CAPABILITIES } from '../src/providers/capabilities.js'
import {
  FallbackLanguageModel,
  createFallbackModel,
  isRateLimitError,
  type FallbackRetryEvent,
  type FallbackSwitchEvent,
} from '../src/providers/fallback.js'
import type { ResolvedModel } from '../src/providers/registry.js'
import { MockLanguageModel } from './mock-provider.js'

function rateLimitError(): Error {
  return Object.assign(new Error('429 Too Many Requests'), { statusCode: 429 })
}

class FailingModel implements LanguageModelV3 {
  readonly specificationVersion = 'v3' as const
  readonly provider = 'test'
  readonly modelId = 'failing'
  readonly supportedUrls = {}
  calls = 0

  constructor(private readonly error: unknown) {}

  async doStream(_options: LanguageModelV3CallOptions): Promise<LanguageModelV3StreamResult> {
    this.calls += 1
    throw this.error
  }

  async doGenerate(_options: LanguageModelV3CallOptions): Promise<LanguageModelV3GenerateResult> {
    this.calls += 1
    throw this.error
  }
}

function resolved(providerName: string, modelId: string, model: LanguageModelV3): ResolvedModel {
  return {
    model,
    providerName,
    modelId,
    providerType: 'openai-compatible',
    capabilities: { ...DEFAULT_CAPABILITIES },
  }
}

describe('isRateLimitError', () => {
  it('recognizes 429 status codes, nested causes and rate-limit messages', () => {
    expect(isRateLimitError(rateLimitError())).toBe(true)
    expect(isRateLimitError({ response: { status: 429 } })).toBe(true)
    expect(isRateLimitError({ cause: { statusCode: 429 } })).toBe(true)
    expect(isRateLimitError(new Error('Too many requests, slow down'))).toBe(true)
    expect(isRateLimitError(new Error('resource_exhausted'))).toBe(true)
    expect(isRateLimitError(new Error('invalid api key'))).toBe(false)
    expect(isRateLimitError({ statusCode: 500 })).toBe(false)
  })
})

describe('fallback chain (PROV-4)', () => {
  it('retries a 429 with exponential backoff before succeeding on the same model', async () => {
    const primaryModel = new MockLanguageModel([{ type: 'text', text: 'ok' }])
    let calls = 0
    const flaky: LanguageModelV3 = {
      specificationVersion: 'v3',
      provider: 'flaky',
      modelId: 'primary-model',
      supportedUrls: {},
      async doStream(options) {
        calls += 1
        if (calls === 1) throw rateLimitError()
        return primaryModel.doStream(options)
      },
      async doGenerate(options) {
        calls += 1
        if (calls === 1) throw rateLimitError()
        return primaryModel.doGenerate(options)
      },
    }
    const delays: number[] = []
    const retries: FallbackRetryEvent[] = []
    const switches: FallbackSwitchEvent[] = []
    const fallback = createFallbackModel(
      [
        resolved('primary', 'p', flaky),
        resolved('backup', 'b', new MockLanguageModel([{ type: 'text', text: 'backup' }])),
      ],
      {
        retriesPerModel: 2,
        baseDelayMs: 25,
        sleep: async (ms) => {
          delays.push(ms)
        },
        onRetry: (event) => retries.push(event),
        onFallback: (event) => switches.push(event),
      },
    )

    const result = await fallback.doStream({} as LanguageModelV3CallOptions)
    expect(result.stream).toBeDefined()
    expect(calls).toBe(2)
    expect(delays).toEqual([25])
    expect(retries).toHaveLength(1)
    expect(retries[0]).toMatchObject({ attempt: 1, delayMs: 25, maxRetries: 2 })
    expect(switches).toHaveLength(0)
    expect(fallback.activeModel.providerName).toBe('primary')
  })

  it('backs off, then falls back to the next configured model', async () => {
    const failing = new FailingModel(rateLimitError())
    const delays: number[] = []
    const retries: FallbackRetryEvent[] = []
    const switches: FallbackSwitchEvent[] = []
    const fallback = createFallbackModel(
      [
        resolved('primary', 'p', failing),
        resolved('backup', 'b', new MockLanguageModel([{ type: 'text', text: 'backup answer' }])),
      ],
      {
        retriesPerModel: 2,
        baseDelayMs: 10,
        sleep: async (ms) => {
          delays.push(ms)
        },
        onRetry: (event) => retries.push(event),
        onFallback: (event) => switches.push(event),
      },
    )

    expect(fallback).toBeInstanceOf(FallbackLanguageModel)
    const messages: ModelMessage[] = [{ role: 'user', content: 'hi' }]
    const result = await runAgent({
      model: fallback,
      tools: {},
      messages,
      maxSteps: 2,
      executeTool: async () => {
        throw new Error('no tools expected')
      },
    })

    expect(result.text).toBe('backup answer')
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5, totalTokens: 15 })
    expect(failing.calls).toBe(3)
    // Exponential backoff before giving up on the primary: 10ms, 20ms.
    expect(delays).toEqual([10, 20])
    expect(retries.map((r) => r.attempt)).toEqual([1, 2])
    expect(switches).toHaveLength(1)
    expect(switches[0]?.from.providerName).toBe('primary')
    expect(switches[0]?.to.providerName).toBe('backup')
    expect(fallback.activeModel.providerName).toBe('backup')
  })

  it('throws the last rate-limit error when every fallback is exhausted', async () => {
    const fallback = createFallbackModel(
      [
        resolved('one', 'a', new FailingModel(rateLimitError())),
        resolved('two', 'b', new FailingModel(rateLimitError())),
      ],
      { retriesPerModel: 0, sleep: async () => {} },
    )
    await expect(fallback.doStream({} as LanguageModelV3CallOptions)).rejects.toThrow(/429/)
  })

  it('does not fall back on non-rate-limit errors', async () => {
    const backup = new MockLanguageModel([{ type: 'text', text: 'should not be used' }])
    const fallback = createFallbackModel(
      [
        resolved('primary', 'p', new FailingModel(new Error('invalid api key'))),
        resolved('backup', 'b', backup),
      ],
      { retriesPerModel: 1, sleep: async () => {} },
    )
    await expect(fallback.doStream({} as LanguageModelV3CallOptions)).rejects.toThrow(
      /invalid api key/,
    )
    expect(backup.calls).toHaveLength(0)
  })

  it('stops retrying when the abort signal is aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const fallback = createFallbackModel(
      [resolved('primary', 'p', new FailingModel(rateLimitError()))],
      { retriesPerModel: 1, sleep: async () => {} },
    )
    await expect(
      fallback.doStream({ abortSignal: controller.signal } as LanguageModelV3CallOptions),
    ).rejects.toThrow(/aborted/i)
  })
})
