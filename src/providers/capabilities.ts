import type { IdrixConfig, ModelCapabilitiesConfig } from '../core/config.js'
import { matchModelPreset, providerTypeInfo } from './presets.js'

/**
 * Per-model capability flags (PROV-6).
 *
 * Resolution order: safe defaults → built-in model presets → config overrides
 * (`models["provider/model"]`, and finally `models["providerType/model"]`).
 * Capabilities drive vision routing, tool-calling checks and context-budget
 * auto-compaction, and carry pricing for `/cost`.
 */

export interface ModelCapabilities {
  tools: boolean
  vision: boolean
  streaming: boolean
  contextWindow: number
  inputCostPerMTok?: number
  outputCostPerMTok?: number
  free?: boolean
}

export const DEFAULT_CAPABILITIES: ModelCapabilities = {
  tools: true,
  vision: false,
  streaming: true,
  contextWindow: 128_000,
}

export class ModelCapabilityError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ModelCapabilityError'
  }
}

function applyOverrides(target: ModelCapabilities, source: ModelCapabilitiesConfig | undefined) {
  if (!source) return
  if (typeof source.tools === 'boolean') target.tools = source.tools
  if (typeof source.vision === 'boolean') target.vision = source.vision
  if (typeof source.streaming === 'boolean') target.streaming = source.streaming
  if (typeof source.contextWindow === 'number' && source.contextWindow > 0) {
    target.contextWindow = Math.floor(source.contextWindow)
  }
  if (typeof source.inputCostPerMTok === 'number' && source.inputCostPerMTok >= 0) {
    target.inputCostPerMTok = source.inputCostPerMTok
  }
  if (typeof source.outputCostPerMTok === 'number' && source.outputCostPerMTok >= 0) {
    target.outputCostPerMTok = source.outputCostPerMTok
  }
  if (typeof source.free === 'boolean') target.free = source.free
}

export function resolveModelCapabilities(
  config: IdrixConfig,
  providerName: string,
  modelId: string,
): ModelCapabilities {
  const provider = config.providers[providerName]
  const providerType = provider?.type
  const caps: ModelCapabilities = { ...DEFAULT_CAPABILITIES }
  if (providerType) {
    Object.assign(caps, matchModelPreset(providerType, modelId))
    if (providerTypeInfo(providerType).local) caps.free = true
  }
  applyOverrides(caps, config.models[`${providerName}/${modelId}`])
  if (providerType) applyOverrides(caps, config.models[`${providerType}/${modelId}`])
  return caps
}

/**
 * Reject a model that cannot do what the current turn requires, with a clear
 * message (PROV-6 graceful degradation). Idrix's agent loop requires tool
 * calling and streaming; image turns also require vision. Non-tool models are
 * rejected clearly instead of silently using a text-only protocol.
 */
export function assertModelCapabilities(
  capabilities: ModelCapabilities,
  requirements: { tools?: boolean; vision?: boolean; streaming?: boolean },
  modelLabel: string,
): void {
  if (requirements.tools && !capabilities.tools) {
    throw new ModelCapabilityError(
      `Model "${modelLabel}" does not support tool calling. Choose a tool-capable model in config roles, or set models["${modelLabel}"].tools=true if this is a misconfiguration.`,
    )
  }
  if (requirements.vision && !capabilities.vision) {
    throw new ModelCapabilityError(
      `Model "${modelLabel}" does not support image input. Configure roles.vision with a vision-capable model or override models["${modelLabel}"].vision=true.`,
    )
  }
  if (requirements.streaming && !capabilities.streaming) {
    throw new ModelCapabilityError(
      `Model "${modelLabel}" is configured as non-streaming, which Idrix's agent loop does not support. Choose a streaming-capable model or set models["${modelLabel}"].streaming=true if this is a misconfiguration.`,
    )
  }
}
