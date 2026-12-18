import { describe, expect, it } from 'vitest'

import { configSchema } from '../src/core/config.js'
import {
  DEFAULT_CAPABILITIES,
  ModelCapabilityError,
  assertModelCapabilities,
  resolveModelCapabilities,
} from '../src/providers/capabilities.js'
import { FREE_PRESETS, findProviderPreset, providerTypeInfo } from '../src/providers/presets.js'
import { selectRole } from '../src/providers/registry.js'

describe('model capabilities (PROV-6)', () => {
  it('uses safe defaults for unknown models', () => {
    const cfg = configSchema.parse({
      providers: { custom: { type: 'openai-compatible', baseURL: 'http://localhost:9999/v1' } },
    })
    expect(resolveModelCapabilities(cfg, 'custom', 'my-model')).toEqual(DEFAULT_CAPABILITIES)
  })

  it('applies built-in capability presets per provider/model', () => {
    const cfg = configSchema.parse({
      providers: {
        gemini: { type: 'google' },
        or: { type: 'openrouter' },
        local: { type: 'ollama' },
        anth: { type: 'anthropic' },
        ds: { type: 'deepseek' },
      },
    })
    const gemini = resolveModelCapabilities(cfg, 'gemini', 'gemini-2.0-flash')
    expect(gemini.vision).toBe(true)
    expect(gemini.tools).toBe(true)
    expect(gemini.contextWindow).toBe(1_048_576)

    const free = resolveModelCapabilities(cfg, 'or', 'deepseek/deepseek-chat-v3-0324:free')
    expect(free.free).toBe(true)
    expect(free.inputCostPerMTok).toBe(0)
    expect(free.contextWindow).toBe(32_768)

    const local = resolveModelCapabilities(cfg, 'local', 'anything')
    expect(local.free).toBe(true)
    expect(local.contextWindow).toBe(32_768)

    const claude = resolveModelCapabilities(cfg, 'anth', 'claude-3-5-haiku-latest')
    expect(claude.vision).toBe(true)
    expect(claude.contextWindow).toBe(200_000)

    const deepseek = resolveModelCapabilities(cfg, 'ds', 'deepseek-chat')
    expect(deepseek.contextWindow).toBe(64_000)
    expect(deepseek.vision).toBe(false)
  })

  it('lets config models["provider/model"] override presets, including pricing', () => {
    const cfg = configSchema.parse({
      providers: { gemini: { type: 'google' } },
      models: {
        'gemini/gemini-2.0-flash': {
          contextWindow: 32_000,
          vision: false,
          inputCostPerMTok: 1.5,
          outputCostPerMTok: 2.5,
        },
      },
    })
    const caps = resolveModelCapabilities(cfg, 'gemini', 'gemini-2.0-flash')
    expect(caps.contextWindow).toBe(32_000)
    expect(caps.vision).toBe(false)
    expect(caps.tools).toBe(true)
    expect(caps.inputCostPerMTok).toBe(1.5)
    expect(caps.outputCostPerMTok).toBe(2.5)
  })

  it('rejects non-tool models and non-vision models with a clear message', () => {
    const cfg = configSchema.parse({
      providers: { local: { type: 'ollama' } },
      models: { 'local/text-only': { tools: false, vision: false } },
    })
    const caps = resolveModelCapabilities(cfg, 'local', 'text-only')
    expect(() => assertModelCapabilities(caps, { tools: true }, 'local/text-only')).toThrow(
      ModelCapabilityError,
    )
    expect(() => assertModelCapabilities(caps, { tools: true }, 'local/text-only')).toThrow(
      /does not support tool calling/i,
    )
    expect(() =>
      assertModelCapabilities({ ...caps, tools: true }, { tools: true, vision: true }, 'local/x'),
    ).toThrow(/does not support image input/i)
    expect(() =>
      assertModelCapabilities(
        { ...caps, tools: true, streaming: false },
        { tools: true, streaming: true },
        'local/x',
      ),
    ).toThrow(/non-streaming/i)
    expect(() => assertModelCapabilities(caps, { tools: false }, 'local/text-only')).not.toThrow()
  })
})

describe('model roles (PROV-2)', () => {
  it('routes image turns to vision, plan turns to planner and other turns to code', () => {
    expect(selectRole({ mode: 'build', hasImages: false })).toBe('code')
    expect(selectRole({ mode: 'plan', hasImages: false })).toBe('planner')
    expect(selectRole({ mode: 'build', hasImages: true })).toBe('vision')
    expect(selectRole({ mode: 'plan', hasImages: true })).toBe('vision')
  })

  it('ships the four default roles', () => {
    const cfg = configSchema.parse({})
    expect(Object.keys(cfg.roles).sort()).toEqual(['code', 'fast', 'planner', 'vision'])
  })
})

describe('free-tier presets (PROV-3)', () => {
  it('offers free setups with model, key policy and known limits', () => {
    expect(FREE_PRESETS.length).toBeGreaterThanOrEqual(2)
    const openrouter = findProviderPreset('openrouter-free')
    expect(openrouter?.type).toBe('openrouter')
    expect(openrouter?.free).toBe(true)
    expect(openrouter?.needsKey).toBe(true)
    expect(openrouter?.notes).toMatch(/rate limit/i)

    const local = findProviderPreset('ollama-local')
    expect(local?.needsKey).toBe(false)
    expect(local?.baseURL).toContain('localhost:11434')

    const gemini = findProviderPreset('gemini-free')
    expect(gemini?.type).toBe('google')
    expect(gemini?.notes).toMatch(/limited/i)
  })

  it('knows provider defaults for all supported types', () => {
    expect(providerTypeInfo('deepseek').defaultBaseUrl).toContain('api.deepseek.com')
    expect(providerTypeInfo('moonshot').defaultBaseUrl).toContain('moonshot')
    expect(providerTypeInfo('lmstudio').defaultBaseUrl).toContain('localhost:1234')
    expect(providerTypeInfo('anthropic').requiresKey).toBe(true)
    expect(providerTypeInfo('ollama').requiresKey).toBe(false)
  })
})
