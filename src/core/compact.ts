import type { SessionMessage } from './session.js'

/**
 * Conversation compaction (SESS-2 `/compact [focus]`).
 *
 * Deterministic and dependency-free: old turns are replaced by a short summary
 * of the user requests and assistant outcomes, keeping the most recent turns
 * verbatim. The summary honours an optional `focus` by prioritising messages
 * that mention it. (Phase 3 extends this with token-budget auto-compaction.)
 */

export interface CompactOptions {
  /** Optional focus topic to keep prominent in the summary. */
  focus?: string
  /** Number of most recent active messages kept verbatim. Default 4. */
  keepRecent?: number
  /** Approximate maximum summary characters. Default 1800. */
  maxChars?: number
}

export interface CompactResult {
  summary: string
  recent: SessionMessage[]
  removedCount: number
  keptCount: number
}

function excerpt(text: string, max: number): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1)}…`
}

function lineFor(message: SessionMessage, max: number): string | undefined {
  if (message.role === 'user') return `- User: ${excerpt(message.content, max)}`
  if (message.role === 'assistant') return `- Assistant: ${excerpt(message.content, max)}`
  if (message.role === 'system' && message.meta?.kind === 'compaction-summary') {
    return `- Earlier summary: ${excerpt(message.content, max)}`
  }
  return undefined
}

export function compactActiveMessages(
  active: readonly SessionMessage[],
  options: CompactOptions = {},
): CompactResult {
  const keepRecent = Math.max(0, options.keepRecent ?? 4)
  const maxChars = Math.max(200, options.maxChars ?? 1800)
  const focus = options.focus?.trim()

  if (active.length <= keepRecent) {
    return {
      summary: '',
      recent: [...active],
      removedCount: 0,
      keptCount: active.length,
    }
  }

  const splitAt = active.length - keepRecent
  const older = active.slice(0, splitAt)
  const recent = active.slice(splitAt)
  const removed = older.length

  const header = `Conversation summary${focus ? ` (focus: ${focus})` : ''}:`
  const lines: string[] = []
  const lowerFocus = focus?.toLowerCase()

  // Prioritise lines relevant to the focus topic, then fill with the rest.
  const rendered = older
    .map((message) => ({
      message,
      line: lineFor(message, 220),
    }))
    .filter((entry): entry is { message: SessionMessage; line: string } => entry.line !== undefined)

  if (lowerFocus) {
    for (const entry of rendered) {
      if (entry.message.content.toLowerCase().includes(lowerFocus)) {
        lines.push(entry.line)
      }
    }
  }

  let length = header.length
  for (const line of lines) length += line.length + 1

  let omitted = false
  for (const entry of rendered) {
    if (lowerFocus && entry.message.content.toLowerCase().includes(lowerFocus)) continue
    if (length + entry.line.length + 1 > maxChars) {
      omitted = true
      continue
    }
    lines.push(entry.line)
    length += entry.line.length + 1
  }
  if (omitted) lines.push('- … (earlier messages omitted)')

  // Keep chronological order within the summary where possible while leaving
  // focus-relevant lines first.
  const body = lines.length > 0 ? lines.join('\n') : '- (no textual messages)'
  const summary = `${header}\n${body}`

  return {
    summary,
    recent: [...recent],
    removedCount: removed,
    keptCount: recent.length,
  }
}
