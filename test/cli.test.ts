import { describe, expect, it, vi } from 'vitest'

import { main, parseArgs } from '../src/cli.js'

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
    } finally {
      stdout.mockRestore()
    }
  })
})
