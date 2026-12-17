import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Text, useApp, useInput } from 'ink'

import { palette } from './ui/theme.js'
import { Launch } from './ui/Launch.js'
import { Chat, type ChatRow } from './ui/Chat.js'
import { PromptBox } from './ui/PromptBox.js'
import { StatusBar } from './ui/StatusBar.js'
import { Permission, type PermissionChoice, type PermissionRequestView } from './ui/Permission.js'

import { runToolAgent } from './agents/toolAgent.js'
import { loadConfig, type IdrixConfig } from './core/config.js'
import { type Mode } from './core/modes.js'
import { buildSystemPrompt } from './core/context.js'
import { Session, listSessions } from './core/session.js'
import { FileCheckpointStore } from './core/checkpoints.js'
import { resolveRole } from './providers/registry.js'
import { redactSecrets } from './core/redact.js'
import {
  parseSlashCommand,
  prepareUserMessage,
  SLASH_COMMANDS,
  toUserMessageContent,
} from './core/input.js'

export interface AppProps {
  root: string
  version: string
}

/** Pending permission request, resolved by the Permission component. */
interface PendingPermission {
  request: PermissionRequestView
  resolve: (choice: PermissionChoice, reason?: string) => void
}

export function App(props: AppProps): React.JSX.Element {
  const { exit } = useApp()

  const [config, setConfig] = useState<IdrixConfig | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('build')
  const [rows, setRows] = useState<ChatRow[]>([])
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<PendingPermission | null>(null)
  const [sessions] = useState(() => listSessions())

  const abortRef = useRef<AbortController | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const checkpointsRef = useRef<FileCheckpointStore | null>(null)
  const rowIdRef = useRef(0)

  const nextId = (): string => {
    rowIdRef.current += 1
    return `r${rowIdRef.current}`
  }

  useEffect(() => {
    try {
      setConfig(loadConfig(props.root))
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : String(err))
    }
  }, [props.root])

  // shift+tab toggles the mode (MODE-2).
  useInput((input, key) => {
    void input
    if (key.tab && key.shift) {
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
      session.append({ role: 'user', content: prepared.displayText })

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

      setBusy(true)
      try {
        const role = resolveRole(config, 'code')
        const system = buildSystemPrompt({ root: props.root, mode })
        const messages: import('ai').ModelMessage[] = [
          { role: 'system', content: system },
          { role: 'user', content: toUserMessageContent(prepared) },
        ]

        const result = await runToolAgent({
          model: role.model,
          root: props.root,
          mode,
          messages,
          maxSteps: config.limits.maxStepsPerTurn,
          signal: controller.signal,
          permissionConfig: { rules: config.permissions },
          session,
          checkpoint: (filePath) => {
            checkpoints.snapshot(filePath)
          },
          askPermission: (request) =>
            requestPermission({
              tool: request.tool,
              target: request.target,
              description: request.description,
              allowPersist: request.allowPersist,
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
      } catch (err) {
        const message = redactSecrets(err instanceof Error ? err.message : String(err))
        setRows((prev) => [
          ...prev,
          {
            kind: 'error',
            id: nextId(),
            text: message,
          },
        ])
      } finally {
        setBusy(false)
        abortRef.current = null
      }
    },
    [config, mode, props.root, requestPermission],
  )

  /** Handle a submitted prompt: slash commands locally, otherwise run a turn. */
  const handleSubmit = useCallback(
    (raw: string) => {
      const command = parseSlashCommand(raw)
      if (!command) {
        void runTurn(raw)
        return
      }

      const notice = (text: string): void => {
        setRows((prev) => [...prev, { kind: 'notice', id: nextId(), text }])
      }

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
            notice(`Mode: ${next.toUpperCase()}`)
          } else {
            notice('Usage: /mode plan|build')
          }
          break
        }
        default:
          notice(`Unknown command: /${command.name}. Type /help to see commands.`)
          break
      }
    },
    [exit, runTurn],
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

  return (
    <Box flexDirection="column">
      {rows.length === 0 ? (
        <Launch version={props.version} sessions={sessions} projectName={projectName} />
      ) : (
        <Chat rows={rows} />
      )}

      <Box marginTop={1}>
        {pending ? (
          <Permission
            request={pending.request}
            onDecision={(choice, reason) => pending.resolve(choice, reason)}
          />
        ) : (
          <PromptBox mode={mode} busy={busy} root={props.root} onSubmit={handleSubmit} />
        )}
      </Box>

      <StatusBar mode={mode} />
    </Box>
  )
}
