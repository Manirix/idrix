import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { loadConfig } from '../src/core/config.js'
import { addProjectPermissionRule } from '../src/core/settings.js'

describe('project settings persistence (MODE-3)', () => {
  let root: string
  let home: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'idrix-settings-'))
    home = mkdtempSync(join(tmpdir(), 'idrix-home-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  })

  it('writes an allow rule into .idrix/settings.json and reloads it', () => {
    const result = addProjectPermissionRule(root, 'allow', 'bash(npm *)')
    expect(result.added).toBe(true)
    expect(result.path).toBe(join(root, '.idrix', 'settings.json'))

    const raw = JSON.parse(readFileSync(result.path, 'utf8')) as {
      permissions: { allow: string[] }
    }
    expect(raw.permissions.allow).toEqual(['bash(npm *)'])

    const cfg = loadConfig(root, { globalDir: home })
    expect(cfg.permissions.allow).toContain('bash(npm *)')
  })

  it('does not duplicate an existing rule', () => {
    addProjectPermissionRule(root, 'allow', 'bash(npm *)')
    const second = addProjectPermissionRule(root, 'allow', 'bash(npm *)')
    expect(second.added).toBe(false)
    const raw = JSON.parse(readFileSync(second.path, 'utf8')) as {
      permissions: { allow: string[] }
    }
    expect(raw.permissions.allow).toEqual(['bash(npm *)'])
  })

  it('preserves other settings when adding a rule', () => {
    mkdirSync(join(root, '.idrix'), { recursive: true })
    writeFileSync(
      join(root, '.idrix', 'settings.json'),
      JSON.stringify(
        {
          gates: 'strict',
          permissions: { allow: ['read_file'], deny: ['bash(rm -rf *)'] },
          custom: { keep: true },
        },
        null,
        2,
      ),
      'utf8',
    )

    addProjectPermissionRule(root, 'allow', 'bash(npm *)')
    const raw = JSON.parse(readFileSync(join(root, '.idrix', 'settings.json'), 'utf8')) as {
      gates: string
      custom: { keep: boolean }
      permissions: { allow: string[]; deny: string[]; ask: string[] }
    }
    expect(raw.gates).toBe('strict')
    expect(raw.custom).toEqual({ keep: true })
    expect(raw.permissions.allow).toEqual(['read_file', 'bash(npm *)'])
    expect(raw.permissions.deny).toEqual(['bash(rm -rf *)'])
    expect(raw.permissions.ask).toEqual([])
  })

  it('throws a clear error when the existing settings file is invalid', () => {
    mkdirSync(join(root, '.idrix'), { recursive: true })
    writeFileSync(join(root, '.idrix', 'settings.json'), '{ nope', 'utf8')
    expect(() => addProjectPermissionRule(root, 'allow', 'bash(npm *)')).toThrow(/could not parse/)
  })
})
