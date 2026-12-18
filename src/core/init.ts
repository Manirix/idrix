import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'

import { writeFileAtomic } from './atomic.js'

/**
 * `/init` (CORE-7, MEM-1) — create the project memory file.
 *
 * Never overwrites an existing IDRIX.md; returns whether it created the file.
 */
export interface InitMemoryResult {
  path: string
  created: boolean
}

export function memoryTemplate(projectName: string): string {
  return `# Project notes for Idrix

Idrix reads this file at the start of every session. Keep it short and factual.
Do not put secrets or API keys here.

## Project
- Name: ${projectName}
- Stack:

## Commands
- Install:
- Test:
- Build:

## Conventions
- Match the existing code style.

## Do not
-
`
}

export function initProjectMemory(root: string): InitMemoryResult {
  const path = join(root, 'IDRIX.md')
  if (existsSync(path)) return { path, created: false }
  const name = basename(root) || 'project'
  writeFileAtomic(path, memoryTemplate(name), 'utf8')
  return { path, created: true }
}
