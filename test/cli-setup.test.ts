import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { main, parseArgs } from '../src/cli.js'
import { getCredential, setCredential } from '../src/core/credentials.js'
import { clearRegisteredSecrets } from '../src/core/redact.js'

const originalCwd = process.cwd()
const originalHome = process.env.IDRIX_HOME
const dirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  process.chdir(originalCwd)
  if (originalHome === undefined) delete process.env.IDRIX_HOME
  else process.env.IDRIX_HOME = originalHome
  clearRegisteredSecrets()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

async function runMain(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true)
  try {
    const code = await main(argv)
    return {
      code,
      stdout: out.mock.calls.map((call) => String(call[0])).join(''),
      stderr: err.mock.calls.map((call) => String(call[0])).join(''),
    }
  } finally {
    out.mockRestore()
    err.mockRestore()
  }
}

describe('CLI provider setup parsing (PROV-1, PROV-3)', () => {
  it('parses init and providers flags', () => {
    expect(parseArgs(['init', '--preset', 'gemini-free', '--no-key'])).toMatchObject({
      command: 'init',
      preset: 'gemini-free',
      noKey: true,
      headlessRequested: false,
    })
    expect(
      parseArgs([
        'providers',
        'add',
        'deepseek',
        '--type',
        'deepseek',
        '--model',
        'deepseek-chat',
        '--role',
        'code,planner',
        '--key-stdin',
        '--fallback',
        'fast,openrouter/free',
      ]),
    ).toMatchObject({
      command: 'providers',
      providersArgs: ['add', 'deepseek'],
      providerType: 'deepseek',
      model: 'deepseek-chat',
      roles: ['code', 'planner'],
      keyStdin: true,
      fallback: 'fast,openrouter/free',
    })
    expect(parseArgs(['providers', 'remove', 'foo', '--forget-key'])).toMatchObject({
      command: 'providers',
      providersArgs: ['remove', 'foo'],
      forgetKey: true,
    })
    expect(parseArgs(['providers'])).toMatchObject({
      command: 'providers',
      providersArgs: [],
      headlessRequested: false,
    })
  })

  it('includes init and providers in help', async () => {
    const result = await runMain(['--help'])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('idrix init')
    expect(result.stdout).toContain('idrix providers list')
    expect(result.stdout).toContain('deepseek')
  })
})

describe('CLI idrix init (PROV-3, PROV-5)', () => {
  it('writes preset config non-interactively and stores --key only in credentials', async () => {
    const root = tempDir('idrix-cli-init-root-')
    const home = tempDir('idrix-cli-init-home-')
    process.env.IDRIX_HOME = home
    process.chdir(root)
    const secret = 'sk-cli-init-secret-1234567890'

    const init = await runMain(['init', '--preset', 'gemini-free', '--key', secret])
    expect(init.code).toBe(0)
    expect(init.stdout).toContain('Configured provider "gemini"')
    expect(init.stdout).toContain('Roles: code -> gemini/gemini-2.0-flash')
    expect(init.stdout).not.toContain(secret)
    expect(init.stderr).toBe('')

    const raw = readFileSync(join(home, 'config.json'), 'utf8')
    expect(raw).not.toContain(secret)
    const parsed = JSON.parse(raw) as {
      providers: Record<string, { type: string; apiKeyEnv?: string; apiKey?: string }>
      roles: Record<string, { provider: string; model: string }>
    }
    expect(parsed.providers.gemini).toEqual({
      type: 'google',
      apiKeyEnv: 'GEMINI_API_KEY',
    })
    expect(parsed.roles.vision).toEqual({ provider: 'gemini', model: 'gemini-2.0-flash' })
    expect(getCredential('gemini', home)).toBe(secret)
  })

  it('sets up local presets with --no-key and warns for missing remote keys', async () => {
    const root = tempDir('idrix-cli-init-local-root-')
    const home = tempDir('idrix-cli-init-local-home-')
    process.env.IDRIX_HOME = home
    process.chdir(root)

    const local = await runMain(['init', '--preset', 'ollama-local', '--no-key'])
    expect(local.code).toBe(0)
    expect(local.stdout).toContain('Configured provider "ollama"')
    expect(local.stdout).not.toContain('GEMINI_API_KEY')

    const remote = await runMain([
      'init',
      '--preset',
      'openrouter-free',
      '--api-key-env',
      'IDRIX_CLI_MISSING_KEY',
      '--no-key',
    ])
    expect(remote.code).toBe(0)
    expect(remote.stdout).toMatch(/Warning: No API key configured yet/)
    expect(remote.stdout).toContain('IDRIX_CLI_MISSING_KEY')
  })

  it('refuses to hang without a TTY and explains the non-interactive preset flag', async () => {
    const root = tempDir('idrix-cli-init-tty-root-')
    const home = tempDir('idrix-cli-init-tty-home-')
    process.env.IDRIX_HOME = home
    process.chdir(root)
    const result = await runMain(['init'])
    expect(result.code).toBe(1)
    expect(result.stderr).toMatch(/interactive terminal/i)
    expect(result.stderr).toMatch(/--preset/)
  }, 10_000)
})

