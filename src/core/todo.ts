import type { SessionMessage } from './session.js'

/**
 * Todo/task list state (CORE-6 minimal, HIST-1).
 *
 * The model updates the list with the `todo` tool. The latest list is stored
 * in the session log as tool-message metadata and restored on `/resume`.
 */

export type TodoStatus = 'pending' | 'in_progress' | 'completed'

export interface TodoItem {
  content: string
  status: TodoStatus
}

const STATUSES = new Set<TodoStatus>(['pending', 'in_progress', 'completed'])

export function normalizeTodoItems(raw: unknown): TodoItem[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: TodoItem[] = []
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue
    const rec = item as Record<string, unknown>
    if (typeof rec.content !== 'string' || rec.content.trim() === '') continue
    const status =
      typeof rec.status === 'string' && STATUSES.has(rec.status as TodoStatus)
        ? (rec.status as TodoStatus)
        : 'pending'
    out.push({ content: rec.content, status })
  }
  return out
}

/** The latest todo list stored in a session's messages, if any. */
export function loadTodoState(messages: readonly SessionMessage[]): TodoItem[] {
  let latest: TodoItem[] = []
  for (const message of messages) {
    const meta = message.meta
    if (!meta || meta.kind !== 'todo') continue
    const items = normalizeTodoItems(meta.items)
    if (items) latest = items
  }
  return latest
}

const MARK: Record<TodoStatus, string> = {
  pending: '☐',
  in_progress: '◐',
  completed: '✓',
}

/** One-line-per-task rendering used in the UI and system context. */
export function formatTodoList(items: readonly TodoItem[]): string {
  if (items.length === 0) return ''
  return items.map((item) => `${MARK[item.status]} ${item.content}`).join('\n')
}

/**
 * Dynamic todo block appended to the newest user turn (CTX-2 prompt-cache
 * layout) rather than to the stable system prompt, so the cached prompt prefix
 * stays identical as the task list changes.
 */
export function formatTodoPromptContext(items: readonly TodoItem[]): string | undefined {
  const list = formatTodoList(items)
  return list === '' ? undefined : `Current task list:\n${list}`
}

/** Short status summary, e.g. "2/5 done". */
export function todoProgress(items: readonly TodoItem[]): string {
  const done = items.filter((item) => item.status === 'completed').length
  return `${done}/${items.length} done`
}
