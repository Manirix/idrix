import type { ModelMessage } from 'ai'

import type { SessionMessage } from './session.js'

/**
 * Convert active session messages into AI SDK model messages.
 *
 * Tool records are skipped because the JSONL log does not store the matching
 * tool-call assistant structure; user/assistant text and compaction summaries
 * give the model the conversation history on `/resume`, `/rewind` and
 * `/compact`.
 */
export function toModelMessages(active: readonly SessionMessage[]): ModelMessage[] {
  const out: ModelMessage[] = []
  for (const message of active) {
    if (message.content.trim() === '') continue
    if (message.role === 'user') {
      out.push({ role: 'user', content: message.content })
    } else if (message.role === 'assistant') {
      out.push({ role: 'assistant', content: message.content })
    } else if (message.role === 'system' && message.meta?.kind === 'compaction-summary') {
      out.push({ role: 'system', content: message.content })
    }
  }
  return out
}
