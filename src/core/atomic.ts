import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, basename, join } from 'node:path'

/**
 * Atomic file write.
 *
 * Write to a temp file in the *same directory* (so the rename stays on one
 * filesystem and is therefore atomic), then rename over the target.
 *
 * On interruption (Ctrl+C) the target file is either fully old or fully new —
 * never half-written (CORE-3).
 */
export interface AtomicWriteOptions {
  /**
   * Test seam: called after the temp file is fully written and before the
   * atomic rename. Throwing here simulates an interruption (e.g. Ctrl+C) so
   * tests can assert the target stays intact and the temp file is cleaned up.
   */
  beforeRename?: (tmpPath: string) => void
  /** POSIX file mode for the temp file itself (e.g. 0o600 for credentials). */
  mode?: number
}

export function writeFileAtomic(
  target: string,
  content: string,
  encoding: BufferEncoding = 'utf8',
  options?: AtomicWriteOptions,
): void {
  const dir = dirname(target)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  // Same directory as the target so the rename is atomic.
  const tmp = join(dir, `.${basename(target)}.idrix-tmp-${process.pid}-${Date.now()}`)

  try {
    let fd: number | undefined
    try {
      fd = openSync(tmp, 'wx', options?.mode ?? 0o666)
      writeFileSync(fd, content, { encoding })
      // Flush to disk before the rename so a crash cannot leave a truncated file.
      try {
        fsyncSync(fd)
      } catch {
        // fsync is best-effort; not supported on every platform/filesystem.
      }
    } finally {
      if (fd !== undefined) {
        try {
          closeSync(fd)
        } catch {
          /* already closed */
        }
      }
    }

    options?.beforeRename?.(tmp)
    renameSync(tmp, target)
  } catch (err) {
    try {
      if (existsSync(tmp)) unlinkSync(tmp)
    } catch {
      /* best effort cleanup */
    }
    throw err
  }
}
