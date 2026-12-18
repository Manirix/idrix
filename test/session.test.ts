import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  FileCheckpointStore,
  listProjectCheckpoints,
  undoLatestCheckpoint,
} from '../src/core/checkpoints.js'
import { Session, listSessions } from '../src/core/session.js'
import { loadTodoState, type TodoItem } from '../src/core/todo.js'

describe('FileCheckpointStore', () => {
  let root: string
  let store: FileCheckpointStore

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'idrix-ckpt-'))
    store = new FileCheckpointStore(root, 'session-1')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('records the previous content of a file', () => {
    const file = join(root, 'a.txt')
    writeFileSync(file, 'original', 'utf8')
    const cp = store.snapshot(file)
    expect(cp.didNotExist).toBe(false)
    expect(cp.previousContent).toBe('original')
  })

  it('records that a file did not exist', () => {
    const cp = store.snapshot(join(root, 'new.txt'))
    expect(cp.didNotExist).toBe(true)
    expect(cp.previousContent).toBeUndefined()
  })

  it('restores the previous content', () => {
    const file = join(root, 'a.txt')
    writeFileSync(file, 'original', 'utf8')
    const cp = store.snapshot(file)
    writeFileSync(file, 'changed', 'utf8')
    expect(store.restore(cp)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('original')
  })

  it('removes a file that did not exist before, restoring the old state', () => {
    const file = join(root, 'new.txt')
    const cp = store.snapshot(file)
    writeFileSync(file, 'created', 'utf8')
    expect(existsSync(file)).toBe(true)
    expect(store.restore(cp)).toBe(true)
    expect(existsSync(file)).toBe(false)
  })

  it('survives a process restart: checkpoints are on disk', () => {
    const file = join(root, 'a.txt')
    writeFileSync(file, 'original', 'utf8')
    store.snapshot(file)

    // A brand-new store, as if the process restarted.
    const reopened = new FileCheckpointStore(root, 'session-1')
    const all = reopened.list('session-1')
    expect(all).toHaveLength(1)
    expect(all[0]?.previousContent).toBe('original')
  })

  it('lists checkpoints oldest first', () => {
    const a = join(root, 'a.txt')
    const b = join(root, 'b.txt')
    writeFileSync(a, 'a', 'utf8')
    writeFileSync(b, 'b', 'utf8')
    store.snapshot(a)
    store.snapshot(b)
    const all = store.list('session-1')
    expect(all).toHaveLength(2)
    expect(all[0]?.filePath).toBe(a)
    expect(all[1]?.filePath).toBe(b)
  })

  it('returns undefined for the latest checkpoint of an empty session', () => {
    expect(store.latest('never-used')).toBeUndefined()
  })

  it('undoes the latest change across sessions after a process restart (HIST-2)', () => {
    const file = join(root, 'a.txt')
    writeFileSync(file, 'original', 'utf8')
    store.snapshot(file)
    writeFileSync(file, 'changed', 'utf8')

    // Simulate a brand-new process: no store instance, new session id.
    const freshStore = new FileCheckpointStore(root, 'another-session')
    freshStore.snapshot(join(root, 'other.txt'))
    writeFileSync(join(root, 'other.txt'), 'new', 'utf8')
    writeFileSync(file, 'changed-again', 'utf8')

    // Newest checkpoint first: other.txt is newest, then a.txt.
    expect(listProjectCheckpoints(root).length).toBe(2)
    const first = undoLatestCheckpoint(root)
    expect(first?.filePath).toBe(join(root, 'other.txt'))
    expect(existsSync(join(root, 'other.txt'))).toBe(false)

    // Second /undo walks further back to a.txt, across sessions.
    const second = undoLatestCheckpoint(root)
    expect(second?.filePath).toBe(file)
    expect(readFileSync(file, 'utf8')).toBe('original')
    expect(undoLatestCheckpoint(root)).toBeUndefined()
  })

  it('restores atomically through writeFileAtomic', () => {
    const file = join(root, 'a.txt')
    writeFileSync(file, 'original', 'utf8')
    const cp = store.snapshot(file)
    writeFileSync(file, 'changed', 'utf8')
    expect(store.restore(cp)).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('original')
  })
})

