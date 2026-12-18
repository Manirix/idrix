/**
 * Small dependency-free unified diff (HIST-3).
 *
 * Used to show a coloured diff in the permission prompt before a large edit is
 * applied. It is not a general-purpose patch tool; it produces display text
 * (`---`/`+++` headers, `@@` hunks, space/+/- lines).
 */

function splitLines(text: string | undefined): string[] {
  if (text === undefined || text === '') return []
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

type Op = { kind: 'equal' | 'delete' | 'insert'; line: string }

function diffOps(before: string[], after: string[]): Op[] {
  const n = before.length
  const m = after.length

  // Guard against huge quadratic tables (e.g. rewriting a 400 KB file).
  if (n * m > 2_000_000) {
    let prefix = 0
    while (prefix < n && prefix < m && before[prefix] === after[prefix]) prefix++
    let suffix = 0
    while (
      suffix < n - prefix &&
      suffix < m - prefix &&
      before[n - 1 - suffix] === after[m - 1 - suffix]
    ) {
      suffix++
    }
    const ops: Op[] = []
    for (let i = 0; i < prefix; i++) ops.push({ kind: 'equal', line: before[i]! })
    for (let i = prefix; i < n - suffix; i++) ops.push({ kind: 'delete', line: before[i]! })
    for (let i = prefix; i < m - suffix; i++) ops.push({ kind: 'insert', line: after[i]! })
    for (let i = n - suffix; i < n; i++) ops.push({ kind: 'equal', line: before[i]! })
    return ops
  }

  // LCS lengths: lcs[i][j] = LCS of before[i..] and after[j..].
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    const row = lcs[i]!
    const next = lcs[i + 1]!
    for (let j = m - 1; j >= 0; j--) {
      row[j] = before[i] === after[j] ? next[j + 1]! + 1 : Math.max(next[j]!, row[j + 1]!)
    }
  }

  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      ops.push({ kind: 'equal', line: before[i]! })
      i++
      j++
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      ops.push({ kind: 'delete', line: before[i]! })
      i++
    } else {
      ops.push({ kind: 'insert', line: after[j]! })
      j++
    }
  }
  while (i < n) ops.push({ kind: 'delete', line: before[i++]! })
  while (j < m) ops.push({ kind: 'insert', line: after[j++]! })
  return ops
}

function formatRange(start: number, count: number): string {
  // Unified diff convention: an empty range uses the line before the hunk.
  if (count === 0) return `${start},0`
  if (count === 1) return `${start + 1}`
  return `${start + 1},${count}`
}

export interface UnifiedDiffOptions {
  /** Lines of context around each change. Default 3. */
  context?: number
}

/**
 * Produce a unified diff for a file change.
 * `before` is undefined for a new file.
 */
export function unifiedDiff(
  filePath: string,
  before: string | undefined,
  after: string | undefined,
  options: UnifiedDiffOptions = {},
): string {
  const context = options.context ?? 3
  const a = splitLines(before)
  const b = splitLines(after)
  const ops = diffOps(a, b)

  const changed = ops.map((op, idx) => (op.kind === 'equal' ? -1 : idx)).filter((i) => i >= 0)
  const header = [
    before === undefined ? '--- /dev/null' : `--- a/${filePath}`,
    after === undefined ? '+++ /dev/null' : `+++ b/${filePath}`,
  ]

  if (changed.length === 0) return `${header.join('\n')}\n`

  // Group changes into hunks with context.
  const ranges: Array<{ start: number; end: number }> = []
  for (const idx of changed) {
    const start = Math.max(0, idx - context)
    const end = Math.min(ops.length - 1, idx + context)
    const last = ranges[ranges.length - 1]
    if (last && start <= last.end + 1) {
      last.end = Math.max(last.end, end)
    } else {
      ranges.push({ start, end })
    }
  }

  // Track line numbers in old/new file at each op index.
  const oldAt: number[] = new Array(ops.length + 1).fill(0)
  const newAt: number[] = new Array(ops.length + 1).fill(0)
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!
    oldAt[i + 1] = oldAt[i]! + (op.kind === 'insert' ? 0 : 1)
    newAt[i + 1] = newAt[i]! + (op.kind === 'delete' ? 0 : 1)
  }

  const out: string[] = [...header]
  for (const range of ranges) {
    const slice = ops.slice(range.start, range.end + 1)
    const oldCount = slice.filter((op) => op.kind !== 'insert').length
    const newCount = slice.filter((op) => op.kind !== 'delete').length
    const oldStart = oldCount === 0 ? oldAt[range.start]! - 1 : oldAt[range.start]!
    const newStart = newCount === 0 ? newAt[range.start]! - 1 : newAt[range.start]!
    out.push(`@@ -${formatRange(oldStart, oldCount)} +${formatRange(newStart, newCount)} @@`)
    for (const op of slice) {
      if (op.kind === 'equal') out.push(` ${op.line}`)
      else if (op.kind === 'delete') out.push(`-${op.line}`)
      else out.push(`+${op.line}`)
    }
  }

  return `${out.join('\n')}\n`
}

/** Count added and removed lines in a unified diff. */
export function diffStats(diff: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue
    if (line.startsWith('+')) added++
    else if (line.startsWith('-')) removed++
  }
  return { added, removed }
}
