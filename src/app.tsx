import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Text, useApp, useInput } from 'ink'
import type { ModelMessage } from 'ai'

import { palette } from './ui/theme.js'
import { Launch } from './ui/Launch.js'
import { Chat, type ChatRow } from './ui/Chat.js'
import { PromptBox } from './ui/PromptBox.js'
import { StatusBar } from './ui/StatusBar.js'
import { Permission, type PermissionChoice, type PermissionRequestView } from './ui/Permission.js'
import { PlanApproval } from './ui/PlanApproval.js'
import { TodoList } from './ui/TodoList.js'

import { runToolAgent } from './agents/toolAgent.js'
import {
  applyPlanApproval,
  planApprovalOptions,
  type PlanApprovalChoice,
} from './agents/humanInLoop.js'
import { effectivePermissionMode, globalDir, loadConfig, type IdrixConfig } from './core/config.js'
import { type Mode } from './core/modes.js'
import { buildSystemPrompt } from './core/context.js'
import {
  autoCompactSession,
  contextReport,
  estimateModelTokens,
  estimateTextTokens,
  formatContextReport,
} from './core/contextBudget.js'
import { toModelMessages } from './core/conversation.js'
import { estimateUsageCost, formatCostLabel, formatCostReport } from './core/cost.js'
import {
  applyModelSwitch,
  formatDoctorReport,
  formatModelList,
  formatStatusReport,
  runDoctor,
} from './core/diagnostics.js'
import { initProjectMemory } from './core/init.js'
import {
  Session,
  exportSessionToFile,
  listSessions,
  loadSessionState,
  type SessionMessage,
} from './core/session.js'
import {
  FileCheckpointStore,
  describeCheckpoint,
  listProjectCheckpoints,
  undoLatestCheckpoint,
} from './core/checkpoints.js'
import { addProjectPermissionRule } from './core/settings.js'
import { persistRuleFor, type PermissionConfig, type PermissionMode } from './core/permissions.js'
import { formatTodoPromptContext, type TodoItem } from './core/todo.js'
import { assertModelCapabilities, resolveModelCapabilities } from './providers/capabilities.js'
import { createFallbackModel } from './providers/fallback.js'
import { resolveRoleChain, selectRole } from './providers/registry.js'
import { redactSecrets } from './core/redact.js'
import {
  appendTurnContext,
  parseSlashCommand,
  prepareUserMessage,
  SLASH_COMMANDS,
  toUserMessageContent,
} from './core/input.js'

export interface AppProps {
  root: string
  version: string
  /** Session id (or `last`) to restore when the TUI starts (`idrix resume`). */
  initialSession?: string
}

/** Pending permission request, resolved by the Permission component. */
interface PendingPermission {
  request: PermissionRequestView
  resolve: (choice: PermissionChoice, reason?: string) => void
}

/** A completed plan waiting for approval (PERM-4). */
interface PendingPlan {
  text: string
}

/** Pre-filled prompt draft (used by "Edit the plan"). */
interface PromptDraft {
  text: string
  nonce: number
}

function errorText(err: unknown): string {
  return redactSecrets(err instanceof Error ? err.message : String(err))
}

function rowsFromSession(active: readonly SessionMessage[], nextId: () => string): ChatRow[] {
  const rows: ChatRow[] = []
  for (const message of active) {
    if (message.role === 'user') {
      rows.push({ kind: 'user', id: nextId(), text: message.content })
    } else if (message.role === 'assistant') {
      rows.push({ kind: 'assistant', id: nextId(), text: message.content })
    } else if (message.role === 'system' && message.meta?.kind === 'compaction-summary') {
      rows.push({ kind: 'notice', id: nextId(), text: message.content })
    }
  }
  return rows
}

