import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { configSchema } from '../src/core/config.js'
import { setCredential } from '../src/core/credentials.js'
import {
  MissingApiKeyError,
  UnknownProviderError,
  createModel,
  resolveRole,
  resolveRoleChain,
} from '../src/providers/registry.js'

const dirs: string[] = []
const originalHome = process.env.IDRIX_HOME

afterEach(() => {
  if (originalHome === undefined) delete process.env.IDRIX_HOME
  else process.env.IDRIX_HOME = originalHome
  delete process.env.OPENAI_ROLE_TEST_KEY
  delete process.env.DEEPSEEK_API_KEY
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('provider registry (PROV-1)', () => {
  it('constructs a model for every supported provider family', () => {
    const cfg = configSchema.parse({
      providers: {
        openrouter: { type: 'openrouter', apiKey: 'sk-test-1234567890' },
        gemini: { type: 'google', apiKey: 'sk-test-1234567890' },
        openai: { type: 'openai', apiKey: 'sk-test-1234567890' },
        anth: { type: 'anthropic', apiKey: 'sk-test-1234567890' },
        deepseek: { type: 'deepseek', apiKey: 'sk-test-1234567890' },
        kimi: { type: 'moonshot', apiKey: 'sk-test-1234567890' },
        compat: {
          type: 'openai-compatible',
          baseURL: 'https://example.test/v1',
          apiKey: 'sk-test-1234567890',
        },
        ollama: { type: 'ollama' },
        lmstudio: { type: 'lmstudio' },
      },
    })

    const expected: Array<[string, string]> = [
      ['openrouter', 'some/model'],
      ['gemini', 'gemini-2.0-flash'],
      ['openai', 'gpt-4o-mini'],
      ['anth', 'claude-3-5-haiku-latest'],
      ['deepseek', 'deepseek-chat'],
      ['kimi', 'kimi-k2-0711-preview'],
      ['compat', 'local-model'],
      ['ollama', 'qwen2.5-coder:7b'],
      ['lmstudio', 'local-model'],
    ]
    for (const [provider, model] of expected) {
      const resolved = createModel(cfg, provider, model)
      expect(resolved.providerName).toBe(provider)
      expect(resolved.modelId).toBe(model)
      expect(resolved.model.specificationVersion).toBe('v3')
    }
  })

  it('requires a baseURL for a bare openai-compatible provider', () => {
    const cfg = configSchema.parse({ providers: { compat: { type: 'openai-compatible' } } })
    expect(() => createModel(cfg, 'compat', 'model')).toThrow(/needs a baseURL/i)
  })

  it('reports missing API keys and reads keys from the credentials store', () => {
    const cfg = configSchema.parse({
      providers: { deepseek: { type: 'deepseek', apiKeyEnv: 'DEEPSEEK_TEST_MISSING' } },
    })
    expect(() => createModel(cfg, 'deepseek', 'deepseek-chat')).toThrow(MissingApiKeyError)

    const home = mkdtempSync(join(tmpdir(), 'idrix-reg-home-'))
    dirs.push(home)
    process.env.IDRIX_HOME = home
    setCredential('deepseek', 'sk-deepseek-secret-1234567890', home)
    expect(createModel(cfg, 'deepseek', 'deepseek-chat').providerName).toBe('deepseek')
  })

  it('uses the provider type default env var when config omits apiKeyEnv', () => {
    const cfg = configSchema.parse({ providers: { deepseek: { type: 'deepseek' } } })
    process.env.DEEPSEEK_API_KEY = 'sk-default-env-secret-1234567890'
    expect(createModel(cfg, 'deepseek', 'deepseek-chat').providerName).toBe('deepseek')
    delete process.env.DEEPSEEK_API_KEY
    expect(() => createModel(cfg, 'deepseek', 'deepseek-chat')).toThrow(/DEEPSEEK_API_KEY/)
  })

  it('throws UnknownProviderError with configured names', () => {
    const cfg = configSchema.parse({})
    expect(() => createModel(cfg, 'nope', 'x')).toThrow(UnknownProviderError)
    expect(() => createModel(cfg, 'nope', 'x')).toThrow(/Known providers: \(none configured\)/)
  })
})

describe('model roles and fallback chain (PROV-2, PROV-4)', () => {
  it('switches the code role between two providers with only a config edit', () => {
    const base = {
      providers: {
        first: {
          type: 'openai-compatible' as const,
          baseURL: 'https://first.test/v1',
          apiKey: 'sk-first-1234567890',
        },
        second: {
          type: 'openai-compatible' as const,
          baseURL: 'https://second.test/v1',
          apiKey: 'sk-second-1234567890',
        },
      },
    }
    const cfgA = configSchema.parse({
      ...base,
      roles: { code: { provider: 'first', model: 'model-a' } },
    })
    const cfgB = configSchema.parse({
      ...base,
      roles: { code: { provider: 'second', model: 'model-b' } },
    })
    expect(resolveRole(cfgA, 'code')).toMatchObject({ providerName: 'first', modelId: 'model-a' })
    expect(resolveRole(cfgB, 'code')).toMatchObject({ providerName: 'second', modelId: 'model-b' })
  })

  it('resolves fallback entries as role names or provider/model strings, deduped', () => {
    const cfg = configSchema.parse({
      providers: {
        primary: {
          type: 'openai-compatible',
          baseURL: 'https://a.test/v1',
          apiKey: 'sk-primary-1234567890',
        },
        backup: {
          type: 'openai-compatible',
          baseURL: 'https://b.test/v1',
          apiKey: 'sk-backup-1234567890',
        },
        third: {
          type: 'openai-compatible',
          baseURL: 'https://c.test/v1',
          apiKey: 'sk-third-1234567890',
        },
      },
      roles: {
        code: { provider: 'primary', model: 'primary-model' },
        fast: { provider: 'backup', model: 'fast-model' },
      },
      fallback: ['fast', 'primary/primary-model', 'third/third-model'],
    })

    const chain = resolveRoleChain(cfg, 'code')
    expect(chain.map((m) => `${m.providerName}/${m.modelId}`)).toEqual([
      'primary/primary-model',
      'backup/fast-model',
      'third/third-model',
    ])
  })

  it('rejects malformed fallback entries', () => {
    const cfg = configSchema.parse({
      providers: {
        one: { type: 'ollama' },
      },
      roles: { code: { provider: 'one', model: 'm' } },
      fallback: ['not-a-role-or-pair'],
    })
    expect(() => resolveRoleChain(cfg, 'code')).toThrow(/Invalid fallback entry/)
  })
})
