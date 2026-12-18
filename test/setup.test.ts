import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { configSchema, loadConfig } from '../src/core/config.js'
import { clearRegisteredSecrets, redactSecrets } from '../src/core/redact.js'
import { credentialsPath, getCredential } from '../src/core/credentials.js'
import {
  addProvider,
  findAnyPreset,
  formatProvidersList,
  initFromPreset,
  removeProvider,
  runInitWizard,
} from '../src/core/setup.js'
import { resolveModelCapabilities } from '../src/providers/capabilities.js'

const dirs: string[] = []
const originalEnv = {
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
}

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  clearRegisteredSecrets()
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('idrix init presets (PROV-1, PROV-3)', () => {
  it('resolves presets by id, type or name', () => {
    expect(findAnyPreset('gemini-free')?.type).toBe('google')
    expect(findAnyPreset('google')?.id).toBe('gemini-free')
    expect(findAnyPreset('gemini')?.type).toBe('google')
    expect(findAnyPreset('deepseek')?.type).toBe('deepseek')
    expect(findAnyPreset('kimi')?.type).toBe('moonshot')
    expect(findAnyPreset('openrouter')?.free).toBe(true)
  })

  it('writes a free provider and all roles to config without storing keys', () => {
    delete process.env.GEMINI_API_KEY
    const home = tempDir('idrix-setup-home-')
    const root = tempDir('idrix-setup-root-')
    const result = initFromPreset({ presetId: 'gemini-free', home })

    expect(result.providerName).toBe('gemini')
    expect(result.type).toBe('google')
    expect(result.model).toBe('gemini-2.0-flash')
    expect(result.assignedRoles).toEqual(['code', 'planner', 'vision', 'fast'])
    expect(result.keyStored).toBe(false)
    expect(result.warnings[0]).toMatch(/GEMINI_API_KEY/)

    const raw = readFileSync(join(home, 'config.json'), 'utf8')
    const parsed = JSON.parse(raw) as {
      providers: Record<string, Record<string, unknown>>
      roles: Record<string, { provider: string; model: string }>
    }
    expect(parsed.providers.gemini).toEqual({
      type: 'google',
      apiKeyEnv: 'GEMINI_API_KEY',
    })
    expect(raw).not.toContain('apiKey"')
    expect(parsed.roles.code).toEqual({ provider: 'gemini', model: 'gemini-2.0-flash' })
    expect(parsed.roles.vision).toEqual({ provider: 'gemini', model: 'gemini-2.0-flash' })

    const effective = loadConfig(root, { globalDir: home })
    expect(effective.roles.planner).toEqual({ provider: 'gemini', model: 'gemini-2.0-flash' })
    expect(resolveModelCapabilities(effective, 'gemini', 'gemini-2.0-flash').vision).toBe(true)
  })

  it('stores a key from init in the 0600 credentials file and never in config or list output', () => {
    const home = tempDir('idrix-setup-key-home-')
    const secret = 'sk-or-setup-secret-1234567890'
    const result = initFromPreset({
      presetId: 'openrouter-free',
      apiKey: secret,
      home,
    })

    expect(result.keyStored).toBe(true)
    expect(result.providerName).toBe('openrouter')
    expect(readFileSync(join(home, 'config.json'), 'utf8')).not.toContain(secret)
    expect(getCredential('openrouter', home)).toBe(secret)
    if (process.platform !== 'win32') {
      expect(statSync(credentialsPath(home)).mode & 0o777).toBe(0o600)
    }
    expect(redactSecrets(`a failure mentioned ${secret}`)).not.toContain(secret)

    const config = configSchema.parse(JSON.parse(readFileSync(join(home, 'config.json'), 'utf8')))
    const list = formatProvidersList(config, { home, env: {} })
    expect(list).toContain('openrouter')
    expect(list).toContain('code -> openrouter/')
    expect(list).toContain('key stored in credentials file')
    expect(list).not.toContain(secret)
  })

  it('sets up local Ollama without asking for a key', () => {
    const home = tempDir('idrix-setup-local-')
    const result = initFromPreset({ presetId: 'ollama-local', home })
    expect(result.type).toBe('ollama')
    expect(result.keyStored).toBe(false)
    expect(result.warnings).toEqual([])
    const raw = readFileSync(join(home, 'config.json'), 'utf8')
    expect(raw).toContain('http://localhost:11434/v1')
    expect(raw).not.toContain('apiKeyEnv')
    const config = configSchema.parse(JSON.parse(raw))
    const list = formatProvidersList(config, { home, env: {} })
    expect(list).toContain('no key needed')
  })

  it('supports only the provided roles and custom fallback on init', () => {
    const home = tempDir('idrix-setup-roles-')
    const result = initFromPreset({
      presetId: 'deepseek',
      roles: ['code'],
      fallback: ['openrouter-free', 'gemini/gemini-2.0-flash'],
      apiKeyEnv: 'CUSTOM_DS_KEY',
      home,
    })
    expect(result.assignedRoles).toEqual(['code'])
    expect(result.config.roles.code).toEqual({ provider: 'deepseek', model: 'deepseek-chat' })
    // planner/vision/fast keep their previous defaults.
    expect(result.config.roles.fast.provider).toBe('openrouter')
    expect(result.config.fallback).toEqual(['openrouter-free', 'gemini/gemini-2.0-flash'])
    expect(result.config.providers.deepseek).toMatchObject({
      type: 'deepseek',
      baseURL: 'https://api.deepseek.com/v1',
      apiKeyEnv: 'CUSTOM_DS_KEY',
    })
  })
})

