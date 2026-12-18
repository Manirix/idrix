import type { ProviderType } from '../core/config.js'
import type { ModelCapabilities } from './capabilities.js'

/**
 * Provider registry metadata, free-tier presets and model capability presets
 * (PROV-1, PROV-3, PROV-6).
 *
 * The lists are intentionally small and editable: users can add providers via
 * `idrix providers add` or config.json, and override any capability or price
 * per model under `models["provider/model"]`.
 */

export interface ProviderTypeInfo {
  type: ProviderType
  label: string
  defaultBaseUrl?: string
  defaultApiKeyEnv?: string
  requiresKey: boolean
  local: boolean
}

export const PROVIDER_TYPES: readonly ProviderTypeInfo[] = [
  {
    type: 'openrouter',
    label: 'OpenRouter',
    defaultApiKeyEnv: 'OPENROUTER_API_KEY',
    requiresKey: true,
    local: false,
  },
  {
    type: 'google',
    label: 'Google Gemini',
    defaultApiKeyEnv: 'GEMINI_API_KEY',
    requiresKey: true,
    local: false,
  },
  {
    type: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultApiKeyEnv: 'OPENAI_API_KEY',
    requiresKey: true,
    local: false,
  },
  {
    type: 'anthropic',
    label: 'Anthropic',
    defaultApiKeyEnv: 'ANTHROPIC_API_KEY',
    requiresKey: true,
    local: false,
  },
  {
    type: 'deepseek',
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultApiKeyEnv: 'DEEPSEEK_API_KEY',
    requiresKey: true,
    local: false,
  },
  {
    type: 'moonshot',
    label: 'Moonshot / Kimi',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultApiKeyEnv: 'MOONSHOT_API_KEY',
    requiresKey: true,
    local: false,
  },
  {
    type: 'openai-compatible',
    label: 'OpenAI-compatible endpoint',
    requiresKey: false,
    local: false,
  },
  {
    type: 'ollama',
    label: 'Ollama (local)',
    defaultBaseUrl: 'http://localhost:11434/v1',
    requiresKey: false,
    local: true,
  },
  {
    type: 'lmstudio',
    label: 'LM Studio (local)',
    defaultBaseUrl: 'http://localhost:1234/v1',
    requiresKey: false,
    local: true,
  },
]

export function providerTypeInfo(type: ProviderType): ProviderTypeInfo {
  return PROVIDER_TYPES.find((info) => info.type === type) ?? PROVIDER_TYPES[0]!
}

export function providerTypeLabel(type: ProviderType): string {
  return providerTypeInfo(type).label
}

export interface ProviderPreset {
  id: string
  label: string
  type: ProviderType
  /** Suggested config key for the provider. */
  name: string
  model: string
  baseURL?: string
  apiKeyEnv?: string
  needsKey: boolean
  free: boolean
  notes: string
}

/**
 * Free-tier presets offered by `idrix init` (PROV-3). Limits change; these
 * notes reflect typical free quotas and are shown before setup completes.
 */
export const FREE_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openrouter-free',
    label: 'OpenRouter — free models',
    type: 'openrouter',
    name: 'openrouter',
    model: 'deepseek/deepseek-chat-v3-0324:free',
    apiKeyEnv: 'OPENROUTER_API_KEY',
    needsKey: true,
    free: true,
    notes: 'Free models on OpenRouter; per-minute/day rate limits and shared capacity.',
  },
  {
    id: 'gemini-free',
    label: 'Google Gemini — free tier',
    type: 'google',
    name: 'gemini',
    model: 'gemini-2.0-flash',
    apiKeyEnv: 'GEMINI_API_KEY',
    needsKey: true,
    free: true,
    notes: 'Gemini API free tier; requests per minute and day are limited.',
  },
  {
    id: 'ollama-local',
    label: 'Ollama — local, no key, no cost',
    type: 'ollama',
    name: 'ollama',
    model: 'qwen2.5-coder:7b',
    baseURL: 'http://localhost:11434/v1',
    needsKey: false,
    free: true,
    notes: 'Runs on this machine via Ollama (http://localhost:11434). No API key needed.',
  },
  {
    id: 'lmstudio-local',
    label: 'LM Studio — local, no key, no cost',
    type: 'lmstudio',
    name: 'lmstudio',
    model: 'local-model',
    baseURL: 'http://localhost:1234/v1',
    needsKey: false,
    free: true,
    notes: 'Runs on this machine via LM Studio (http://localhost:1234). No API key needed.',
  },
]

export function findProviderPreset(id: string): ProviderPreset | undefined {
  return FREE_PRESETS.find((preset) => preset.id === id)
}

