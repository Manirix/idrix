import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeFileAtomic } from './atomic.js'
import { projectDir } from './config.js'

/**
 * Project settings persistence (MODE-3, CFG-1).
 *
 * Writes permission rules into `<root>/.idrix/settings.json` without touching
 * any other settings the file already contains, using an atomic write so a
 * crash cannot corrupt the file.
 */

export type PermissionBucket = 'allow' | 'ask' | 'deny'

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export interface AddRuleResult {
  path: string
  added: boolean
  rule: string
}

export function addProjectPermissionRule(
  root: string,
  bucket: PermissionBucket,
  rule: string,
): AddRuleResult {
  const dir = projectDir(root)
  const path = join(dir, 'settings.json')

  let data: Record<string, unknown> = {}
  if (existsSync(path)) {
    const raw = readFileSync(path, 'utf8')
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (err) {
      throw new Error(
        `Idrix: could not parse ${path}: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
    if (!isPlainObject(parsed)) {
      throw new Error(`Idrix: ${path} must contain a JSON object.`)
    }
    data = parsed
  }

  const permissions: Record<string, unknown> = isPlainObject(data.permissions)
    ? { ...data.permissions }
    : {}

  const bucketRaw = permissions[bucket]
  const list: string[] = Array.isArray(bucketRaw)
    ? bucketRaw.filter((v): v is string => typeof v === 'string')
    : []

  const added = !list.includes(rule)
  if (added) list.push(rule)

  // Preserve the other rule buckets as well, creating empty arrays when absent
  // so the persisted file stays predictable and valid.
  for (const key of ['allow', 'ask', 'deny'] as const) {
    if (key === bucket) continue
    const existing = permissions[key]
    if (!Array.isArray(existing)) permissions[key] = []
  }
  permissions[bucket] = list
  data = { ...data, permissions }

  writeFileAtomic(path, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  return { path, added, rule }
}