describe('idrix providers add/list/remove (PROV-1)', () => {
  it('adds an OpenAI-compatible provider with roles and validates required fields', () => {
    const home = tempDir('idrix-setup-add-')
    const root = tempDir('idrix-setup-add-root-')
    const result = addProvider({
      name: 'custom',
      type: 'openai-compatible',
      baseURL: 'http://127.0.0.1:9999/v1',
      model: 'my-model',
      roles: ['code', 'fast'],
      fallback: ['custom/my-model'],
      home,
    })
    expect(result.assignedRoles).toEqual(['code', 'fast'])
    expect(result.config.providers.custom).toEqual({
      type: 'openai-compatible',
      baseURL: 'http://127.0.0.1:9999/v1',
    })
    expect(result.config.roles.code).toEqual({ provider: 'custom', model: 'my-model' })
    expect(result.config.roles.fast).toEqual({ provider: 'custom', model: 'my-model' })
    expect(result.config.roles.planner.provider).toBe('openrouter')
    expect(result.config.fallback).toEqual(['custom/my-model'])
    expect(loadConfig(root, { globalDir: home }).providers.custom?.baseURL).toBe(
      'http://127.0.0.1:9999/v1',
    )

    expect(() =>
      addProvider({ name: 'bare', type: 'openai-compatible', model: 'x', roles: ['code'], home }),
    ).toThrow(/needs a base URL/i)
    expect(() =>
      addProvider({
        name: 'custom2',
        type: 'openai-compatible',
        baseURL: 'http://x/v1',
        roles: ['vision'],
        home,
      }),
    ).toThrow(/provide --model/i)
    expect(() => addProvider({ name: 'bad', type: 'ollama', roles: ['wizard'], home })).toThrow(
      /unknown role/i,
    )
    expect(() => addProvider({ name: 'bad name', type: 'ollama', home })).toThrow(
      /invalid provider name/i,
    )
  })

  it('removes provider entries, role mappings, fallback references and optionally the key', () => {
    const home = tempDir('idrix-setup-remove-')
    const secret = 'sk-remove-secret-1234567890'
    initFromPreset({ presetId: 'openrouter-free', apiKey: secret, home })
    addProvider({
      name: 'gemini',
      type: 'google',
      model: 'gemini-2.0-flash',
      roles: ['fast'],
      fallback: ['code', 'openrouter/deepseek-chat', 'fast', 'gemini/gemini-2.0-flash'],
      home,
    })
    const removed = removeProvider('openrouter', { forgetKey: true, home })
    expect(removed.removedRoles).toEqual(['code', 'planner', 'vision'])
    expect(removed.removedFallbackEntries).toEqual(['code', 'openrouter/deepseek-chat'])
    expect(removed.removedKey).toBe(true)
    expect(removed.config.fallback).toEqual(['fast', 'gemini/gemini-2.0-flash'])
    expect(removed.config.providers.openrouter).toBeUndefined()
    expect(removed.config.providers.gemini?.type).toBe('google')
    expect(getCredential('openrouter', home)).toBeUndefined()
    expect(existsSync(credentialsPath(home))).toBe(true)

    expect(() => removeProvider('openrouter', { home })).toThrow(/not configured/i)
    expect(removeProvider('gemini', { home }).removedKey).toBe(false)
  })

  it('lists configured providers, roles and fallback without printing configured keys', () => {
    const home = tempDir('idrix-setup-list-')
    const staticSecret = 'sk-config-static-secret-123456'
    const config = configSchema.parse({
      providers: {
        custom: {
          type: 'openai-compatible',
          baseURL: 'https://example.test/v1',
          apiKey: staticSecret,
        },
        local: { type: 'lmstudio' },
      },
      roles: { code: { provider: 'custom', model: 'm' } },
      fallback: ['local/local-model'],
    })
    const list = formatProvidersList(config, { home, env: {} })
    expect(list).toContain('custom  type=openai-compatible')
    expect(list).toContain('key in config')
    expect(list).toContain('local  type=lmstudio')
    expect(list).toContain('no key needed')
    expect(list).toContain('code -> custom/m')
    expect(list).toContain('Fallback: local/local-model')
    expect(list).not.toContain(staticSecret)
  })
})

