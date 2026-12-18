import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { main, parseArgs } from '../src/cli.js'
import { FileCheckpointStore } from '../src/core/checkpoints.js'

const originalCwd = process.cwd()
const tempDirs: string[] = []

afterEach(() => {
  process.chdir(originalCwd)
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('CLI argument parsing', () => {
  it('parses -p "prompt"', () => {
    expect(parseArgs(['-p', 'fix the tests'])).toMatchObject({
      headlessRequested: true,
      headlessPrompt: 'fix the tests',
      showVersion: false,
      showHelp: false,
    })
  })

  it('parses --print=prompt', () => {
    expect(parseArgs(['--print=hello'])).toMatchObject({
      headlessRequested: true,
      headlessPrompt: 'hello',
    })
  })

  it('accepts a prompt that starts with a dash after -p', () => {
    expect(parseArgs(['-p', '--version'])).toMatchObject({
      headlessRequested: true,
      headlessPrompt: '--version',
    })
  })

  it('flags -p without a prompt instead of falling back to the TUI (PERM-7)', async () => {
    const parsed = parseArgs(['-p'])
    expect(parsed.headlessRequested).toBe(true)
    expect(parsed.headlessPrompt).toBeUndefined()

    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    try {
      expect(await main(['-p'])).toBe(1)
      expect(stderr).toHaveBeenCalled()
      expect(String(stderr.mock.calls[0]?.[0])).toMatch(/requires a non-empty prompt/i)
    } finally {
      stderr.mockRestore()
    }
  })

  it('rejects an empty prompt in headless mode', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    try {
      expect(await main(['-p', '   '])).toBe(1)
      expect(String(stderr.mock.calls[0]?.[0])).toMatch(/requires a non-empty prompt/i)
    } finally {
      stderr.mockRestore()
    }
  })

  it('prints the version without loading the TUI', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    try {
      expect(await main(['--version'])).toBe(0)
      expect(String(stdout.mock.calls[0]?.[0])).toMatch(/^idrix \d+\.\d+\.\d+\n$/)
    } finally {
      stdout.mockRestore()
    }
  })

  it('prints help', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    try {
      expect(await main(['--help'])).toBe(0)
      expect(String(stdout.mock.calls[0]?.[0])).toContain('Usage:')
      expect(String(stdout.mock.calls[0]?.[0])).toContain('idrix undo')
    } finally {
      stdout.mockRestore()
    }
  })

  it('parses undo, history and resume subcommands', () => {
    expect(parseArgs(['undo'])).toMatchObject({ command: 'undo', headlessRequested: false })
    expect(parseArgs(['history'])).toMatchObject({ command: 'history' })
    expect(parseArgs(['resume'])).toMatchObject({ command: 'resume' })
    expect(parseArgs(['resume', 'last'])).toMatchObject({
      command: 'resume',
      resumeTarget: 'last',
    })
    // A bare prompt is still headless.
    expect(parseArgs(['fix the bug'])).toMatchObject({
      headlessRequested: true,
      headlessPrompt: 'fix the bug',
    })
  })

  it('undoes the last checkpoint through `idrix undo` and lists it through `idrix history`', async () => {
    const root = mkdtempSync(join(tmpdir(), 'idrix-cli-undo-'))
    tempDirs.push(root)
    const file = join(root, 'note.txt')
    writeFileSync(file, 'original', 'utf8')
    new FileCheckpointStore(root, 'sess-1').snapshot(file)
    writeFileSync(file, 'changed', 'utf8')

    process.chdir(root)
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
    try {
      expect(await main(['history'])).toBe(0)
      const historyOut = out.mock.calls.map((c) => String(c[0])).join('')
      expect(historyOut).toContain('modified note.txt')

      out.mockClear()
      expect(await main(['undo'])).toBe(0)
      const undoOut = out.mock.calls.map((c) => String(c[0])).join('')
      expect(undoOut).toContain('Restored')
      expect(readFileSync(file, 'utf8')).toBe('original')

      out.mockClear()
      expect(await main(['undo'])).toBe(1)
      expect(err).toHaveBeenCalled()
    } finally {
      out.mockRestore()
      err.mockRestore()
    }
  })
})
