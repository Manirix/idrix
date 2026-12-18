import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'

import { writeFileAtomic } from './atomic.js'

/**
 * File checkpoints (HIST-2, SESS-1).
 *
 * Before Idrix edits a file, the previous content is stored on disk. `/undo`
 * restores the most recent checkpoint across the project; `/history` lists
 * them. Checkpoints survive a process restart because they live on disk under
 * `.idrix/history/<sessionId>/`.
 *
 * A consumed checkpoint (after `/undo`) has its `.snap` file removed so a
 * second `/undo` walks further back instead of restoring the same state again.
 */

export interface Checkpoint {
  id: string
  sessionId: string
  /** Absolute path of the file that was snapshotted. */
  filePath: string
  /** True when the file did not exist before the edit. */
  didNotExist: boolean
  /** Previous content (undefined when the file did not exist). */
  previousContent?: string
  /** When the checkpoint was taken. */
  timestamp: number
}

export interface CheckpointStore {
  /** Save the current state of a file. */
  snapshot(filePath: string): Checkpoint
  /** All checkpoints for a session, oldest first. */
  list(sessionId: string): Checkpoint[]
  /** The most recent checkpoint for a session, or undefined. */
  latest(sessionId: string): Checkpoint | undefined
  /** Restore a checkpoint. Returns true when the file was restored. */
  restore(checkpoint: Checkpoint): boolean
}

interface StoredCheckpoint {
  id: string
  sessionId?: string
  filePath: string
  didNotExist: boolean
  previousContent: string | null
  timestamp: number
}

function encodePath(filePath: string): string {
  return filePath.replace(/[:/\\]/g, '_')
}

export function historyRoot(root: string): string {
  return join(root, '.idrix', 'history')
}

export function snapshotPath(root: string, checkpoint: Checkpoint): string {
  return join(historyRoot(root), checkpoint.sessionId, `${checkpoint.id}.snap`)
}

function parseCheckpoint(raw: string, fallbackSessionId: string): Checkpoint | undefined {
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCheckpoint>
    if (
      typeof parsed.id !== 'string' ||
      typeof parsed.filePath !== 'string' ||
      typeof parsed.timestamp !== 'number'
    ) {
      return undefined
    }
    return {
      id: parsed.id,
      sessionId:
        typeof parsed.sessionId === 'string' && parsed.sessionId !== ''
          ? parsed.sessionId
          : fallbackSessionId,
      filePath: parsed.filePath,
      didNotExist: parsed.didNotExist === true,
      ...(parsed.previousContent != null ? { previousContent: parsed.previousContent } : {}),
      timestamp: parsed.timestamp,
    }
  } catch {
    return undefined
  }
}

/** Restore a checkpoint's file state on disk (history file is untouched). */
export function restoreCheckpoint(checkpoint: Checkpoint): boolean {
  if (checkpoint.didNotExist) {
    // The file did not exist before → remove it to restore the old state.
    if (existsSync(checkpoint.filePath)) {
      unlinkSync(checkpoint.filePath)
    }
    return true
  }
  if (checkpoint.previousContent === undefined) return false
  // Atomic write so Ctrl+C during undo never leaves a half-written file.
  writeFileAtomic(checkpoint.filePath, checkpoint.previousContent, 'utf8')
  return true
}

/** Remove a consumed checkpoint snapshot. */
export function consumeCheckpoint(root: string, checkpoint: Checkpoint): void {
  const path = snapshotPath(root, checkpoint)
  if (existsSync(path)) {
    try {
      unlinkSync(path)
    } catch {
      /* best effort */
    }
  }
}

/** A checkpoint store backed by the filesystem, living under <root>/.idrix/history. */
export class FileCheckpointStore implements CheckpointStore {
  private lastTimestamp = 0

  constructor(
    private readonly root: string,
    private readonly sessionId: string,
  ) {}

  private get sessionDir(): string {
    return join(historyRoot(this.root), this.sessionId)
  }

