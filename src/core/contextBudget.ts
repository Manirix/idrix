import type { ModelMessage } from 'ai'

import type { Session, SessionMessage } from './session.js'

/**
 * Context-window budgeting and automatic compaction (CORE-5).
 *
 * Tokens are estimated locally (roughly 4 characters per token for text, a
 * fixed allowance per image/tool record) so no tokenizer dependency or
 * network call is needed. When the active conversation crosses the
 * configured fraction of the model's context window, older turns are
 * compacted through the append-only `Session.compact` control record.
 */

export const DEFAULT_AUTO_COMPACT_AT = 0.8
export const DEFAULT_CONTEXT_RESERVE_TOKENS = 2048
export const DEFAULT_KEEP_RECENT = 4

export function estimateTextTokens(text: string): number {
  if (text === '') return 0
  return Math.ceil(text.length / 4)
}

const IMAGE_TOKEN_ALLOWANCE = 1000
const MESSAGE_OVERHEAD = 4

function estimateContentTokens(content: unknown): number {
  if (typeof content === 'string') return estimateTextTokens(content)
  if (!Array.isArray(content)) {
    if (content === undefined || content === null) return 0
    try {
      return estimateTextTokens(JSON.stringify(content))
    } catch {
      return 0
    }
  }
  let total = 0
  for (const part of content) {
    if (typeof part === 'string') {
      total += estimateTextTokens(part)
      continue
    }
    if (part === null || typeof part !== 'object') continue
    const record = part as Record<string, unknown>
    if (record.type === 'text' && typeof record.text === 'string') {
      total += estimateTextTokens(record.text)
    } else if (record.type === 'image' || record.type === 'file') {
      total += IMAGE_TOKEN_ALLOWANCE
    } else if (record.type === 'tool-call') {
      total += 20
      try {
        total += estimateTextTokens(JSON.stringify(record.input ?? ''))
      } catch {
        /* ignore */
      }
    } else if (record.type === 'tool-result') {
      total += 20
      try {
        total += estimateTextTokens(JSON.stringify(record.output ?? ''))
      } catch {
        /* ignore */
      }
    } else {
      try {
        total += estimateTextTokens(JSON.stringify(part))
      } catch {
        /* ignore */
      }
    }
  }
  return total
}

export function estimateModelTokens(messages: readonly ModelMessage[]): number {
  let total = 0
  for (const message of messages) {
    total += MESSAGE_OVERHEAD
    total += estimateContentTokens((message as { content?: unknown }).content)
  }
  return total
}

export function estimateSessionTokens(messages: readonly SessionMessage[]): number {
  let total = 0
  for (const message of messages) {
    total += MESSAGE_OVERHEAD
    total += estimateTextTokens(message.content)
  }
  return total
}

export interface ContextBudgetOptions {
  autoCompactAt?: number
  reserveTokens?: number
}

/** Input-token threshold above which older turns are compacted. */
export function contextBudget(contextWindow: number, options: ContextBudgetOptions = {}): number {
  const window = Math.max(1, Math.floor(contextWindow))
  const ratioRaw = options.autoCompactAt ?? DEFAULT_AUTO_COMPACT_AT
  const ratio = Math.min(0.95, Math.max(0.1, ratioRaw))
  const reserve = Math.max(0, options.reserveTokens ?? DEFAULT_CONTEXT_RESERVE_TOKENS)
  const byRatio = Math.floor(window * ratio)
  const byReserve = Math.max(0, window - reserve)
  return Math.max(256, Math.min(byRatio, byReserve))
}

export function overContextBudget(
  estimatedTokens: number,
  contextWindow: number,
  options: ContextBudgetOptions = {},
): boolean {
  return estimatedTokens > contextBudget(contextWindow, options)
}

export interface AutoCompactOptions extends ContextBudgetOptions {
  contextWindow: number
  /** Tokens used by input outside Session.messages() (system prompt, etc.). */
  extraTokens?: number
  keepRecent?: number
  maxChars?: number
  maxRounds?: number
}

export interface AutoCompactResult {
  compacted: boolean
  rounds: number
  removedCount: number
  summary?: string
}

/**
 * Compact the session until its active messages fit the budget, or until no
 * more progress is possible. Appends normal compaction control records, so
 * the log stays append-only and `/resume` replays the same state.
 */
export function autoCompactSession(
  session: Session,
  options: AutoCompactOptions,
): AutoCompactResult {
  const limit = contextBudget(options.contextWindow, options)
  const extra = Math.max(0, options.extraTokens ?? 0)
  const keepRecent = Math.max(0, options.keepRecent ?? DEFAULT_KEEP_RECENT)
  const maxRounds = Math.max(1, options.maxRounds ?? 4)
  let rounds = 0
  let removedCount = 0
  let summary: string | undefined

  for (let round = 0; round < maxRounds; round++) {
    const active = session.messages()
    if (estimateSessionTokens(active) + extra <= limit) break
    const result = session.compact(undefined, keepRecent, options.maxChars)
    if (result.removedCount === 0) break
    rounds += 1
    removedCount += result.removedCount
    summary = result.summary
  }

  return {
    compacted: rounds > 0,
    rounds,
    removedCount,
    ...(summary !== undefined ? { summary } : {}),
  }
}

export interface ContextReportOptions extends ContextBudgetOptions {
  messages: readonly SessionMessage[]
  contextWindow: number
  /** Tokens used by the system prompt (outside Session.messages()). */
  systemTokens?: number
  modelLabel?: string
}

export interface ContextReport {
  modelLabel?: string
  messageCount: number
  sessionTokens: number
  systemTokens: number
  usedTokens: number
  contextWindow: number
  budgetTokens: number
  remainingTokens: number
  percentUsed: number
  overBudget: boolean
}

/** CTX-1 — estimated context usage for `/context`. */
export function contextReport(options: ContextReportOptions): ContextReport {
  const sessionTokens = estimateSessionTokens(options.messages)
  const systemTokens = Math.max(0, Math.round(options.systemTokens ?? 0))
  const usedTokens = sessionTokens + systemTokens
  const contextWindow = Math.max(1, Math.floor(options.contextWindow))
  const budgetTokens = contextBudget(contextWindow, options)
  return {
    ...(options.modelLabel !== undefined ? { modelLabel: options.modelLabel } : {}),
    messageCount: options.messages.length,
    sessionTokens,
    systemTokens,
    usedTokens,
    contextWindow,
    budgetTokens,
    remainingTokens: Math.max(0, budgetTokens - usedTokens),
    percentUsed: Math.min(100, (usedTokens / contextWindow) * 100),
    overBudget: usedTokens > budgetTokens,
  }
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US')
}

export function formatContextReport(report: ContextReport): string {
  const percent =
    report.percentUsed >= 10 ? report.percentUsed.toFixed(0) : report.percentUsed.toFixed(1)
  const lines = [
    `Context${report.modelLabel !== undefined ? ` (${report.modelLabel})` : ''}:`,
    `  Window: ${formatNumber(report.contextWindow)} tokens`,
    `  Estimated used: ${formatNumber(report.usedTokens)} (${percent}%) — conversation ${formatNumber(report.sessionTokens)}, system ${formatNumber(report.systemTokens)}`,
    `  Auto-compact budget: ${formatNumber(report.budgetTokens)}; remaining before compaction: ${formatNumber(report.remainingTokens)}`,
    `  Active messages: ${report.messageCount}`,
  ]
  if (report.overBudget) {
    lines.push(
      '  At or over the auto-compact threshold; the next turn will compact older messages.',
    )
  }
  return lines.join('\n')
}