describe('idrix init interactive wizard (PROV-3)', () => {
  function scriptedPrompter(answers: string[]): {
    prompter: { ask: (q: string) => Promise<string>; print: (t: string) => void }
    printed: string[]
    asked: string[]
  } {
    const printed: string[] = []
    const asked: string[] = []
    let index = 0
    return {
      printed,
      asked,
      prompter: {
        ask: async (question) => {
          asked.push(question)
          const answer = answers[index]
          index += 1
          if (answer === undefined) throw new Error('unexpected prompt')
          return answer
        },
        print: (text) => printed.push(text),
      },
    }
  }

  it('offers free presets with limits, stores a typed key and writes config', async () => {
    delete process.env.GEMINI_API_KEY
    const home = tempDir('idrix-wizard-home-')
    const secret = 'sk-gemini-wizard-secret-123456'
    const { prompter, printed, asked } = scriptedPrompter(['2', secret])
    const result = await runInitWizard(prompter, { home, env: {} })

    expect(result?.providerName).toBe('gemini')
    expect(result?.keyStored).toBe(true)
    expect(asked[0]).toMatch(/choose a free setup/i)
    expect(asked[1]).toMatch(/api key/i)
    const output = printed.join('\n')
    expect(output).toContain('OpenRouter')
    expect(output).toContain('Ollama')
    expect(output).toMatch(/rate limit/i)
    expect(output).toContain('gemini-2.0-flash')
    expect(output).not.toContain(secret)
    expect(readFileSync(join(home, 'config.json'), 'utf8')).not.toContain(secret)
    expect(getCredential('gemini', home)).toBe(secret)
  })

  it('skips the key prompt for local presets and environment-provided keys', async () => {
    const home = tempDir('idrix-wizard-local-')
    const local = scriptedPrompter(['3'])
    const localResult = await runInitWizard(local.prompter, { home, env: {} })
    expect(localResult?.type).toBe('ollama')
    expect(local.asked).toHaveLength(1)

    const home2 = tempDir('idrix-wizard-env-')
    const envSecret = 'sk-env-secret-1234567890'
    process.env.GEMINI_API_KEY = envSecret
    const envPrompter = scriptedPrompter(['2'])
    const envResult = await runInitWizard(envPrompter.prompter, {
      home: home2,
      env: { GEMINI_API_KEY: envSecret },
    })
    expect(envResult?.keyStored).toBe(false)
    expect(envPrompter.asked).toHaveLength(1)
    expect(envPrompter.printed.join('\n')).not.toContain(envSecret)
    expect(envPrompter.printed.join('\n')).toContain('Using GEMINI_API_KEY')
  })

  it('quits without writing config and re-prompts on invalid choices', async () => {
    const home = tempDir('idrix-wizard-quit-')
    const { prompter, printed } = scriptedPrompter(['bogus', 'q'])
    const result = await runInitWizard(prompter, { home, env: {} })
    expect(result).toBeNull()
    expect(existsSync(join(home, 'config.json'))).toBe(false)
    expect(printed.join('\n')).toMatch(/Please choose 1-4 or q/)
  })
})
