import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { configSchema, loadConfig, mergeConfig } from '../src/core/config.js'

describe('config schema', () => {
  it('applies defaults for an empty config', () => {
    const parsed = configSchema.parse({})
    expect(parsed.limits.maxStepsPerTurn).toBe(40)
    expect(parsed.fallback).toEqual([])
    expect(parsed.permissions.allow).toEqual([])
  })

  it('rejects an unknown provider type', () => {
    const result = configSchema.safeParse({
      providers: { bad: { type: 'not-a-provider' } },
    })
    expect(result.success).toBe(false)
  })

  it('accepts the provider types from the plan', () => {
    const result = configSchema.safeParse({
      providers: {
        openrouter: { type: 'openrouter', apiKeyEnv: 'OPENROUTER_API_KEY' },
        gemini: { type: 'google', apiKeyEnv: 'GEMINI_API_KEY' },
        deepseek: {
          type: 'openai-compatible',
          baseURL: 'https://api.deepseek.com/v1',
          apiKeyEnv: 'DEEPSEEK_API_KEY',
        },
      },
    })
    expect(result.success).toBe(true)
  })
})

describe('mergeConfig', () => {
  it('lets the override win for scalars', () => {
    expect(mergeConfig({ a: 1, b: 2 }, { b: 3 })).toEqual({ a: 1, b: 3 })
  })

  it('merges nested objects', () => {
    expect(mergeConfig({ limits: { max: 1, min: 0 } }, { limits: { max: 9 } })).toEqual({
      limits: { max: 9, min: 0 },
    })
  })

  it('replaces arrays rather than concatenating them', () => {
    expect(mergeConfig({ list: [1, 2, 3] }, { list: [9] })).toEqual({ list: [9] })
  })

  it('ignores undefined values in the override', () => {
    expect(mergeConfig({ a: 1 }, { a: undefined })).toEqual({ a: 1 })
  })
})

describe('config file loading', () => {
  it('reads project settings and merges them over the defaults', () => {
    const dir = mkdtempSync(join(tmpdir(), 'idrix-cfg-'))
    mkdirSync(join(dir, '.idrix'))
    writeFileSync(
      join(dir, '.idrix', 'settings.json'),
      JSON.stringify({ permissions: { allow: ['read_file'] } }),
      'utf8',
    )

    // Isolate from any real ~/.idrix on the developer machine.
    const home = mkdtempSync(join(tmpdir(), 'idrix-home-'))
    const cfg = loadConfig(dir, { globalDir: home })
    expect(cfg.permissions.allow).toContain('read_file')
    expect(cfg.permissions.mode).toBe('default')
    expect(cfg.gates).toBe('normal')
    rmSync(dir, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  })

  it('layers global config, user settings, project settings and local settings (CFG-1)', () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-cfg-'))
    const home = mkdtempSync(join(tmpdir(), 'idrix-home-'))
    mkdirSync(join(root, '.idrix'), { recursive: true })
    writeFileSync(
      join(home, 'config.json'),
      JSON.stringify({
        gates: 'strict',
        limits: { maxStepsPerTurn: 10 },
        permissions: { allow: ['read_file'], deny: ['bash(rm -rf *)'] },
      }),
      'utf8',
    )
    writeFileSync(
      join(home, 'settings.json'),
      JSON.stringify({
        gates: 'minimal',
        permissions: { allow: ['bash(npm *)'], ask: ['write_file'] },
      }),
      'utf8',
    )
    writeFileSync(
      join(root, '.idrix', 'settings.json'),
      JSON.stringify({
        gates: 'normal',
        permissions: { allow: ['write_file(src/**)'], mode: 'acceptEdits' },
      }),
      'utf8',
    )
    writeFileSync(
      join(root, '.idrix', 'settings.local.json'),
      JSON.stringify({
        gates: 'strict',
        permissions: { mode: 'dontAsk', deny: ['read_file(.env*)'] },
      }),
      'utf8',
    )

    const cfg = loadConfig(root, { globalDir: home })
    // Scalars: later layers win.
    expect(cfg.gates).toBe('strict')
    expect(cfg.permissions.mode).toBe('dontAsk')
    expect(cfg.limits.maxStepsPerTurn).toBe(10)
    // Permission rule arrays are unioned across all layers.
    expect(cfg.permissions.allow).toEqual([
      'read_file',
      'bash(npm *)',
      'write_file(src/**)',
    ])
    expect(cfg.permissions.ask).toEqual(['write_file'])
    expect(cfg.permissions.deny).toEqual(['bash(rm -rf *)', 'read_file(.env*)'])

    rmSync(root, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  })

  it('rejects an invalid permission mode', () => {
    expect(configSchema.safeParse({ permissions: { mode: 'bypass' } }).success).toBe(false)
    expect(configSchema.safeParse({ gates: 'ultra' }).success).toBe(false)
  })

  it('reports a clear error for malformed settings JSON', () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-cfg-'))
    const home = mkdtempSync(join(tmpdir(), 'idrix-home-'))
    mkdirSync(join(root, '.idrix'))
    writeFileSync(join(root, '.idrix', 'settings.json'), '{ broken', 'utf8')
    expect(() => loadConfig(root, { globalDir: home })).toThrow(/could not parse/)
    rmSync(root, { recursive: true, force: true })
    rmSync(home, { recursive: true, force: true })
  })
})
