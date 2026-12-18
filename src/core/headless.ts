import type { LanguageModel } from 'ai'

import { runToolAgent, type ToolAgentResult } from '../agents/toolAgent.js'
import { FileCheckpointStore } from './checkpoints.js'
import { effectivePermissionMode, loadConfig, type IdrixConfig } from './config.js'
import { buildSystemPrompt } from './context.js'
import { prepareUserMessage, toUserMessageContent } from './input.js'
import type { Mode } from './modes.js'
import { redactSecrets } from './redact.js'
import { Session } from './session.js'
import { resolveRole } from '../providers/registry.js'

/**
 * Headless mode (`idrix -p "prompt"`) — HL-1 minimal, CORE-4, PERM-7.
 *
 * Runs one turn through the same tool agent as the TUI, without Ink and
 * without any interactive prompts. A tool that needs approval is denied
 * immediately, so the process always terminates and the exit code reflects
 * success: 0 when the turn completed, 1 on config/model errors, aborts or
 * denied tool calls.
 */

export interface HeadlessOptions {
  prompt: string
  root: string
  mode?: Mode
  signal?: AbortSignal
  /** Test seam: config to use instead of loading from disk. */
  config?: IdrixConfig
  /** Test seam: model to use instead of resolving the `code` role. */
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

  const mode: Mode =
    options.mode ?? (config.permissions.mode === 'plan' ? 'plan' : 'build')
  const permissionMode = effectivePermissionMode(config.permissions.mode, mode)

  let model: LanguageModel
  try {
    model = options.model ?? resolveRole(config, 'code').model
  } catch (err) {
    return { exitCode: 1, text: '', error: redactSecrets(errorMessage(err)) }
  }

  const persist = options.persist !== false
  const prepared = prepareUserMessage(options.prompt, options.root)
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