  snapshot(filePath: string): Checkpoint {
    if (!existsSync(this.sessionDir)) {
      mkdirSync(this.sessionDir, { recursive: true })
    }

    const existed = existsSync(filePath)
    const previousContent = existed ? readFileSync(filePath, 'utf8') : undefined
    const timestamp = Math.max(Date.now(), this.lastTimestamp + 1)
    this.lastTimestamp = timestamp

    const id = `${this.nextIndex()}-${encodePath(filePath)}`
    const path = join(this.sessionDir, `${id}.snap`)

    const payload = JSON.stringify({
      id,
      sessionId: this.sessionId,
      filePath,
      didNotExist: !existed,
      previousContent: previousContent ?? null,
      timestamp,
    })

    // Write atomically so a crash cannot corrupt the history.
    writeFileAtomic(path, payload, 'utf8')

    return {
      id,
      sessionId: this.sessionId,
      filePath,
      didNotExist: !existed,
      ...(previousContent !== undefined ? { previousContent } : {}),
      timestamp,
    }
  }

  list(sessionId: string): Checkpoint[] {
    const dir = join(historyRoot(this.root), sessionId)
    if (!existsSync(dir)) return []
    const out: Checkpoint[] = []
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.snap')) continue
      try {
        const parsed = parseCheckpoint(readFileSync(join(dir, name), 'utf8'), sessionId)
        if (parsed) out.push(parsed)
      } catch {
        // Skip unreadable checkpoints rather than failing the session.
      }
    }
    return out.sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id))
  }

  latest(sessionId: string): Checkpoint | undefined {
    const all = this.list(sessionId)
    return all[all.length - 1]
  }

  restore(checkpoint: Checkpoint): boolean {
    return restoreCheckpoint(checkpoint)
  }

  private nextIndex(): number {
    if (!existsSync(this.sessionDir)) return 1
    const indices = readdirSync(this.sessionDir)
      .filter((n) => n.endsWith('.snap'))
      .map((n) => Number.parseInt(n.split('-')[0] ?? '0', 10))
      .filter((n) => Number.isFinite(n))
    return indices.length === 0 ? 1 : Math.max(...indices) + 1
  }

  /** A short, human-readable description of a checkpoint. */
  describe(checkpoint: Checkpoint): string {
    const rel = relative(this.root, checkpoint.filePath)
    return checkpoint.didNotExist ? `created ${rel}` : `modified ${rel}`
  }
}

/** All checkpoints for a project across every session, newest first. */
export function listProjectCheckpoints(root: string): Checkpoint[] {
  const rootDir = historyRoot(root)
  if (!existsSync(rootDir)) return []
  const out: Checkpoint[] = []
  let sessionDirs: string[]
  try {
    sessionDirs = readdirSync(rootDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return []
  }
  for (const sessionId of sessionDirs) {
    const dir = join(rootDir, sessionId)
    let files: string[]
    try {
      files = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of files) {
      if (!name.endsWith('.snap')) continue
      try {
        const parsed = parseCheckpoint(readFileSync(join(dir, name), 'utf8'), sessionId)
        if (parsed) out.push(parsed)
      } catch {
        // Skip unreadable snapshots.
      }
    }
  }
  return out.sort(
    (a, b) => b.timestamp - a.timestamp || b.sessionId.localeCompare(a.sessionId) || b.id.localeCompare(a.id),
  )
}

/**
 * Restore the most recent checkpoint in the project (works from a fresh
 * process, even before any new session exists) and consume it.
 */
export function undoLatestCheckpoint(root: string): Checkpoint | undefined {
  for (const checkpoint of listProjectCheckpoints(root)) {
    if (restoreCheckpoint(checkpoint)) {
      consumeCheckpoint(root, checkpoint)
      return checkpoint
    }
  }
  return undefined
}

/** Human-readable path relative to root, forward slashes. */
export function describeCheckpoint(root: string, checkpoint: Checkpoint): string {
  const rel = relative(root, checkpoint.filePath).split('\\').join('/')
  return checkpoint.didNotExist ? `created ${rel}` : `modified ${rel}`
}
