import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import type { LanguageModelV3 } from '@ai-sdk/provider'

import type { IdrixConfig, ProviderConfig, ProviderType } from '../core/config.js'
import { resolveApiKey } from '../core/credentials.js'
import { resolveModelCapabilities, type ModelCapabilities } from './capabilities.js'
import { providerTypeInfo } from './presets.js'

/**
 * Provider registry (PROV-1, PROV-2).
 *
 * Supported families: OpenRouter, Google Gemini, OpenAI, Anthropic, DeepSeek,
 * Moonshot/Kimi, any OpenAI-compatible URL, Ollama and LM Studio. API keys
 * come from config/env or the 0600 credentials store and are never logged
 * (PROV-5).
 */

export interface ResolvedModel {
  model: LanguageModelV3
  providerName: string
  modelId: string
  providerType: ProviderType
  capabilities: ModelCapabilities
}

export class MissingApiKeyError extends Error {
  constructor(providerName: string, envVar: string | undefined) {
    super(
      envVar
        ? `No API key found for provider "${providerName}". Set the ${envVar} environment variable or store a key with "idrix providers add ${providerName}".`
        : `No API key found for provider "${providerName}". Add an apiKeyEnv to its config entry or store a key with "idrix providers add ${providerName}".`,
    )
    this.name = 'MissingApiKeyError'
  }
}

export class UnknownProviderError extends Error {
  constructor(providerName: string, known: string[]) {
    super(
      `Unknown provider "${providerName}". Known providers: ${known.join(', ') || '(none configured)'}.`,
    )
    this.name = 'UnknownProviderError'
  }
}

/** Build a LanguageModel for a provider/model pair. */
export function createModel(
  config: IdrixConfig,
  providerName: string,
  modelId: string,
): ResolvedModel {
  const provider: ProviderConfig | undefined = config.providers[providerName]
  if (!provider) {
    throw new UnknownProviderError(providerName, Object.keys(config.providers))
  }
  const info = providerTypeInfo(provider.type)
  const apiKeyEnv = provider.apiKeyEnv?.trim() || info.defaultApiKeyEnv
  const apiKey = resolveApiKey(
    apiKeyEnv !== provider.apiKeyEnv ? { ...provider, apiKeyEnv } : provider,
    providerName,
  )
  if (info.requiresKey && !apiKey) throw new MissingApiKeyError(providerName, apiKeyEnv)

  const capabilities = resolveModelCapabilities(config, providerName, modelId)
  const baseURL = provider.baseURL ?? info.defaultBaseUrl

  switch (provider.type) {
    case 'openrouter': {
      const openrouter = createOpenRouter({
        apiKey: apiKey!,
        ...(baseURL ? { baseURL } : {}),
      })
      return {
        model: openrouter(modelId),
        providerName,
        modelId,
        providerType: provider.type,
        capabilities,
      }
    }

    case 'google': {
      const google = createGoogleGenerativeAI({
        apiKey: apiKey!,
        ...(baseURL ? { baseURL } : {}),
      })
      return {
        model: google(modelId),
        providerName,
        modelId,
        providerType: provider.type,
        capabilities,
      }
    }

    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey: apiKey!,
        ...(baseURL ? { baseURL } : {}),
      })
      return {
        model: anthropic(modelId),
        providerName,
        modelId,
        providerType: provider.type,
        capabilities,
      }
    }

    case 'openai-compatible': {
      if (!baseURL) {
        throw new Error(
          `Provider "${providerName}" (openai-compatible) needs a baseURL, e.g. https://host/v1.`,
        )
      }
      const compatible = createOpenAICompatible({
        name: providerName,
        baseURL,
        apiKey: apiKey ?? '',
      })
      return {
        model: compatible(modelId),
        providerName,
        modelId,
        providerType: provider.type,
        capabilities,
      }
    }

    case 'openai':
    case 'deepseek':
    case 'moonshot':
    case 'ollama':
    case 'lmstudio': {
      const compatible = createOpenAICompatible({
        name: providerName,
        baseURL: baseURL!,
        apiKey: apiKey ?? '',
      })
      return {
        model: compatible(modelId),
        providerName,
        modelId,
        providerType: provider.type,
        capabilities,
      }
    }

    default: {
      const exhaustive: never = provider.type
      throw new Error(`Unsupported provider type: ${String(exhaustive)}`)
    }
  }
}

/**
 * Resolve the model for a role (e.g. "code", "planner", "vision", "fast").
 * Roles map to a provider + model in the config.
 */
export function resolveRole(config: IdrixConfig, role: string): ResolvedModel {
  const roleConfig = config.roles[role]
  if (!roleConfig) {
    throw new Error(
      `Unknown role "${role}". Configured roles: ${Object.keys(config.roles).join(', ') || '(none)'}.`,
    )
  }
  return createModel(config, roleConfig.provider, roleConfig.model)
}

/** Choose which role handles a turn (PROV-2): vision only for image tasks. */
export function selectRole(options: { mode: 'plan' | 'build'; hasImages: boolean }): string {
  if (options.hasImages) return 'vision'
  if (options.mode === 'plan') return 'planner'
  return 'code'
}

/**
 * Resolve a role plus its configured fallback chain (PROV-4).
 * Fallback entries are role names or "provider/model" strings; duplicates and
 * the primary itself are skipped.
 */
export function resolveRoleChain(config: IdrixConfig, role: string): ResolvedModel[] {
  const primary = resolveRole(config, role)
  const chain: ResolvedModel[] = [primary]
  const seen = new Set<string>([`${primary.providerName}/${primary.modelId}`])

  for (const raw of config.fallback) {
    const entry = raw.trim()
    if (entry === '') continue
    let target: { provider: string; model: string }
    if (config.roles[entry]) {
      const roleConfig = config.roles[entry]!
      target = { provider: roleConfig.provider, model: roleConfig.model }
    } else {
      const slash = entry.indexOf('/')
      if (slash <= 0 || slash === entry.length - 1) {
        throw new Error(`Invalid fallback entry "${entry}". Use a role name or "provider/model".`)
      }
      target = { provider: entry.slice(0, slash), model: entry.slice(slash + 1) }
    }
    const key = `${target.provider}/${target.model}`
    if (seen.has(key)) continue
    seen.add(key)
    chain.push(createModel(config, target.provider, target.model))
  }

  return chain
}