export function App(props: AppProps): React.JSX.Element {
  const { exit } = useApp()

  const [config, setConfig] = useState<IdrixConfig | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('build')
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('default')
  const [rows, setRows] = useState<ChatRow[]>([])
  const [todos, setTodos] = useState<TodoItem[]>([])
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<PendingPermission | null>(null)
  const [pendingPlan, setPendingPlan] = useState<PendingPlan | null>(null)
  const [draft, setDraft] = useState<PromptDraft | null>(null)
  const [sessions] = useState(() => listSessions())
  const [costLabel, setCostLabel] = useState<string | undefined>(undefined)

  const abortRef = useRef<AbortController | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const checkpointsRef = useRef<FileCheckpointStore | null>(null)
  const historyRef = useRef<ModelMessage[]>([])
  const todosRef = useRef<TodoItem[]>([])
  const rowIdRef = useRef(0)
  const draftNonceRef = useRef(0)
  const initialSessionLoadedRef = useRef(false)

  const nextId = useCallback((): string => {
    rowIdRef.current += 1
    return `r${rowIdRef.current}`
  }, [])

  useEffect(() => {
    try {
      const loaded = loadConfig(props.root)
      setConfig(loaded)
      if (loaded.permissions.mode === 'plan') {
        setMode('plan')
        setPermissionMode('default')
      } else {
        setPermissionMode(loaded.permissions.mode)
      }
    } catch (err) {
      setConfigError(errorText(err))
    }
  }, [props.root])

  /** Load a saved session and make it the active conversation (HIST-1). */
  const restoreSession = useCallback(
    (id: string, announce = true): boolean => {
      let loaded: ReturnType<typeof loadSessionState>
      try {
        loaded = loadSessionState(id)
      } catch (err) {
        setRows((prev) => [...prev, { kind: 'error', id: nextId(), text: errorText(err) }])
        return false
      }

      const loadedSession = loaded.session
      const active = loaded.active
      const items = loaded.todos
      sessionRef.current = loadedSession
      checkpointsRef.current = new FileCheckpointStore(props.root, loadedSession.id)
      todosRef.current = items
      setTodos(items)
      historyRef.current = toModelMessages(active)
      setRows(rowsFromSession(active, nextId))
      setPendingPlan(null)
      setCostLabel(formatCostLabel(loadedSession.usage()))

      if (announce) {
        const tasks =
          items.length > 0 ? ` (${items.length} task${items.length === 1 ? '' : 's'} restored)` : ''
        setRows((prev) => [
          ...prev,
          { kind: 'notice', id: nextId(), text: `Resumed session ${loadedSession.id}${tasks}.` },
        ])
      }
      return true
    },
    [nextId, props.root],
  )

  // `idrix resume ...` starts the TUI directly in a saved session.
  useEffect(() => {
    if (initialSessionLoadedRef.current) return
    initialSessionLoadedRef.current = true
    const requested = props.initialSession
    if (!requested) return
    const target = requested === 'last' ? listSessions()[0]?.id : requested
    if (!target) {
      setRows((prev) => [
        ...prev,
        { kind: 'error', id: nextId(), text: 'No saved sessions to resume.' },
      ])
      return
    }
    restoreSession(target, false)
  }, [nextId, props.initialSession, restoreSession])

  // shift+tab toggles the mode (MODE-2).
  useInput((input, key) => {
    void input
    if (key.tab && key.shift && !busy && !pending) {
      setPendingPlan(null)
      setMode((m) => (m === 'plan' ? 'build' : 'plan'))
    }
    if (key.escape && busy) {
      abortRef.current?.abort()
    }
  })

  const projectName = useMemo(() => {
    const parts = props.root.split(/[\\/]/).filter(Boolean)
    return parts[parts.length - 1] ?? props.root
  }, [props.root])

  /** Ask the user to approve a tool call. */
  const requestPermission = useCallback(
    (request: PermissionRequestView): Promise<PermissionChoice> =>
      new Promise((resolve) => {
        setPending({
          request,
          resolve: (choice, reason) => {
            setPending(null)
            resolve(choice)
            void reason
          },
        })
      }),
    [],
  )

  /** Run one turn of the agent loop. */
  const runTurn = useCallback(
    async (userText: string) => {
      if (!config) return

      const session = sessionRef.current ?? Session.create(props.root, userText)
      sessionRef.current = session
      const checkpoints = checkpointsRef.current ?? new FileCheckpointStore(props.root, session.id)
      checkpointsRef.current = checkpoints

      const controller = new AbortController()
      abortRef.current = controller

      const prepared = prepareUserMessage(userText, props.root)
      const userRowId = nextId()
      setRows((prev) => [...prev, { kind: 'user', id: userRowId, text: prepared.displayText }])

      const attachmentNotices: ChatRow[] = []
      for (const image of prepared.images) {
        attachmentNotices.push({
          kind: 'notice',
          id: nextId(),
          text:
            image.kind === 'path'
              ? `Attached image: ${image.value}`
              : `Attached pasted image (${image.value})`,
        })
      }
      if (prepared.missingMentions.length > 0) {
        attachmentNotices.push({
          kind: 'notice',
          id: nextId(),
          text: `Could not find: ${prepared.missingMentions.map((m) => `@${m}`).join(', ')}`,
        })
      }

      const assistantRowId = nextId()
      setRows((prev) => [
        ...prev,
        ...attachmentNotices,
        { kind: 'assistant', id: assistantRowId, text: '', streaming: true },
      ])

      const turnMode = mode
      const permissionConfig: PermissionConfig = {
        rules: {
          allow: [...config.permissions.allow],
          ask: [...config.permissions.ask],
          deny: [...config.permissions.deny],
        },
        mode: effectivePermissionMode(permissionMode, turnMode),
      }
      let previousHistory = historyRef.current
      // CTX-2: the system prompt stays stable for prompt caching. Dynamic
      // per-turn context (the task list) is appended to the newest user turn.
      const system = buildSystemPrompt({ root: props.root, mode: turnMode })

      setBusy(true)
      try {
        const hasImages = prepared.images.length > 0
        const roleName = selectRole({ mode: turnMode, hasImages })
        const chain = resolveRoleChain(config, roleName)
        for (const entry of chain) {
          assertModelCapabilities(
            entry.capabilities,
            { tools: true, vision: hasImages, streaming: true },
            `${entry.providerName}/${entry.modelId}`,
          )
        }
        const primary = chain[0]!

        // CORE-5: compact older turns before the prompt crosses the model's
        // context budget.
        const userMessage: ModelMessage = {
          role: 'user',
          content: appendTurnContext(
            toUserMessageContent(prepared),
            formatTodoPromptContext(todosRef.current),
          ),
        }
        const compaction = autoCompactSession(session, {
          contextWindow: primary.capabilities.contextWindow,
          autoCompactAt: config.limits.autoCompactAt,
          reserveTokens: config.limits.contextReserveTokens,
          extraTokens: estimateTextTokens(system) + estimateModelTokens([userMessage]),
        })
        if (compaction.compacted) {
          previousHistory = toModelMessages(session.messages())
          setRows((prev) => [
            ...prev,
            {
              kind: 'notice',
              id: nextId(),
              text: `Auto-compacted ${compaction.removedCount} earlier message${
                compaction.removedCount === 1 ? '' : 's'
              } to fit the ${primary.capabilities.contextWindow.toLocaleString()} token context window of ${primary.providerName}/${primary.modelId}.`,
            },
          ])
        }

        session.append({ role: 'user', content: prepared.displayText })
        const messages: ModelMessage[] = [
          { role: 'system', content: system },
          ...previousHistory,
          userMessage,
        ]

        const fallback = createFallbackModel(chain, {
          onRetry: ({ model: entry, attempt, maxRetries }) => {
            setRows((prev) => [
              ...prev,
              {
                kind: 'notice',
                id: nextId(),
                text: `Rate limited by ${entry.providerName}/${entry.modelId}; retry ${attempt}/${maxRetries}.`,
              },
            ])
          },
          onFallback: ({ from, to }) => {
            setRows((prev) => [
              ...prev,
              {
                kind: 'notice',
                id: nextId(),
                text: `Rate limited by ${from.providerName}/${from.modelId}; falling back to ${to.providerName}/${to.modelId}.`,
              },
            ])
          },
        })
        const result = await runToolAgent({
          model: fallback,
          root: props.root,
          mode: turnMode,
          messages,
          maxSteps: config.limits.maxStepsPerTurn,
          signal: controller.signal,
          permissionConfig,
          gates: config.gates,
          session,
          onTodoUpdate: (items) => {
            todosRef.current = items
            setTodos(items)
          },
          checkpoint: (filePath) => {
            checkpoints.snapshot(filePath)
          },
          onPersistAllow: (tool, target, rule) => {
            const persistRule = rule ?? persistRuleFor(tool, target)
            if (!persistRule) return
            try {
              addProjectPermissionRule(props.root, 'allow', persistRule)
              if (!permissionConfig.rules.allow.includes(persistRule)) {
                permissionConfig.rules.allow.push(persistRule)
              }
              setConfig((prev) =>
                prev
                  ? {
                      ...prev,
                      permissions: {
                        ...prev.permissions,
                        allow: prev.permissions.allow.includes(persistRule)
                          ? prev.permissions.allow
                          : [...prev.permissions.allow, persistRule],
                      },
                    }
                  : prev,
              )
              setRows((prev) => [
                ...prev,
                {
                  kind: 'notice',
                  id: nextId(),
                  text: `Saved permission rule ${persistRule} in .idrix/settings.json.`,
                },
              ])
            } catch (err) {
              setRows((prev) => [...prev, { kind: 'error', id: nextId(), text: errorText(err) }])
            }
          },
          askPermission: (request) =>
            requestPermission({
              tool: request.tool,
              target: request.target,
              description: request.description,
              allowPersist: request.allowPersist,
              ...(request.preview !== undefined ? { preview: request.preview } : {}),
              ...(request.largeEdit !== undefined ? { largeEdit: request.largeEdit } : {}),
            }),
          events: {
            onTextDelta: (delta) => {
              setRows((prev) =>
                prev.map((r) =>
                  r.id === assistantRowId && r.kind === 'assistant'
                    ? { ...r, text: r.text + delta }
                    : r,
                ),
              )
            },
            onToolCall: () => {
              setRows((prev) =>
                prev.map((r) =>
                  r.id === assistantRowId && r.kind === 'assistant'
                    ? { ...r, streaming: false }
                    : r,
                ),
              )
            },
          },
          onToolStart: ({ toolCallId, tool, target }) => {
            setRows((prev) => [
              ...prev,
              { kind: 'tool', id: toolCallId, tool, target, status: 'running' },
            ])
          },
          onToolOutput: ({ toolCallId, chunk }) => {
            setRows((prev) =>
              prev.map((r) =>
                r.id === toolCallId && r.kind === 'tool'
                  ? { ...r, detail: (r.detail ?? '') + chunk }
                  : r,
              ),
            )
          },
          onToolEnd: ({ outcome, target }) => {
            const status = outcome.denied
              ? 'denied'
              : outcome.result.type === 'error'
                ? 'failed'
                : 'done'
            const detail =
              outcome.denied || outcome.result.type === 'error'
                ? (outcome.error ?? (outcome.result.type === 'error' ? outcome.result.error : ''))
                : undefined

            setRows((prev) => {
              const existing = prev.find((r) => r.id === outcome.toolCallId && r.kind === 'tool')
              if (!existing) {
                return [
                  ...prev,
                  {
                    kind: 'tool',
                    id: outcome.toolCallId,
                    tool: outcome.toolName,
                    target,
                    status,
                    ...(detail ? { detail } : {}),
                  },
                ]
              }
              return prev.map((r) =>
                r.id === outcome.toolCallId && r.kind === 'tool'
                  ? {
                      ...r,
                      status,
                      ...(target ? { target } : {}),
                      ...(detail ? { detail: r.detail ? `${r.detail}\n${detail}` : detail } : {}),
                    }
                  : r,
              )
            })
          },
        })

        setRows((prev) =>
          prev.map((r) =>
            r.id === assistantRowId && r.kind === 'assistant'
              ? { ...r, text: result.text, streaming: false }
              : r,
          ),
        )

        if (result.text) {
          session.append({ role: 'assistant', content: result.text })
          messages.push({ role: 'assistant', content: result.text })
        }
        historyRef.current = messages.slice(1)

        if (result.usage.totalTokens > 0) {
          const used = fallback.activeModel
          const estimate = estimateUsageCost(result.usage, used.capabilities)
          session.recordUsage({
            provider: used.providerName,
            model: used.modelId,
            inputTokens: result.usage.inputTokens,
            outputTokens: result.usage.outputTokens,
            totalTokens: result.usage.totalTokens,
            costUSD: estimate.costUSD,
            free: estimate.free,
          })
          setCostLabel(formatCostLabel(session.usage()))
        }

        if (result.aborted) {
          setRows((prev) => [
            ...prev,
            {
              kind: 'notice',
              id: nextId(),
              text: 'Interrupted. No partial files were left behind.',
            },
          ])
        }
        if (result.hitStepLimit) {
          setRows((prev) => [
            ...prev,
            {
              kind: 'notice',
              id: nextId(),
              text: `Stopped after ${result.steps} steps (limit ${config.limits.maxStepsPerTurn}).`,
            },
          ])
        }

        // PERM-4: a plan produced in PLAN mode waits for approval.
        if (turnMode === 'plan' && !result.aborted && result.text.trim() !== '') {
          setPendingPlan({ text: result.text })
        }
      } catch (err) {
        historyRef.current = previousHistory
        setRows((prev) => [
          ...prev,
          {
            kind: 'error',
            id: nextId(),
            text: errorText(err),
          },
        ])
      } finally {
        setBusy(false)
        abortRef.current = null
      }
    },
    [config, mode, nextId, permissionMode, props.root, requestPermission],
  )

  /** Apply a PERM-4 plan approval choice. */
  const handlePlanChoice = useCallback(
    (choice: PlanApprovalChoice) => {
      const planText = pendingPlan?.text ?? ''
      setPendingPlan(null)

      if (choice === 'edit-plan') {
        draftNonceRef.current += 1
        setDraft({ text: planText, nonce: draftNonceRef.current })
        setRows((prev) => [
          ...prev,
          { kind: 'notice', id: nextId(), text: 'Edit the plan below and submit when ready.' },
        ])
        return
      }
      if (choice === 'keep-planning') {
        setRows((prev) => [
          ...prev,
          { kind: 'notice', id: nextId(), text: 'Staying in PLAN mode.' },
        ])
        return
      }

      const next = applyPlanApproval(choice, { mode, permissionMode })
      setMode(next.mode)
      setPermissionMode(next.permissionMode)
      setRows((prev) => [
        ...prev,
        {
          kind: 'notice',
          id: nextId(),
          text:
            choice === 'auto-accept-edits'
              ? 'Switched to BUILD mode with auto-accept edits.'
              : 'Switched to BUILD mode.',
        },
      ])
    },
    [mode, nextId, pendingPlan, permissionMode],
  )

  /** Handle a submitted prompt: slash commands locally, otherwise run a turn. */
  const handleSubmit = useCallback(
    (raw: string) => {
      setDraft(null)
      const command = parseSlashCommand(raw)
      if (!command) {
        void runTurn(raw)
        return
      }

      const notice = (text: string): void => {
        setRows((prev) => [...prev, { kind: 'notice', id: nextId(), text }])
      }

      if (!config) return

      switch (command.name) {
        case 'help':
          notice(
            SLASH_COMMANDS.map(
              (c) => `/${c.name}${c.usage ? ` ${c.usage}` : ''} — ${c.description}`,
            ).join('\n'),
          )
          break
        case 'clear':
          setRows([])
          break
        case 'quit':
          exit()
          break
        case 'mode': {
          const next = command.args.toLowerCase()
          if (next === 'plan' || next === 'build') {
            setMode(next)
            setPendingPlan(null)
            notice(`Mode: ${next.toUpperCase()}`)
          } else {
            notice('Usage: /mode plan|build')
          }
          break
        }
        case 'resume': {
          const targetArg = command.args.trim()
          if (targetArg === '') {
            const list = listSessions()
            if (list.length === 0) {
              notice('No saved sessions.')
            } else {
              const lines = [
                'Saved sessions (newest first):',
                ...list.slice(0, 10).map((s) => `${s.id} — ${s.title} (${s.updatedAt})`),
                ...(list.length > 10 ? [`… ${list.length - 10} more`] : []),
                'Use /resume <id> or /resume last.',
              ]
              notice(lines.join('\n'))
            }
          } else {
            const target = targetArg === 'last' ? listSessions()[0]?.id : targetArg
            if (!target) notice('No saved sessions.')
            else restoreSession(target)
          }
          break
        }
        case 'undo': {
          const checkpoint = undoLatestCheckpoint(props.root)
          notice(
            checkpoint
              ? `Restored ${describeCheckpoint(props.root, checkpoint)}.`
              : 'Nothing to undo.',
          )
          break
        }
        case 'history': {
          const list = listProjectCheckpoints(props.root)
          if (list.length === 0) {
            notice('No file checkpoints for this project.')
          } else {
            const lines = [
              'File checkpoints (newest first):',
              ...list
                .slice(0, 20)
                .map(
                  (cp) =>
                    `${new Date(cp.timestamp).toISOString()} · ${cp.sessionId} · ${describeCheckpoint(props.root, cp)}`,
                ),
              ...(list.length > 20 ? [`… ${list.length - 20} more`] : []),
            ]
            notice(lines.join('\n'))
          }
          break
        }
        case 'rewind': {
          const target = command.args.toLowerCase() || 'both'
          if (target !== 'code' && target !== 'conversation' && target !== 'both') {
            notice('Usage: /rewind code|conversation|both')
            break
          }
          const parts: string[] = []
          if (target === 'code' || target === 'both') {
            const checkpoint = undoLatestCheckpoint(props.root)
            parts.push(
              checkpoint
                ? `code: restored ${describeCheckpoint(props.root, checkpoint)}`
                : 'code: nothing to undo',
            )
          }
          if (target === 'conversation' || target === 'both') {
            const session = sessionRef.current
            if (!session) {
              parts.push('conversation: nothing to rewind')
            } else {
              const rewound = session.rewindConversation()
              if (rewound.removed === 0) {
                parts.push('conversation: nothing to rewind')
              } else {
                const active = session.messages()
                historyRef.current = toModelMessages(active)
                setRows(rowsFromSession(active, nextId))
                setPendingPlan(null)
                parts.push(
                  `conversation: removed ${rewound.removed} message${rewound.removed === 1 ? '' : 's'}`,
                )
              }
            }
          }
          notice(`Rewound — ${parts.join('; ')}`)
          break
        }
        case 'compact': {
          const session = sessionRef.current
          if (!session) {
            notice('Nothing to compact.')
            break
          }
          const focus = command.args.trim()
          const compacted = session.compact(focus === '' ? undefined : focus)
          if (compacted.removedCount === 0) {
            notice('Nothing to compact yet (fewer than 5 active messages).')
            break
          }
          historyRef.current = toModelMessages(session.messages())
          notice(
            `Compacted ${compacted.removedCount} earlier message${compacted.removedCount === 1 ? '' : 's'} into a summary; kept ${compacted.keptCount} recent.\n${compacted.summary}`,
          )
          break
        }
        case 'cost': {
          const activeSession = sessionRef.current
          notice(
            activeSession
              ? formatCostReport(activeSession.usage())
              : 'No usage recorded in this session yet.',
          )
          break
        }
        case 'context': {
          const activeSession = sessionRef.current
          try {
            const roleName = selectRole({ mode, hasImages: false })
            const roleConfig = config.roles[roleName]
            if (!roleConfig) {
              throw new Error(
                `Unknown role "${roleName}". Configured roles: ${Object.keys(config.roles).join(', ') || '(none)'}.`,
              )
            }
            const capabilities = resolveModelCapabilities(
              config,
              roleConfig.provider,
              roleConfig.model,
            )
            const report = contextReport({
              messages: activeSession?.messages() ?? [],
              contextWindow: capabilities.contextWindow,
              systemTokens: estimateTextTokens(buildSystemPrompt({ root: props.root, mode })),
              autoCompactAt: config.limits.autoCompactAt,
              reserveTokens: config.limits.contextReserveTokens,
              modelLabel: `${roleConfig.provider}/${roleConfig.model}`,
            })
            notice(formatContextReport(report))
          } catch (err) {
            notice(errorText(err))
          }
          break
        }
        case 'model': {
          const args = command.args.trim()
          if (args === '') {
            notice(formatModelList(config))
            break
          }
          try {
            const switched = applyModelSwitch(config, args)
            setConfig(switched.config)
            notice(
              `Model for role ${switched.role} set to ${switched.provider}/${switched.model} for this session. Edit ~/.idrix/config.json to persist.`,
            )
          } catch (err) {
            notice(errorText(err))
          }
          break
        }
        case 'status': {
          notice(
            formatStatusReport({
              config,
              mode,
              permissionMode: effectivePermissionMode(permissionMode, mode),
              gates: config.gates,
              ...(sessionRef.current !== null ? { session: sessionRef.current } : {}),
            }),
          )
          break
        }
        case 'doctor': {
          notice(formatDoctorReport(runDoctor({ config, home: globalDir() })))
          break
        }
        case 'fork': {
          const activeSession = sessionRef.current
          if (!activeSession) {
            notice('Nothing to fork yet — send a message first.')
            break
          }
          try {
            const forked = activeSession.fork(command.args.trim() || undefined)
            sessionRef.current = forked
            checkpointsRef.current = new FileCheckpointStore(props.root, forked.id)
            const active = forked.messages()
            historyRef.current = toModelMessages(active)
            setRows([
              ...rowsFromSession(active, nextId),
              {
                kind: 'notice',
                id: nextId(),
                text: `Forked session ${activeSession.id} into ${forked.id} — ${forked.meta.title}.`,
              },
            ])
            setPendingPlan(null)
            setCostLabel(formatCostLabel(forked.usage()))
          } catch (err) {
            setRows((prev) => [...prev, { kind: 'error', id: nextId(), text: errorText(err) }])
          }
          break
        }
        case 'rename': {
          const activeSession = sessionRef.current
          if (!activeSession) {
            notice('No active session to rename.')
            break
          }
          const title = command.args.trim()
          if (title === '') {
            notice('Usage: /rename <title>')
            break
          }
          try {
            const nextTitle = activeSession.rename(title)
            notice(`Renamed session ${activeSession.id} to "${nextTitle}".`)
          } catch (err) {
            notice(errorText(err))
          }
          break
        }
        case 'export': {
          const activeSession = sessionRef.current
          if (!activeSession) {
            notice('No active session to export.')
            break
          }
          try {
            const target = command.args.trim()
            const exported = exportSessionToFile(activeSession, {
              root: props.root,
              ...(target !== '' ? { path: target } : {}),
            })
            notice(
              `Exported session ${activeSession.id} to ${exported.path} (${exported.bytes} bytes).`,
            )
          } catch (err) {
            setRows((prev) => [...prev, { kind: 'error', id: nextId(), text: errorText(err) }])
          }
          break
        }
        case 'init': {
          try {
            const result = initProjectMemory(props.root)
            notice(
              result.created
                ? `Created IDRIX.md at ${result.path}.`
                : `IDRIX.md already exists at ${result.path}; not overwritten.`,
            )
          } catch (err) {
            setRows((prev) => [...prev, { kind: 'error', id: nextId(), text: errorText(err) }])
          }
          break
        }
        default:
          notice(`Unknown command: /${command.name}. Type /help to see commands.`)
          break
      }
    },
    [config, exit, mode, nextId, permissionMode, props.root, restoreSession, runTurn],
  )

  if (configError) {
    return (
      <Box flexDirection="column">
        <Text color={palette.error}>✕ {configError}</Text>
      </Box>
    )
  }

  if (!config) {
    return <Text color={palette.dim}>Loading…</Text>
  }

  const effectiveMode = effectivePermissionMode(permissionMode, mode)

  return (
    <Box flexDirection="column">
      {rows.length === 0 && todos.length === 0 ? (
        <Launch version={props.version} sessions={sessions} projectName={projectName} />
      ) : (
        <Chat rows={rows} />
      )}

      {todos.length > 0 ? <TodoList items={todos} /> : null}

      <Box marginTop={1}>
        {pending ? (
          <Permission
            request={pending.request}
            onDecision={(choice, reason) => pending.resolve(choice, reason)}
          />
        ) : pendingPlan ? (
          <PlanApproval options={planApprovalOptions(config.gates)} onChoice={handlePlanChoice} />
        ) : (
          <PromptBox
            key={draft ? `draft-${draft.nonce}` : 'prompt'}
            mode={mode}
            busy={busy}
            root={props.root}
            {...(draft !== null ? { initialValue: draft.text } : {})}
            onSubmit={handleSubmit}
          />
        )}
      </Box>

      <StatusBar
        mode={mode}
        permissionMode={effectiveMode}
        gates={config.gates}
        {...(costLabel !== undefined ? { cost: costLabel } : {})}
      />
    </Box>
  )
}
