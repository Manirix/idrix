import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3GenerateResult,
  LanguageModelV3StreamResult,
} from '@ai-sdk/provider'

import type { ResolvedModel } from './registry.js'

/**
 * Rate-limit (429) retry and fallback chain (PROV-4).
 *
 * Each model in the chain is attempted with exponential backoff on a rate
 * limit. After its retries are exhausted the wrapper moves to the next
 * configured fallback model. Non-rate-limit errors propagate immediately so
 * configuration/auth bugs are not masked. The wrapper implements
 * LanguageModelV3, so the agent loop is unchanged.
 */

export interface FallbackRetryEvent {
  model: ResolvedModel
  /** 1-based retry attempt number. */
  attempt: number
  maxRetries: number
  delayMs: number
  error: unknown
}

export interface FallbackSwitchEvent {
  from: ResolvedModel
  to: ResolvedModel
  error: unknown
}

export interface FallbackOptions {
  /** Extra attempts for the same model after a 429. Default 1 (two tries total). */
  retriesPerModel?: number
  /** Base backoff delay in ms, doubled per retry. Default 500. */
  baseDelayMs?: number
  /** Test seam for sleeping between retries. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  onRetry?: (event: FallbackRetryEvent) => void
  onFallback?: (event: FallbackSwitchEvent) => void
}

function statusFrom(value: unknown, depth = 0): number | undefined {
  if (depth > 4 || value === null || value === undefined) return undefined
  if (typeof value !== 'object') return undefined
  const rec = value as Record<string, unknown>
  const candidates = [rec.statusCode, rec.status, rec.status_code]
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate
  }
  const response = rec.response
  if (typeof response === 'object' && response !== null) {
    const status = (response as Record<string, unknown>).status
    if (typeof status === 'number') return status
  }
  for (const key of ['lastError', 'cause', 'error']) {
    const nested = rec[key]
    if (nested !== undefined) {
      const status = statusFrom(nested, depth + 1)
      if (status !== undefined) return status
    }
  }
  return undefined
}

function messageFrom(value: unknown, depth = 0): string {
  if (depth > 3 || value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (value instanceof Error) {
    const cause = (value as Error & { cause?: unknown }).cause
    return `${value.message} ${messageFrom(cause, depth + 1)}`
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>
    const parts = [typeof rec.message === 'string' ? rec.message : '']
    for (const key of ['lastError', 'cause', 'error']) {
      if (rec[key] !== undefined) parts.push(messageFrom(rec[key], depth + 1))
    }
    return parts.join(' ')
  }
  return String(value)
}

export function isRateLimitError(error: unknown): boolean {
  if (statusFrom(error) === 429) return true
  const message = messageFrom(error)
  return /\b429\b|rate[\s_-]?limit|too many requests|resource[_\s-]?exhausted/i.test(message)
}

function isAbortError(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted) return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('Aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export class FallbackLanguageModel implements LanguageModelV3 {
  readonly specificationVersion = 'v3' as const
  readonly provider: string
  readonly modelId: string
  readonly supportedUrls: LanguageModelV3['supportedUrls']

  private currentEntry: ResolvedModel
  private readonly chain: ResolvedModel[]
  private readonly options: FallbackOptions

  constructor(chain: readonly ResolvedModel[], options: FallbackOptions = {}) {
    if (chain.length === 0) throw new Error('Idrix: fallback chain must not be empty.')
    this.chain = [...chain]
    this.currentEntry = this.chain[0]!
    this.options = options
    this.provider = this.currentEntry.providerName
    this.modelId = this.currentEntry.modelId
    this.supportedUrls = this.currentEntry.model.supportedUrls
  }

  /** The model that served the most recent successful call. */
  get activeModel(): ResolvedModel {
    return this.currentEntry
  }

  private async runWithFallback<T>(
    operation: (model: LanguageModelV3, callOptions: LanguageModelV3CallOptions) => PromiseLike<T>,
    callOptions: LanguageModelV3CallOptions,
  ): Promise<T> {
    const retries = Math.max(0, this.options.retriesPerModel ?? 1)
    const baseDelay = Math.max(0, this.options.baseDelayMs ?? 500)
    const sleep = this.options.sleep ?? defaultSleep
    const signal = callOptions.abortSignal
    let lastError: unknown

    for (let index = 0; index < this.chain.length; index++) {
      const entry = this.chain[index]!
      for (let attempt = 0; attempt <= retries; attempt++) {
        if (signal?.aborted) throw new Error('Aborted')
        try {
          const result = await operation(entry.model, callOptions)
          this.currentEntry = entry
          return result
        } catch (err) {
          if (isAbortError(err, signal)) throw err
          if (!isRateLimitError(err)) throw err
          lastError = err
          if (attempt < retries) {
            const delayMs = baseDelay * 2 ** attempt
            this.options.onRetry?.({
              model: entry,
              attempt: attempt + 1,
              maxRetries: retries,
              delayMs,
              error: err,
            })
            await sleep(delayMs, signal)
            continue
          }
          const next = this.chain[index + 1]
          if (next) {
            this.options.onFallback?.({ from: entry, to: next, error: err })
          }
        }
      }
    }

    throw lastError ?? new Error('Idrix: all fallback models were rate limited.')
  }

  doStream(options: LanguageModelV3CallOptions): Promise<LanguageModelV3StreamResult> {
    return this.runWithFallback((model, callOptions) => model.doStream(callOptions), options)
  }

  doGenerate(options: LanguageModelV3CallOptions): Promise<LanguageModelV3GenerateResult> {
    return this.runWithFallback((model, callOptions) => model.doGenerate(callOptions), options)
  }
}

export function createFallbackModel(
  chain: readonly ResolvedModel[],
  options: FallbackOptions = {},
): FallbackLanguageModel {
  return new FallbackLanguageModel(chain, options)
}
