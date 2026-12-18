import type { LanguageModel } from 'ai'

import { runToolAgent, type ToolAgentResult } from '../agents/toolAgent.js'
import { FileCheckpointStore } from './checkpoints.js'
import { effectivePermissionMode, loadConfig, type IdrixConfig } from './config.js'
import { buildSystemPrompt } from './context.js'
import { estimateUsageCost, type UsageRecord } from './cost.js'
import { prepareUserMessage, toUserMessageContent } from './input.js'
import type { Mode } from './modes.js'
import { redactSecrets } from './redact.js'
import { Session } from './session.js'
import { assertModelCapabilities } from '../providers/capabilities.js'
import { createFallbackModel } from '../providers/fallback.js'
import { resolveRoleChain, selectRole } from '../providers/registry.js'

/**
 * Headless mode (`idrix -p "prompt"`) — HL-1 minimal, CORE-4, PERM-7.
 *
 * Runs one turn through the same tool agent as the TUI, without Ink and
 * without any interactive prompts. A tool that needs approval is denied
 * immediately, so the process always terminates and the exit code reflects
 * success: 0 when the turn completed, 1 on config/model errors, aborts or
 * denied tool calls.
 *
 * Model selection uses roles (PROV-2): image attachments use `vision`, plan
 * mode uses `planner`, otherwise `code`; the configured fallback chain and
 * 429 retry handling are always applied (PROV-4).
 */

export interface HeadlessOptions {
  prompt: string
  root: string
  mode?: Mode
  signal?: AbortSignal
  /** Test seam: config to use instead of loading from disk. */
  config?: IdrixConfig
  /** Test seam: model to use instead of resolving the configured role. */
  model?: LanguageModel
  /** Set false to avoid writing session/checkpoint files (tests). */
  persist?: boolean
}

export interface HeadlessResult {
  exitCode: 0 | 1
  /** Final assistant text (redacted), safe to print to stdout. */
  text: string
  /** Error message for stderr, when exitCode is 1. */
  error?: string
  agent?: ToolAgentResult
}

export async function runHeadless(options: HeadlessOptions): Promise<HeadlessResult> {
  let config: IdrixConfig
  try {
    config = options.config ?? loadConfig(options.root)
  } catch (err) {
    return { exitCode: 1, text: '', error: redactSecrets(errorMessage(err)) }
  }

  const mode: Mode = options.mode ?? (config.permissions.mode === 'plan' ? 'plan' : 'build')
  const permissionMode = effectivePermissionMode(config.permissions.mode, mode)
  const prepared = prepareUserMessage(options.prompt, options.root)
  const hasImages = prepared.images.length > 0
  const notices: string[] = []

  let model: LanguageModel
  let fallbackModel: ReturnType<typeof createFallbackModel> | undefined
  let activeModel:
    | {
        providerName: string
        modelId: string
        capabilities: Parameters<typeof estimateUsageCost>[1]
      }
    | undefined
  try {
    if (options.model) {
      model = options.model
    } else {
      const roleName = selectRole({ mode, hasImages })
      const chain = resolveRoleChain(config, roleName)
      for (const entry of chain) {
        assertModelCapabilities(
          entry.capabilities,
          { tools: true, vision: hasImages, streaming: true },
          `${entry.providerName}/${entry.modelId}`,
        )
      }
      const fallback = createFallbackModel(chain, {
        onRetry: ({ model: m, attempt, maxRetries }) => {
          notices.push(
            `Rate limited by ${m.providerName}/${m.modelId}; retry ${attempt}/${maxRetries}.`,
          )
        },
        onFallback: ({ from, to }) => {
          notices.push(
            `Rate limited by ${from.providerName}/${from.modelId}; falling back to ${to.providerName}/${to.modelId}.`,
          )
        },
      })
      fallbackModel = fallback
      model = fallback
    }
  } catch (err) {
    return { exitCode: 1, text: '', error: redactSecrets(errorMessage(err)) }
  }

  const persist = options.persist !== false
  let session: Session | undefined
  let checkpoints: FileCheckpointStore | undefined
  try {
    if (persist) {
      session = Session.create(options.root, prepared.displayText)
      checkpoints = new FileCheckpointStore(options.root, session.id)
      session.append({ role: 'user', content: prepared.displayText })
    }
  } catch (err) {
    return { exitCode: 1, text: '', error: redactSecrets(errorMessage(err)) }
  }

  try {
    const result = await runToolAgent({
      model,
      root: options.root,
      mode,
      messages: [
        { role: 'system', content: buildSystemPrompt({ root: options.root, mode }) },
        { role: 'user', content: toUserMessageContent(prepared) },
      ],
      maxSteps: config.limits.maxStepsPerTurn,
      signal: options.signal,
      permissionConfig: { rules: config.permissions, mode: permissionMode },
      gates: config.gates,
      // No askPermission: PERM-7 — headless 'ask' decisions are denied at once.
      session,
      checkpoint: checkpoints
        ? (filePath) => {
            checkpoints?.snapshot(filePath)
          }
        : undefined,
    })
    result.warnings.push(...notices)

    if (session) {
      if (fallbackModel) {
        const used = fallbackModel.activeModel
        activeModel = {
          providerName: used.providerName,
          modelId: used.modelId,
          capabilities: used.capabilities,
        }
      }
      const used =
        activeModel ??
        (model && typeof model === 'object'
          ? {
              providerName:
                typeof (model as { provider?: unknown }).provider === 'string'
                  ? (model as { provider: string }).provider
                  : 'custom',
              modelId:
                typeof (model as { modelId?: unknown }).modelId === 'string'
                  ? (model as { modelId: string }).modelId
                  : 'model',
              capabilities: {
                tools: true,
                vision: hasImages,
                streaming: true,
                contextWindow: 128_000,
              },
            }
          : undefined)
      if (used && result.usage.totalTokens > 0) {
        const estimate = estimateUsageCost(result.usage, used.capabilities)
        const record: UsageRecord = {
          provider: used.providerName,
          model: used.modelId,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
          totalTokens: result.usage.totalTokens,
          costUSD: estimate.costUSD,
          free: estimate.free,
        }
        session.recordUsage(record)
      }
    }

    const text = redactSecrets(result.text)
    if (text) session?.append({ role: 'assistant', content: text })

    if (result.aborted) {
      return { exitCode: 1, text, error: 'Aborted.', agent: result }
    }
    if (result.hadDenial) {
      const firstDenied = result.outcomes.find((o) => o.denied)
      return {
        exitCode: 1,
        text,
        error: firstDenied?.error ?? 'A tool call was denied.',
        agent: result,
      }
    }
    return { exitCode: 0, text, agent: result }
  } catch (err) {
    return { exitCode: 1, text: '', error: redactSecrets(errorMessage(err)) }
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