/** Additional provider templates for `idrix providers add` (non-free/paid). */
export const PAID_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    type: 'openai',
    name: 'openai',
    model: 'gpt-4o-mini',
    apiKeyEnv: 'OPENAI_API_KEY',
    needsKey: true,
    free: false,
    notes: 'Paid API key from platform.openai.com.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    type: 'anthropic',
    name: 'anthropic',
    model: 'claude-3-5-haiku-latest',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    needsKey: true,
    free: false,
    notes: 'Paid API key from console.anthropic.com.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    type: 'deepseek',
    name: 'deepseek',
    model: 'deepseek-chat',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    needsKey: true,
    free: false,
    notes: 'Low-cost API key from platform.deepseek.com.',
  },
  {
    id: 'moonshot',
    label: 'Moonshot / Kimi',
    type: 'moonshot',
    name: 'moonshot',
    model: 'kimi-k2-0711-preview',
    apiKeyEnv: 'MOONSHOT_API_KEY',
    needsKey: true,
    free: false,
    notes: 'API key from platform.moonshot.cn.',
  },
]

export interface ModelPreset {
  /** Optional restriction to provider types. */
  providerTypes?: readonly ProviderType[]
  match: RegExp
  capabilities: Partial<ModelCapabilities>
}

/**
 * Built-in capability presets. They are conservative: an unknown model gets
 * the defaults (tools on, no vision, 128k context) until the user sets values
 * under `models` in config.json.
 */
export const MODEL_PRESETS: readonly ModelPreset[] = [
  // Local models: no cost.
  {
    providerTypes: ['ollama', 'lmstudio'],
    match: /.*/,
    capabilities: { free: true, contextWindow: 32_768, tools: true, streaming: true },
  },
  // OpenRouter free tier models.
  {
    providerTypes: ['openrouter'],
    match: /:free$/i,
    capabilities: { free: true, inputCostPerMTok: 0, outputCostPerMTok: 0, contextWindow: 32_768 },
  },
  {
    providerTypes: ['openrouter'],
    match: /^openrouter\/free$/i,
    capabilities: { free: true, inputCostPerMTok: 0, outputCostPerMTok: 0, contextWindow: 32_768 },
  },
  // Gemini.
  {
    providerTypes: ['google'],
    match: /^gemini-/i,
    capabilities: { tools: true, vision: true, streaming: true, contextWindow: 1_048_576 },
  },
  // OpenAI.
  {
    providerTypes: ['openai', 'openrouter', 'openai-compatible'],
    match: /^gpt-4o-mini/i,
    capabilities: {
      tools: true,
      vision: true,
      streaming: true,
      contextWindow: 128_000,
      inputCostPerMTok: 0.15,
      outputCostPerMTok: 0.6,
    },
  },
  {
    providerTypes: ['openai', 'openrouter', 'openai-compatible'],
    match: /^(gpt-4o|gpt-4\.1|gpt-4-turbo)/i,
    capabilities: {
      tools: true,
      vision: true,
      streaming: true,
      contextWindow: 128_000,
      inputCostPerMTok: 2.5,
      outputCostPerMTok: 10,
    },
  },
  // Anthropic Claude.
  {
    providerTypes: ['anthropic', 'openrouter'],
    match: /^claude-/i,
    capabilities: { tools: true, vision: true, streaming: true, contextWindow: 200_000 },
  },
  // DeepSeek.
  {
    providerTypes: ['deepseek', 'openrouter'],
    match: /^deepseek-/i,
    capabilities: { tools: true, vision: false, streaming: true, contextWindow: 64_000 },
  },
  // Moonshot / Kimi.
  {
    providerTypes: ['moonshot', 'openrouter'],
    match: /^moonshot-v1-8k/i,
    capabilities: { tools: true, streaming: true, contextWindow: 8_192 },
  },
  {
    providerTypes: ['moonshot', 'openrouter'],
    match: /^moonshot-v1-32k/i,
    capabilities: { tools: true, streaming: true, contextWindow: 32_768 },
  },
  {
    providerTypes: ['moonshot', 'openrouter'],
    match: /^(moonshot-v1-128k|kimi-)/i,
    capabilities: { tools: true, streaming: true, contextWindow: 128_000 },
  },
]

export function matchModelPreset(
  providerType: ProviderType,
  modelId: string,
): Partial<ModelCapabilities> {
  const out: Partial<ModelCapabilities> = {}
  for (const preset of MODEL_PRESETS) {
    if (preset.providerTypes && !preset.providerTypes.includes(providerType)) continue
    if (!preset.match.test(modelId)) continue
    Object.assign(out, preset.capabilities)
  }
  return out
}
