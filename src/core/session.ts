import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

import { compactActiveMessages, type CompactResult } from './compact.js'
import { globalDir } from './config.js'
import { summarizeUsage, type UsageRecord, type UsageSummary } from './cost.js'
import { redactSecrets, redactValue } from './redact.js'
import { loadTodoState, type TodoItem } from './todo.js'

/**
 * Session history (HIST-1, SESS-1, SESS-2).
 *
 * A session is an append-only JSONL file: <~/.idrix/sessions>/<id>.jsonl.
 * Append-only means a crash can lose the last line but never corrupt the rest.
 *
 * Rewinds and compactions are also appended as control records (role `system`
 * with `meta.kind` = `rewind` / `compact`) so `/rewind` and `/compact` never
 * have to rewrite or truncate the file. `activeMessages()` replays the control
 * records to produce the current conversation.
 *
 * Secrets are redacted before anything is written (PROV-5).
 */

export interface SessionMessage {
  role: 'user' | 'assistant' | 'tool' | 'system'
  content: string
  /** ISO timestamp. */
  ts: string
  /** Tool name, when role is 'tool'. */
  tool?: string
  /** Extra structured data (e.g. todo list state, rewind/compact markers). */
  meta?: Record<string, unknown>
}

export interface SessionMeta {
  id: string
  /** Absolute path of the project the session belongs to. */
  root: string
  createdAt: string
  updatedAt: string
  /** First user message, used as the session title. */
  title: string
}

export interface SessionSummary {
  id: string
  title: string
  updatedAt: string
  root: string
  messageCount: number
}

export interface RewindResult {
  removed: number
  kept: number
}

export interface SessionCompactResult extends CompactResult {
  focus?: string
}

export function sessionsDir(): string {
  return join(globalDir(), 'sessions')
}

export function sessionPath(id: string): string {
  // Session ids come from user input at `/resume <id>`; never allow path
  // separators or traversal into the sessions directory.
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id.includes('..')) {
    throw new Error(`Idrix: invalid session id "${id}".`)
  }
  return join(sessionsDir(), `${id}.jsonl`)
}

/** Generate a session id: date + short random suffix. */
export function newSessionId(now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const rand = Math.random().toString(36).slice(2, 8)
  return `${stamp}-${rand}`
}

function isSessionMessage(value: unknown): value is SessionMessage {
  if (typeof value !== 'object' || value === null) return false
  const rec = value as Record<string, unknown>
  return (
    typeof rec.role === 'string' &&
    ['user', 'assistant', 'tool', 'system'].includes(rec.role) &&
    typeof rec.content === 'string' &&
    typeof rec.ts === 'string'
  )
}

/**
 * Replay control records to produce the active conversation.
 *   - `rewind` keeps the first N active messages.
 *   - `compact` replaces the active conversation with a synthetic summary
 *     message followed by the kept recent messages.
 *   - `todo` and other metadata on normal messages stay attached.
 */
export function activeMessagesFrom(raw: readonly SessionMessage[]): SessionMessage[] {
  let active: SessionMessage[] = []
  for (const message of raw) {
    const meta = message.meta
    if (message.role === 'system' && meta?.kind === 'rewind') {
      const keep = typeof meta.keep === 'number' && Number.isFinite(meta.keep) ? meta.keep : 0
      active = active.slice(0, Math.max(0, keep))
      continue
    }
    if (message.role === 'system' && meta?.kind === 'compact') {
      const summary = typeof meta.summary === 'string' ? meta.summary : ''
      const recentRaw = Array.isArray(meta.recent) ? meta.recent : []
      const recent = recentRaw.filter(isSessionMessage).map((m) => ({ ...m }))
      active = []
      if (summary.trim() !== '') {
        active.push({
          role: 'system',
          content: summary,
          ts: message.ts,
          meta: { kind: 'compaction-summary' },
        })
      }
      active.push(...recent)
      continue
    }
    if (message.role === 'system') continue
    active.push(message)
  }
  return active
}

export class Session {
  readonly id: string
  readonly root: string
  readonly createdAt: string
  private title: string
  private updatedAt: string
  private messageCount = 0

  constructor(meta: SessionMeta, title?: string, updatedAt?: string, messageCount = 0) {
    this.id = meta.id
    this.root = meta.root
    this.createdAt = meta.createdAt
    this.title = title ?? meta.title
    this.updatedAt = updatedAt ?? meta.updatedAt
    this.messageCount = messageCount
  }

  static create(root: string, firstMessage: string): Session {
    const now = new Date()
    const id = newSessionId(now)
    const meta: SessionMeta = {
      id,
      root,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      title: firstMessage.slice(0, 80),
    }
    const session = new Session(meta)
    const dir = sessionsDir()
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    // Create the file so `/resume` can list an empty session too.
    writeFileSync(sessionPath(id), '', 'utf8')
    return session
  }

  /** Load an existing session from disk. */
  static load(id: string): Session {
    const path = sessionPath(id)
    if (!existsSync(path)) {
      throw new Error(`Idrix: no session with id "${id}".`)
    }
    const raw = readSessionMessages(id)
    const active = activeMessagesFrom(raw)
    const first = raw.find((m) => m.role === 'user') ?? active.find((m) => m.role === 'user')
    const meta: SessionMeta = {
      id,
      root: '',
      createdAt: raw[0]?.ts ?? new Date().toISOString(),
      updatedAt: raw[raw.length - 1]?.ts ?? new Date().toISOString(),
      title: first?.content.slice(0, 80) ?? '(empty session)',
    }
    return new Session(meta, meta.title, meta.updatedAt, raw.length)
  }