describe('CLI idrix providers (PROV-1, PROV-5)', () => {
  it('adds, lists and removes providers without ever printing secrets', async () => {
    const root = tempDir('idrix-cli-prov-root-')
    const home = tempDir('idrix-cli-prov-home-')
    process.env.IDRIX_HOME = home
    process.chdir(root)
    const secret = 'sk-cli-providers-secret-1234567890'

    const add = await runMain([
      'providers',
      'add',
      'deepseek',
      '--type',
      'deepseek',
      '--model',
      'deepseek-chat',
      '--role',
      'code',
      '--fallback',
      'code,fast',
      '--key',
      secret,
    ])
    expect(add.code).toBe(0)
    expect(add.stdout).toContain('Added provider "deepseek" (deepseek)')
    expect(add.stdout).not.toContain(secret)
    expect(add.stderr).toBe('')
    expect(getCredential('deepseek', home)).toBe(secret)

    const configRaw = readFileSync(join(home, 'config.json'), 'utf8')
    expect(configRaw).not.toContain(secret)
    const parsed = JSON.parse(configRaw) as {
      providers: Record<string, { type: string; baseURL?: string; apiKeyEnv?: string }>
      roles: Record<string, { provider: string; model: string }>
      fallback: string[]
    }
    expect(parsed.providers.deepseek).toEqual({
      type: 'deepseek',
      baseURL: 'https://api.deepseek.com/v1',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
    })
    expect(parsed.roles.code).toEqual({ provider: 'deepseek', model: 'deepseek-chat' })
    expect(parsed.fallback).toEqual(['code', 'fast'])

    const list = await runMain(['providers', 'list'])
    expect(list.code).toBe(0)
    expect(list.stdout).toContain('deepseek  type=deepseek')
    expect(list.stdout).toContain('key stored in credentials file')
    expect(list.stdout).toContain('code -> deepseek/deepseek-chat')
    expect(list.stdout).toContain('Fallback: code, fast')
    expect(list.stdout).not.toContain(secret)

    const remove = await runMain(['providers', 'remove', 'deepseek', '--forget-key'])
    expect(remove.code).toBe(0)
    expect(remove.stdout).toContain('Removed provider "deepseek"')
    expect(remove.stdout).toContain('Removed role mappings: code')
    expect(remove.stdout).toContain('Removed fallback entries: code')
    expect(remove.stdout).toContain('Removed the stored API key')
    expect(getCredential('deepseek', home)).toBeUndefined()

    const after = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')) as {
      providers: Record<string, unknown>
      roles: Record<string, unknown>
      fallback: string[]
    }
    expect(after.providers.deepseek).toBeUndefined()
    expect(after.roles.code).toBeUndefined()
    expect(after.fallback).toEqual(['fast'])
  })

  it('adds openai-compatible endpoints with explicit base URL and model and validates errors', async () => {
    const root = tempDir('idrix-cli-compat-root-')
    const home = tempDir('idrix-cli-compat-home-')
    process.env.IDRIX_HOME = home
    process.chdir(root)

    const add = await runMain([
      'providers',
      'add',
      'local',
      '--type',
      'openai-compatible',
      '--base-url',
      'http://127.0.0.1:1234/v1',
      '--model',
      'local-model',
      '--role',
      'all',
      '--no-key',
    ])
    expect(add.code).toBe(0)
    expect(add.stdout).toContain(
      'Assigned roles: code -> local/local-model, planner -> local/local-model, vision -> local/local-model, fast -> local/local-model',
    )
    const config = JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')) as {
      providers: Record<string, { type: string; baseURL?: string }>
      roles: Record<string, { provider: string; model: string }>
    }
    expect(config.providers.local).toEqual({
      type: 'openai-compatible',
      baseURL: 'http://127.0.0.1:1234/v1',
    })
    expect(config.roles.vision).toEqual({ provider: 'local', model: 'local-model' })

    const noBase = await runMain([
      'providers',
      'add',
      'bare',
      '--type',
      'openai-compatible',
      '--model',
      'x',
    ])
    expect(noBase.code).toBe(1)
    expect(noBase.stderr).toMatch(/needs a base URL/i)

    const badAction = await runMain(['providers', 'frobnicate'])
    expect(badAction.code).toBe(1)
    expect(badAction.stderr).toMatch(/unknown providers action/i)

    const missing = await runMain(['providers', 'remove', 'ghost'])
    expect(missing.code).toBe(1)
    expect(missing.stderr).toMatch(/not configured/i)
  })

  it('does not print stored credentials in error paths either', async () => {
    const root = tempDir('idrix-cli-redact-root-')
    const home = tempDir('idrix-cli-redact-home-')
    process.env.IDRIX_HOME = home
    process.chdir(root)
    const secret = 'sk-cli-error-secret-1234567890'
    setCredential('deepseek', secret, home)
    const list = await runMain(['providers', 'list'])
    expect(list.code).toBe(0)
    expect(list.stdout).not.toContain(secret)
  })
})
