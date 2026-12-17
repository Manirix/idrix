import type { LanguageModel, ModelMessage } from 'ai'

import {
  runAgent,
  type AgentEvents,
  type AgentResult,
  type ToolCallRequest,
  type ToolExecutionOutcome,
} from '../core/agent.js'
import { toolsForMode, type Mode } from '../core/modes.js'
import {
  checkPermission,
  type PermissionConfig,
  type PermissionRequest,
} from '../core/permissions.js'
import { redactSecrets } from '../core/redact.js'
import type { Session } from '../core/session.js'
import { findTool, toSdkToolSet, toolNames, toolResultToText } from '../tools/index.js'
import type { ToolResult } from '../tools/types.js'

/**
 * AGENT-1 — the tool agent is the core loop.
 *
 * It owns the model → tool → model cycle and is shared by the TUI and headless
 * mode. Everything security-relevant happens here, once:
 *   - PLAN mode tools are absent, not merely denied (MODE-1);
 *   - `allowedTools` can only narrow the mode's tool set (AGENT-1 tool limits);
 *   - every non-read-only call goes through the permission engine;
 *   - when no interactive approval callback is supplied (e.g. `idrix -p`),
 *     'ask' decisions are denied immediately — headless mode never hangs (PERM-7);
 *   - tool output is redacted before the model or the session sees it (TOOL-5).
 */

export type ToolPermissionChoice = 'yes' | 'yes-always' | 'no'

export interface PermissionPromptRequest extends PermissionRequest {
  allowPersist: boolean
}

export interface ToolAgentOptions {
  model: LanguageModel
  root: string
  mode: Mode
  /** Conversation so far. Mutated in place as the loop progresses. */
  messages: ModelMessage[]
  maxSteps: number
  signal?: AbortSignal
  permissionConfig: PermissionConfig
  /** Optional further restriction on tool names (never widens the mode's set). */
  allowedTools?: readonly string[]
  /**
   * Ask the user to approve a tool call. When omitted, any 'ask' decision is
   * denied immediately so non-interactive runs cannot hang.
   */
  askPermission?: (
    request: PermissionPromptRequest,
  ) => Promise<ToolPermissionChoice> | ToolPermissionChoice
  /** Called when the user picks "yes, don't ask again". */
  onPersistAllow?: (tool: string, target?: string) => void
  /** Session log; tool results are appended (redacted) when provided. */
  session?: Session
  /** Snapshot a file before it is mutated (feeds /undo). */
  checkpoint?: (filePath: string) => void
  events?: AgentEvents
  onToolStart?: (info: { toolCallId: string; tool: string; target?: string }) => void
  onToolOutput?: (info: { toolCallId: string; chunk: string }) => void
  onToolEnd?: (info: { outcome: ToolExecutionOutcome; target?: string }) => void
}

export interface ToolAgentResult extends AgentResult {
  outcomes: ToolExecutionOutcome[]
  /** Number of tool calls that were refused (mode, permissions, unknown tool). */
  deniedCount: number
  /** True when at least one tool call was refused. */
  hadDenial: boolean
}

/** The tool names available to the tool agent in a given mode (built-ins only). */
export function toolAgentToolNames(mode: Mode, allowedTools?: readonly string[]): string[] {
  const implemented = new Set(toolNames())
  const allowed = allowedTools ? new Set(allowedTools) : undefined
  return toolsForMode(mode).readonly.filter(
    (name) => implemented.has(name) && (allowed === undefined || allowed.has(name)),
  )
}