describe('Session history, rewind and compact (HIST-1, SESS-1, SESS-2)', () => {
  let home: string
  let previousHome: string | undefined

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'idrix-sessions-'))
    previousHome = process.env.IDRIX_HOME
    process.env.IDRIX_HOME = home
  })

  afterEach(() => {
    if (previousHome === undefined) delete process.env.IDRIX_HOME
    else process.env.IDRIX_HOME = previousHome
    rmSync(home, { recursive: true, force: true })
  })

  it('saves messages and restores todo state from the JSONL log', () => {
    const session = Session.create('/project', 'Plan the work')
    session.append({ role: 'user', content: 'Plan the work' })
    const todos: TodoItem[] = [
      { content: 'Read the code', status: 'completed' },
      { content: 'Write tests', status: 'in_progress' },
    ]
    session.append({
      role: 'tool',
      content: '{"items":[]}',
      tool: 'todo',
      meta: { kind: 'todo', items: todos },
    })
    session.append({ role: 'assistant', content: 'Here is the plan.' })

    const loaded = Session.load(session.id)
    expect(loaded.id).toBe(session.id)
    expect(loaded.messages().map((m) => m.content)).toEqual([
      'Plan the work',
      '{"items":[]}',
      'Here is the plan.',
    ])
    expect(loadTodoState(loaded.rawMessages())).toEqual(todos)
    expect(listSessions()[0]?.id).toBe(session.id)
  })

  it('rejects session ids that could escape the sessions directory', () => {
    expect(() => Session.load('../outside')).toThrow(/invalid session id/i)
    expect(() => Session.load('a/b')).toThrow(/invalid session id/i)
    expect(() => Session.load('..')).toThrow(/invalid session id/i)
  })

  it('redacts secrets in message metadata as well as content', () => {
    const session = Session.create('/project', 'secret')
    session.append({
      role: 'user',
      content: 'token = "supersecretvalue123"',
      meta: {
        kind: 'todo',
        items: [{ content: 'token = "supersecretvalue123"', status: 'pending' }],
      },
    })
    const raw = readFileSync(join(home, 'sessions', `${session.id}.jsonl`), 'utf8')
    expect(raw).not.toContain('supersecretvalue123')
    expect(raw).toContain('[REDACTED]')
  })

  it('rewinds the last user turn append-only and keeps earlier turns', () => {
    const session = Session.create('/project', 'first')
    session.append({ role: 'user', content: 'first' })
    session.append({ role: 'assistant', content: 'answer one' })
    session.append({ role: 'user', content: 'second' })
    session.append({ role: 'assistant', content: 'answer two' })

    const result = session.rewindConversation()
    expect(result).toEqual({ removed: 2, kept: 2 })
    expect(session.messages().map((m) => m.content)).toEqual(['first', 'answer one'])
    // The log still contains every original record plus the rewind marker.
    expect(session.rawMessages().length).toBe(5)
    expect(
      Session.load(session.id)
        .messages()
        .map((m) => m.content),
    ).toEqual(['first', 'answer one'])
  })

  it('compacts older turns into a summary and keeps recent turns verbatim', () => {
    const session = Session.create('/project', 'task')
    for (let i = 1; i <= 4; i++) {
      session.append({ role: 'user', content: `request ${i}` })
      session.append({ role: 'assistant', content: `response ${i}` })
    }

    const result = session.compact('auth', 2)
    expect(result.removedCount).toBe(6)
    expect(result.keptCount).toBe(2)
    expect(result.summary).toContain('focus: auth')
    expect(result.summary).toContain('request 1')
    expect(result.summary).toContain('response 3')

    const active = session.messages()
    expect(active[0]?.role).toBe('system')
    expect(active[0]?.content).toContain('Conversation summary')
    expect(active.slice(1).map((m) => m.content)).toEqual(['request 4', 'response 4'])

    // Reloading applies the compaction marker too.
    const reloaded = Session.load(session.id)
    expect(reloaded.messages()[0]?.content).toContain('focus: auth')
    expect(
      reloaded
        .messages()
        .slice(1)
        .map((m) => m.content),
    ).toEqual(['request 4', 'response 4'])
  })

  it('does nothing when there is nothing old enough to compact', () => {
    const session = Session.create('/project', 'short')
    session.append({ role: 'user', content: 'only one' })
    const result = session.compact(undefined, 4)
    expect(result.removedCount).toBe(0)
    expect(result.summary).toBe('')
    expect(session.messages().map((m) => m.content)).toEqual(['only one'])
  })
})