  /** Append a message. Content and metadata are redacted before disk. */
  append(message: Omit<SessionMessage, 'ts'> & { ts?: string }): void {
    const ts = message.ts ?? new Date().toISOString()
    const safeMeta =
      message.meta !== undefined
        ? (redactValue(message.meta) as Record<string, unknown>)
        : undefined
    const safe: SessionMessage = {
      role: message.role,
      content: redactSecrets(message.content),
      ts,
      ...(message.tool !== undefined ? { tool: message.tool } : {}),
      ...(safeMeta !== undefined ? { meta: safeMeta } : {}),
    }
    const line = JSON.stringify(safe)
    const dir = sessionsDir()
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    appendFileSync(sessionPath(this.id), `${line}\n`, 'utf8')
    this.updatedAt = ts
    this.messageCount++
    if (safe.role === 'user' && (this.title === '' || this.title === '(empty session)')) {
      this.title = safe.content.slice(0, 80)
    }
  }

  /** Every record in the JSONL file, including control records. */
  rawMessages(): SessionMessage[] {
    return readSessionMessages(this.id)
  }

  /** Active conversation messages (control records applied). */
  messages(): SessionMessage[] {
    return activeMessagesFrom(readSessionMessages(this.id))
  }

  /**
   * SESS-1 — drop the last user turn (the last user message and everything
   * after it). Returns the number of active messages removed.
   */
  rewindConversation(): RewindResult {
    const active = this.messages()
    let lastUser = -1
    for (let i = active.length - 1; i >= 0; i--) {
      if (active[i]!.role === 'user') {
        lastUser = i
        break
      }
    }
    if (lastUser === -1) return { removed: 0, kept: active.length }
    const keep = lastUser
    this.append({
      role: 'system',
      content: '[conversation rewound]',
      meta: { kind: 'rewind', keep },
    })
    return { removed: active.length - keep, kept: keep }
  }

  /** SESS-2 — summarize older turns and keep the most recent ones. */
  compact(focus?: string, keepRecent = 4, maxChars?: number): SessionCompactResult {
    const active = this.messages()
    const result = compactActiveMessages(active, {
      ...(focus !== undefined && focus.trim() !== '' ? { focus } : {}),
      keepRecent,
      ...(maxChars !== undefined ? { maxChars } : {}),
    })
    if (result.removedCount === 0) {
      return { ...result, ...(focus !== undefined ? { focus } : {}) }
    }
    this.append({
      role: 'system',
      content: `[conversation compacted: ${result.removedCount} earlier messages summarized]`,
      meta: {
        kind: 'compact',
        summary: result.summary,
        ...(focus !== undefined && focus.trim() !== '' ? { focus } : {}),
        recent: result.recent,
      },
    })
    return { ...result, ...(focus !== undefined ? { focus } : {}) }
  }

  /** PROV-7 — persist one turn's token usage and estimated cost (redacted). */
  recordUsage(record: UsageRecord): void {
    this.append({
      role: 'system',
      content: `[usage] ${record.provider}/${record.model}`,
      meta: {
        kind: 'usage',
        provider: record.provider,
        model: record.model,
        inputTokens: record.inputTokens,
        outputTokens: record.outputTokens,
        totalTokens: record.totalTokens,
        costUSD: record.costUSD,
        free: record.free,
      },
    })
  }

  /** Aggregate usage/cost records for this session (survives restart). */
  usage(): UsageSummary {
    const records: UsageRecord[] = []
    for (const message of this.rawMessages()) {
      if (message.role !== 'system' || message.meta?.kind !== 'usage') continue
      const meta = message.meta
      if (typeof meta.provider !== 'string' || typeof meta.model !== 'string') continue
      const inputTokens = numberOrZero(meta.inputTokens)
      const outputTokens = numberOrZero(meta.outputTokens)
      const totalTokens = numberOrZero(meta.totalTokens) || inputTokens + outputTokens
      const costUSD = typeof meta.costUSD === 'number' ? meta.costUSD : null
      records.push({
        provider: meta.provider,
        model: meta.model,
        inputTokens,
        outputTokens,
        totalTokens,
        costUSD,
        free: meta.free === true,
      })
    }
    return summarizeUsage(records)
  }

  get meta(): SessionMeta {
    return {
      id: this.id,
      root: this.root,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      title: this.title,
    }
  }
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** Read every message record of a session from its JSONL file. */
export function readSessionMessages(id: string): SessionMessage[] {
  const path = sessionPath(id)
  if (!existsSync(path)) return []
  const raw = readFileSync(path, 'utf8')
  const out: SessionMessage[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (isSessionMessage(parsed)) out.push(parsed)
    } catch {
      // A partially-written last line after a crash — skip it.
    }
  }
  return out
}

export interface LoadedSessionState {
  session: Session
  active: SessionMessage[]
  todos: TodoItem[]
}

/**
 * Load everything needed to resume a session: the session handle, its active
 * conversation (rewinds/compactions applied) and its restored todo list.
 */
export function loadSessionState(id: string): LoadedSessionState {
  const session = Session.load(id)
  const raw = session.rawMessages()
  return {
    session,
    active: activeMessagesFrom(raw),
    todos: loadTodoState(raw),
  }
}

/** List all sessions, newest first. */
export function listSessions(): SessionSummary[] {
  const dir = sessionsDir()
  if (!existsSync(dir)) return []
  const out: SessionSummary[] = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.jsonl')) continue
    const id = name.replace(/\.jsonl$/, '')
    const raw = readSessionMessages(id)
    const messages = activeMessagesFrom(raw)
    const first = messages.find((m) => m.role === 'user')
    out.push({
      id,
      title: first?.content.slice(0, 80) ?? '(empty session)',
      updatedAt: raw[raw.length - 1]?.ts ?? '',
      root: '',
      messageCount: messages.length,
    })
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
