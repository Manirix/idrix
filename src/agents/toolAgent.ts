import { existsSync, readFileSync } from 'node:fs'
import type { LanguageModel, ModelMessage } from 'ai'

import { evaluateGate, type PlannedChange } from './humanInLoop.js'
import {
  runAgent,
  type AgentEvents,
  type AgentResult,
  type ToolCallRequest,
  type ToolExecutionOutcome,
} from '../core/agent.js'
import { toolsForMode, type Mode } from '../core/modes.js'
import { resolveInRoot } from '../core/paths.js'
import {
  type GateLevel,
  type PermissionConfig,
  type PermissionRequest,
} from '../core/permissions.js'
import { redactSecrets } from '../core/redact.js'
import type { Session } from '../core/session.js'
import { normalizeTodoItems, type TodoItem } from '../core/todo.js'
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
  /** Unified diff preview for a large edit (HIST-3). */
  preview?: string
  largeEdit?: boolean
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
  /** AGENT-4 gate strictness. Defaults to `normal`. */
  gates?: GateLevel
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
  onPersistAllow?: (tool: string, target?: string, rule?: string) => void
  /** Session log; tool results are appended (redacted) when provided. */
  session?: Session
  /** Called when the todo tool updates the task list. */
  onTodoUpdate?: (items: TodoItem[]) => void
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
    gates,
    allowedTools,
    askPermission,
    onPersistAllow,
    session,
    onTodoUpdate,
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
    const change = plannedChangeFor(call.toolName, input, root)

    const gate = evaluateGate(
      {
        tool: call.toolName,
        target,
        description: def.description,
        ...(change ? { change } : {}),
      },
      permissionConfig,
      { root, ...(gates ? { gates } : {}), interactive: Boolean(askPermission) },
    )

    if (gate.decision === 'deny') {
      return decline(call, gate.reason ?? "Blocked by the project's deny rules.", target)
    }

    if (gate.decision === 'ask') {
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
        allowPersist: gate.allowPersist,
        ...(gate.preview ? { preview: gate.preview } : {}),
        largeEdit: gate.largeEdit,
      })
      if (choice === 'no') {
        return decline(call, 'The user declined this action.', target)
      }
      if (choice === 'yes-always' && gate.allowPersist && gate.persistRule) {
        onPersistAllow?.(call.toolName, target, gate.persistRule)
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

      let meta: Record<string, unknown> | undefined
      if (call.toolName === 'todo' && safe.type === 'json') {
        const value = safe.value as { items?: unknown } | null
        const items = normalizeTodoItems(value?.items)
        if (items) {
          meta = { kind: 'todo', items }
          onTodoUpdate?.(items)
        }
      }
      session?.append({
        role: 'tool',
        content: toolResultToText(safe),
        tool: call.toolName,
        ...(meta ? { meta } : {}),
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

/**
 * Work out what the file would look like after a write/edit, without changing
 * anything, so the gate can show a diff for large edits (HIST-3).
 */
function plannedChangeFor(
  toolName: string,
  input: Record<string, unknown>,
  root: string,
): PlannedChange | undefined {
  if (toolName !== 'write_file' && toolName !== 'edit_file') return undefined
  const pathValue = input.path
  if (typeof pathValue !== 'string') return undefined
  let abs: string
  try {
    abs = resolveInRoot(root, pathValue)
  } catch {
    return undefined
  }
  const existed = existsSync(abs)
  let before: string | undefined
  try {
    before = existed ? readFileSync(abs, 'utf8') : undefined
  } catch {
    return undefined
  }

  if (toolName === 'write_file') {
    const content = typeof input.content === 'string' ? input.content : ''
    const append = input.append === true
    const after = append && existed ? (before ?? '') + content : content
    return { filePath: abs, before, after }
  }

  if (before === undefined) return undefined
  const oldString = input.oldString
  const newString = input.newString
  if (typeof oldString !== 'string' || typeof newString !== 'string' || oldString === '') {
    return undefined
  }
  const idx = before.indexOf(oldString)
  if (idx === -1) return undefined
  const after =
    input.replaceAll === true
      ? before.split(oldString).join(newString)
      : before.slice(0, idx) + newString + before.slice(idx + oldString.length)
  return { filePath: abs, before, after }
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
