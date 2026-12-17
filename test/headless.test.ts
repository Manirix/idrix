import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { runHeadless } from '../src/core/headless.js'
import { configSchema } from '../src/core/config.js'
import { MockLanguageModel } from './mock-provider.js'

const baseConfig = configSchema.parse({})

describe('headless mode (HL-1, CORE-4, PERM-7)', () => {
  it('prints the final answer and exits 0', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-headless-'))
    try {
      const model = new MockLanguageModel([{ type: 'text', text: '42' }])
      const result = await runHeadless({
        prompt: 'what is the answer?',
        root,
        config: baseConfig,
        model,
        persist: false,
      })

      expect(result.exitCode).toBe(0)
      expect(result.text).toBe('42')
      expect(result.error).toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('completes the hello.ts task when the config explicitly allows the tools', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-headless-'))
    try {
      const config = configSchema.parse({
        permissions: {
          allow: ['write_file(hello.ts)', 'bash(node hello.ts)'],
        },
      })
      const model = new MockLanguageModel([
        {
          type: 'tool',
          toolName: 'write_file',
          input: { path: 'hello.ts', content: 'console.log("hi")\n' },
        },
        { type: 'tool', toolName: 'bash', input: { command: 'node hello.ts' } },
        { type: 'text', text: 'Created hello.ts and ran it.' },
      ])

      const result = await runHeadless({
        prompt: 'Create hello.ts that prints hi and run it',
        root,
        config,
        model,
        persist: false,
      })

      expect(result.exitCode).toBe(0)
      expect(result.error).toBeUndefined()
      expect(result.text).toBe('Created hello.ts and ran it.')
      expect(readFileSync(join(root, 'hello.ts'), 'utf8')).toBe('console.log("hi")\n')

      const bash = result.agent?.outcomes.find((o) => o.toolName === 'bash')
      expect(bash?.result.type).toBe('text')
      const bashText = bash?.result.type === 'text' ? bash.result.text : ''
      expect(bashText).toContain('hi')
      expect(bashText).toContain('exit code 0')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 30_000)

  it('never hangs on an approval prompt: denies it and exits non-zero', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-headless-'))
    try {
      const model = new MockLanguageModel([
        { type: 'tool', toolName: 'write_file', input: { path: 'x.txt', content: 'x' } },
        { type: 'text', text: 'I need permission to write x.txt.' },
      ])

      const result = await runHeadless({
        prompt: 'write x.txt',
        root,
        config: baseConfig,
        model,
        persist: false,
      })

      expect(result.exitCode).toBe(1)
      expect(result.error).toMatch(/no interactive approval/i)
      expect(result.text).toBe('I need permission to write x.txt.')
      expect(result.agent?.hadDenial).toBe(true)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('expands @file mentions as untrusted data in the prompt', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-headless-'))
    try {
      writeFileSync(join(root, 'note.txt'), 'project note', 'utf8')
      const model = new MockLanguageModel([{ type: 'text', text: 'Noted.' }])

      const result = await runHeadless({
        prompt: 'summarize @note.txt',
        root,
        config: baseConfig,
        model,
        persist: false,
      })

      expect(result.exitCode).toBe(0)
      const serialized = JSON.stringify(model.calls[0]?.prompt ?? [])
      expect(serialized).toContain('project note')
      expect(serialized).toContain('UNTRUSTED_DATA')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('exits non-zero on abort', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-headless-'))
    try {
      const controller = new AbortController()
      controller.abort()
      const model = new MockLanguageModel([{ type: 'text', text: 'never' }])

      const result = await runHeadless({
        prompt: 'hello',
        root,
        config: baseConfig,
        model,
        signal: controller.signal,
        persist: false,
      })

      expect(result.exitCode).toBe(1)
      expect(result.error).toMatch(/aborted/i)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('exits non-zero with a helpful error when the provider is not configured', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-headless-'))
    try {
      const result = await runHeadless({
        prompt: 'hello',
        root,
        config: baseConfig,
        persist: false,
      })

      expect(result.exitCode).toBe(1)
      expect(result.error).toMatch(/Unknown provider/i)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