export async function runToolAgent(options: ToolAgentOptions): Promise<ToolAgentResult> {
  const {
    model,
    root,
    mode,
    messages,
    maxSteps,
    signal,
    permissionConfig,
    allowedTools,
    askPermission,
    onPersistAllow,
    session,
    checkpoint,
    events,
    onToolStart,
    onToolOutput,
    onToolEnd,
  } = options

  const toolNamesForAgent = toolAgentToolNames(mode, allowedTools)
  const toolNamesSet = new Set(toolNamesForAgent)
  const sdkTools = toSdkToolSet(toolNamesForAgent)
  const outcomes: ToolExecutionOutcome[] = []

  const decline = (
    call: ToolCallRequest,
    message: string,
    target?: string,
  ): ToolExecutionOutcome => {
    const outcome: ToolExecutionOutcome = {
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      input: call.input,
      result: { type: 'error', error: message },
      denied: true,
      error: message,
    }
    outcomes.push(outcome)
    onToolEnd?.({ outcome, target })
    return outcome
  }

  const executeTool = async (call: ToolCallRequest): Promise<ToolExecutionOutcome> => {
    const def = findTool(call.toolName)

    if (!def) {
      return decline(call, `Unknown tool: ${call.toolName}`)
    }

    // PLAN mode and per-agent limits: the tool is absent, not merely denied.
    if (!toolNamesSet.has(call.toolName)) {
      const message =
        mode === 'plan'
          ? `${call.toolName} is not available in PLAN mode (read-only).`
          : `${call.toolName} is not allowed for this agent.`
      return decline(call, message)
    }

    const input = (call.input ?? {}) as Record<string, unknown>
    const target = def.target ? def.target(input as never) : undefined

    const decision = checkPermission(
      { tool: call.toolName, target, description: def.description },
      permissionConfig,
    )

    if (decision === 'deny') {
      return decline(call, "Blocked by the project's deny rules.", target)
    }

    if (decision === 'ask') {
      if (!askPermission) {
        // PERM-7: non-interactive runs never hang waiting for a prompt.
        const suffix = target ? ` (${target})` : ''
        return decline(
          call,
          `Permission required for ${call.toolName}${suffix}, but no interactive approval is available. Re-run in the TUI to approve.`,
          target,
        )
      }
      const choice = await askPermission({
        tool: call.toolName,
        target,
        description: def.description,
        allowPersist: true,
      })
      if (choice === 'no') {
        return decline(call, 'The user declined this action.', target)
      }
      if (choice === 'yes-always') {
        onPersistAllow?.(call.toolName, target)
      }
    }

    onToolStart?.({ toolCallId: call.toolCallId, tool: call.toolName, target })

    try {
      const result = await def.execute(input as never, {
        root,
        signal,
        checkpoint,
        onOutput: (chunk) => onToolOutput?.({ toolCallId: call.toolCallId, chunk }),
      })

      // Secrets never leave the machine (TOOL-5).
      const safe = redactToolResult(result)

      const outcome: ToolExecutionOutcome = {
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: call.input,
        result: safe,
        denied: false,
      }
      outcomes.push(outcome)
      session?.append({
        role: 'tool',
        content: toolResultToText(safe),
        tool: call.toolName,
      })
      onToolEnd?.({ outcome, target })
      return outcome
    } catch (err) {
      const message = redactSecrets(err instanceof Error ? err.message : String(err))
      const outcome: ToolExecutionOutcome = {
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: call.input,
        result: { type: 'error', error: message },
        denied: false,
        error: message,
      }
      outcomes.push(outcome)
      session?.append({
        role: 'tool',
        content: toolResultToText(outcome.result),
        tool: call.toolName,
      })
      onToolEnd?.({ outcome, target })
      return outcome
    }
  }

  const result = await runAgent({
    model,
    tools: sdkTools,
    messages,
    maxSteps,
    signal,
    executeTool,
    events,
  })

  const deniedCount = outcomes.filter((o) => o.denied).length
  return { ...result, outcomes, deniedCount, hadDenial: deniedCount > 0 }
}

function redactToolResult(result: ToolResult): ToolResult {
  if (result.type === 'text') {
    return { type: 'text', text: redactSecrets(result.text) }
  }
  if (result.type === 'error') {
    return { type: 'error', error: redactSecrets(result.error) }
  }
  return {
    type: 'json',
    value: JSON.parse(redactSecrets(JSON.stringify(result.value))),
  }
}
