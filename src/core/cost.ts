import type { ModelCapabilities } from '../providers/capabilities.js'

/**
 * Token usage and cost accounting (PROV-7).
 *
 * Costs are estimates from the model capability prices (USD per million
 * tokens) and are stored per turn in the session as redacted system records,
 * so `/cost` survives a restart. Unknown pricing is surfaced as "pricing
 * unknown" rather than guessed.
 */

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
}

export function emptyUsage(): TokenUsage {
  return { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
}

export interface UsageRecord {
  provider: string
  model: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  /** Estimated USD cost, or null when the model has no configured pricing. */
  costUSD: number | null
  free: boolean
}

export interface CostEstimate {
  costUSD: number | null
  free: boolean
}

export function estimateUsageCost(
  usage: TokenUsage,
  capabilities: ModelCapabilities,
): CostEstimate {
  if (capabilities.free === true) return { costUSD: 0, free: true }
  const inputRate = capabilities.inputCostPerMTok
  const outputRate = capabilities.outputCostPerMTok
  if (inputRate === undefined || outputRate === undefined) {
    return { costUSD: null, free: false }
  }
  const costUSD = (usage.inputTokens * inputRate + usage.outputTokens * outputRate) / 1_000_000
  return { costUSD, free: costUSD === 0 }
}

export function formatCost(costUSD: number | null, free: boolean): string {
  if (free) return 'free'
  if (costUSD === null) return 'pricing unknown'
  if (costUSD === 0) return '$0.00'
  return costUSD < 0.01 ? `$${costUSD.toFixed(4)}` : `$${costUSD.toFixed(2)}`
}

export interface UsageSummary {
  records: UsageRecord[]
  inputTokens: number
  outputTokens: number
  totalTokens: number
  /** Sum of known costs in USD. */
  costUSD: number
  /** True when at least one record has no configured pricing. */
  pricingUnknown: boolean
  /** True when any record was free. */
  hasFree: boolean
  /** True when any record has a non-zero known cost. */
  hasPaid: boolean
}

export function summarizeUsage(records: readonly UsageRecord[]): UsageSummary {
  const summary: UsageSummary = {
    records: [...records],
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costUSD: 0,
    pricingUnknown: false,
    hasFree: false,
    hasPaid: false,
  }
  for (const record of records) {
    summary.inputTokens += record.inputTokens
    summary.outputTokens += record.outputTokens
    summary.totalTokens += record.totalTokens
    if (record.costUSD === null) summary.pricingUnknown = true
    else summary.costUSD += record.costUSD
    if (record.free) summary.hasFree = true
    if (record.costUSD !== null && record.costUSD > 0) summary.hasPaid = true
  }
  return summary
}

/** Compact status-bar label: undefined when no usage is recorded. */
export function formatCostLabel(summary: UsageSummary): string | undefined {
  if (summary.records.length === 0) return undefined
  if (summary.hasPaid) return formatCost(summary.costUSD, false)
  if (summary.pricingUnknown) return `${summary.totalTokens} tokens`
  return 'free'
}

export function formatCostReport(summary: UsageSummary): string {
  if (summary.records.length === 0) return 'No usage recorded in this session yet.'
  const totalLabel =
    summary.costUSD === 0 && !summary.pricingUnknown
      ? 'free'
      : summary.pricingUnknown
        ? summary.hasPaid
          ? `${formatCost(summary.costUSD, false)} + some models have unknown pricing`
          : 'pricing unknown'
        : formatCost(summary.costUSD, false)
  const lines = [
    'Session usage:',
    `  Input tokens: ${summary.inputTokens}`,
    `  Output tokens: ${summary.outputTokens}`,
    `  Total tokens: ${summary.totalTokens}`,
    `  Estimated cost: ${totalLabel}`,
    'By model:',
  ]
  const grouped = new Map<string, UsageRecord[]>()
  for (const record of summary.records) {
    const key = `${record.provider}/${record.model}`
    const list = grouped.get(key) ?? []
    list.push(record)
    grouped.set(key, list)
  }
  for (const [key, records] of grouped) {
    const sub = summarizeUsage(records)
    const cost =
      sub.pricingUnknown && !sub.hasPaid
        ? 'pricing unknown'
        : sub.hasPaid
          ? formatCost(sub.costUSD, false)
          : 'free'
    lines.push(
      `  ${key}: ${sub.inputTokens} in / ${sub.outputTokens} out / ${sub.totalTokens} total — ${cost}`,
    )
  }
  return lines.join('\n')
}
