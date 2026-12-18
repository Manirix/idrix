import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { configSchema } from '../src/core/config.js'
import { buildSystemPrompt } from '../src/core/context.js'
import {
  contextReport,
  formatContextReport,
  type ContextReport,
} from '../src/core/contextBudget.js'
import { setCredential } from '../src/core/credentials.js'
import {
  applyModelSwitch,
  formatDoctorReport,
  formatModelList,
  formatStatusReport,
  parseModelSwitch,
  runDoctor,
} from '../src/core/diagnostics.js'
import { appendTurnContext, prepareUserMessage, toUserMessageContent } from '../src/core/input.js'
import { clearRegisteredSecrets } from '../src/core/redact.js'
import {
  Session,
  exportSessionToFile,
  listSessions,
  sessionToMarkdown,
  type SessionMessage,
} from '../src/core/session.js'
import { formatTodoPromptContext } from '../src/core/todo.js'

const tempDirs: string[] = []

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  clearRegisteredSecrets()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('session fork, rename and export (SESS-3)', () => {
  let root: string
  let home: string
  let previousHome: string | undefined

  beforeEach(() => {
    root = tempDir('idrix-sess3-root-')
    home = tempDir('idrix-sess3-home-')
    previousHome = process.env.IDRIX_HOME
    process.env.IDRIX_HOME = home
  })

  afterEach(() => {
    if (previousHome === undefined) delete process.env.IDRIX_HOME
    else process.env.IDRIX_HOME = previousHome
  })

  it('renames via an append-only title record and survives reload and listing', () => {
    const session = Session.create(root, 'first question')
    session.append({ role: 'user', content: 'first question' })
    session.append({ role: 'assistant', content: 'first answer' })

    expect(session.rename('  Auth refactor  ')).toBe('Auth refactor')
    expect(session.meta.title).toBe('Auth refactor')

    const reloaded = Session.load(session.id)
    expect(reloaded.meta.title).toBe('Auth refactor')
    expect(listSessions().find((item) => item.id === session.id)?.title).toBe('Auth refactor')
    expect(reloaded.messages().map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(session.rawMessages().some((m) => m.meta?.kind === 'title')).toBe(true)
    expect(() => session.rename('   ')).toThrow(/must not be empty/i)
    const redactedTitle = session.rename('api_key = "supersecretvalue123"')
    expect(redactedTitle).toContain('[REDACTED]')
    expect(readFileSync(join(home, 'sessions', `${session.id}.jsonl`), 'utf8')).not.toContain(
      'supersecretvalue123',
    )
  })

  it('forks into an independent session with copied messages and its own title', () => {
    const original = Session.create(root, 'original task')
    original.append({ role: 'user', content: 'original task' })
    original.append({ role: 'assistant', content: 'original answer' })

    const forked = original.fork('Experiment')
    expect(forked.id).not.toBe(original.id)
    expect(forked.meta.title).toBe('Experiment')
    expect(forked.messages().map((m) => m.content)).toEqual(['original task', 'original answer'])

    forked.append({ role: 'user', content: 'fork-only message' })
    expect(original.messages().map((m) => m.content)).toEqual(['original task', 'original answer'])
    expect(forked.messages().map((m) => m.content)).toEqual([
      'original task',
      'original answer',
      'fork-only message',
    ])

    const second = original.fork()
    expect(second.meta.title).toBe('original task (fork)')
    expect(listSessions().map((item) => item.id)).toEqual(
      expect.arrayContaining([original.id, forked.id, second.id]),
    )
  })

  it('exports Markdown to the default filename and an explicit path', () => {
    const session = Session.create(root, 'export task')
    session.append({ role: 'user', content: 'export task' })
    session.append({ role: 'assistant', content: 'all done' })

    const markdown = sessionToMarkdown(session)
    expect(markdown).toContain('# export task')
    expect(markdown).toContain('## User')
    expect(markdown).toContain('## Assistant')
    expect(markdown).toContain('all done')

    const exported = exportSessionToFile(session, { root })
    expect(exported.path).toBe(join(root, `idrix-session-${session.id}.md`))
    expect(exported.bytes).toBeGreaterThan(0)
    expect(readFileSync(exported.path, 'utf8')).toContain('all done')

    const custom = exportSessionToFile(session, { root, path: 'out/chat.md' })
    expect(custom.path).toBe(join(root, 'out', 'chat.md'))
    expect(existsSync(custom.path)).toBe(true)
  })
})

describe('prompt-cache layout (CTX-2)', () => {
  it('keeps the system prompt stable and appends changing todo context to the newest user turn', () => {
    const root = tempDir('idrix-promptcache-')
    const system1 = buildSystemPrompt({ root, mode: 'build' })
    const system2 = buildSystemPrompt({ root, mode: 'build' })
    expect(system1).toBe(system2)
    expect(system1).not.toContain('Current task list')

    const context1 = formatTodoPromptContext([{ content: 'step one', status: 'pending' }])
    const context2 = formatTodoPromptContext([
      { content: 'step one', status: 'completed' },
      { content: 'step two', status: 'in_progress' },
    ])
    expect(context1).toContain('Current task list:\n☐ step one')
    expect(context2).toContain('step two')

    const firstUser = appendTurnContext('do the work', context1)
    expect(firstUser).toBe(`do the work\n\n${context1}`)

    // Two consecutive turns as sent to the model.
    const turn1 = [
      { role: 'system', content: system1 },
      { role: 'user', content: firstUser },
    ]
    const turn2 = [
      { role: 'system', content: system2 },
      { role: 'user', content: firstUser },
      { role: 'assistant', content: 'done with step one' },
      { role: 'user', content: appendTurnContext('next', context2) },
    ]
    expect(turn1[0]?.content).toBe(turn2[0]?.content)
    expect(String(turn2[turn2.length - 1]?.content)).toContain('step two')
    expect(appendTurnContext('plain', undefined)).toBe('plain')
  })

  it('keeps image parts and appends dynamic context to the text part', () => {
    const root = tempDir('idrix-promptcache-img-')
    writeFileSync(join(root, 'shot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const prepared = prepareUserMessage('describe shot.png', root)
    const context = formatTodoPromptContext([{ content: 'inspect image', status: 'in_progress' }])
    const content = appendTurnContext(toUserMessageContent(prepared), context)
    expect(Array.isArray(content)).toBe(true)
    const parts = content as Array<{ type: string; text?: string }>
    expect(parts.find((part) => part.type === 'text')?.text).toContain('Current task list')
    expect(parts.find((part) => part.type === 'text')?.text).toContain('inspect image')
    expect(parts.some((part) => part.type === 'image')).toBe(true)
  })
})

describe('context usage report (CTX-1)', () => {
  it('estimates conversation plus system tokens against the model window and budget', () => {
    const messages: SessionMessage[] = [
      { role: 'user', content: 'a'.repeat(400), ts: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'b'.repeat(200), ts: '2026-01-01T00:00:01.000Z' },
    ]
    const report = contextReport({
      messages,
      contextWindow: 1000,
      systemTokens: 100,
      autoCompactAt: 0.8,
      reserveTokens: 200,
      modelLabel: 'p/m',
    })
    // (400/4 + 4) + (200/4 + 4) = 158 session tokens
    expect(report.sessionTokens).toBe(158)
    expect(report.usedTokens).toBe(258)
    expect(report.budgetTokens).toBe(800)
    expect(report.remainingTokens).toBe(542)
    expect(report.percentUsed).toBeCloseTo(25.8, 5)
    expect(report.overBudget).toBe(false)
    expect(report.messageCount).toBe(2)

    const capped = contextReport({
      messages,
      contextWindow: 1000,
      systemTokens: 100,
      autoCompactAt: 0.9,
      reserveTokens: 300,
    })
    expect(capped.budgetTokens).toBe(700)

    const text = formatContextReport(report)
    expect(text).toContain('Context (p/m):')
    expect(text).toContain('Window: 1,000 tokens')
    expect(text).toContain('258 (26%)')
    expect(text).not.toContain('At or over')

    const over = formatContextReport({
      ...report,
      usedTokens: 900,
      overBudget: true,
    } satisfies ContextReport)
    expect(over).toContain('At or over the auto-compact threshold')
  })
})

describe('model switching (CFG-2 /model)', () => {
  const baseConfig = configSchema.parse({
    providers: {
      a: { type: 'openai-compatible', baseURL: 'http://localhost:1/v1' },
      b: { type: 'openai', baseURL: 'http://localhost:2/v1' },
    },
    roles: {
      code: { provider: 'a', model: 'm1' },
      planner: { provider: 'a', model: 'm1' },
      vision: { provider: 'a', model: 'm1' },
      fast: { provider: 'a', model: 'm1' },
    },
  })

  it('parses role + provider/model specs including model ids with slashes', () => {
    expect(parseModelSwitch('code b/org/model-2')).toEqual({
      ok: true,
      value: { role: 'code', provider: 'b', model: 'org/model-2' },
    })
    expect(parseModelSwitch('b/model-x')).toEqual({
      ok: true,
      value: { role: 'code', provider: 'b', model: 'model-x' },
    })
    expect(parseModelSwitch('').ok).toBe(false)
    expect(parseModelSwitch('bad').ok).toBe(false)
    expect(parseModelSwitch('code a/m extra').ok).toBe(false)
    expect(parseModelSwitch('a/').ok).toBe(false)
  })

  it('applies a switch to a copy of the config and validates role and provider', () => {
    const switched = applyModelSwitch(baseConfig, 'planner b/planner-model')
    expect(switched.config.roles.planner).toEqual({ provider: 'b', model: 'planner-model' })
    expect(switched.config.roles.code).toEqual({ provider: 'a', model: 'm1' })
    expect(baseConfig.roles.planner).toEqual({ provider: 'a', model: 'm1' })
    expect(() => applyModelSwitch(baseConfig, 'nope b/m')).toThrow(/Unknown role/)
    expect(() => applyModelSwitch(baseConfig, 'code z/m')).toThrow(/Unknown provider/)

    const list = formatModelList(baseConfig)
    expect(list).toContain('code -> a/m1')
    expect(list).toContain('Providers: a, b')
    expect(list).toContain('/model [role] provider/model')
  })
})

describe('status and doctor commands (UX-6)', () => {
  it('formats mode, session, roles and usage in /status', () => {
    const home = tempDir('idrix-status-home-')
    const root = tempDir('idrix-status-root-')
    const previousHome = process.env.IDRIX_HOME
    process.env.IDRIX_HOME = home
    try {
      const session = Session.create(root, 'Fix the bug')
      session.append({ role: 'user', content: 'Fix the bug' })
      session.recordUsage({
        provider: 'p',
        model: 'm',
        inputTokens: 1000,
        outputTokens: 200,
        totalTokens: 1200,
        costUSD: 0.01,
        free: false,
      })
      const config = configSchema.parse({
        providers: { p: { type: 'ollama' } },
        roles: {
          code: { provider: 'p', model: 'm' },
          planner: { provider: 'p', model: 'm' },
          vision: { provider: 'p', model: 'm' },
          fast: { provider: 'p', model: 'm' },
        },
      })
      const text = formatStatusReport({
        config,
        mode: 'plan',
        permissionMode: 'plan',
        gates: 'strict',
        session,
      })
      expect(text).toContain('Mode: PLAN')
      expect(text).toContain('permissions: plan')
      expect(text).toContain('gates: strict')
      expect(text).toContain(`Session: ${session.id}`)
      expect(text).toContain('Fix the bug')
      expect(text).toContain('code -> p/m')
      expect(text).toContain('1200')

      const empty = formatStatusReport({
        config,
        mode: 'build',
        permissionMode: 'default',
        gates: 'normal',
      })
      expect(empty).toContain('(none yet')

      const fresh = Session.create(root, 'No usage yet')
      fresh.append({ role: 'user', content: 'No usage yet' })
      const noUsage = formatStatusReport({
        config,
        mode: 'build',
        permissionMode: 'default',
        gates: 'normal',
        session: fresh,
      })
      expect(noUsage).toContain('Usage: none recorded yet')
    } finally {
      if (previousHome === undefined) delete process.env.IDRIX_HOME
      else process.env.IDRIX_HOME = previousHome
    }
  })

  it('runs read-only doctor checks and never prints key values', () => {
    const home = tempDir('idrix-doctor-home-')
    const secret = 'sk-doctor-secret-1234567890'
    const envSecret = 'sk-env-secret-abcdef123456'
    const defaultEnvSecret = 'sk-default-env-secret-abcdef123456'
    setCredential('b', secret, home)
    const config = configSchema.parse({
      providers: {
        a: { type: 'deepseek', baseURL: 'http://localhost:1/v1', apiKeyEnv: 'A_KEY' },
        b: { type: 'openai', baseURL: 'http://localhost:2/v1', apiKeyEnv: 'B_KEY' },
        c: { type: 'deepseek', baseURL: 'http://localhost:3/v1' },
        local: { type: 'ollama' },
      },
      roles: {
        code: { provider: 'b', model: 'gpt-4o-mini' },
        planner: { provider: 'a', model: 'custom-model' },
        vision: { provider: 'local', model: 'llama-local' },
        fast: { provider: 'b', model: 'gpt-4o-mini' },
      },
    })

    const report = runDoctor({
      config,
      home,
      env: { A_KEY: envSecret, DEEPSEEK_API_KEY: defaultEnvSecret },
      nodeVersion: '24.0.0',
    })
    expect(report.ok).toBe(true)
    expect(report.checks.find((c) => c.name === 'node')?.status).toBe('ok')
    expect(report.checks.find((c) => c.name === 'provider:a')?.detail).toContain(
      'API key available',
    )
    expect(report.checks.find((c) => c.name === 'provider:b')?.detail).toContain(
      'API key available',
    )
    expect(report.checks.find((c) => c.name === 'provider:c')?.detail).toContain(
      'API key available',
    )
    expect(report.checks.find((c) => c.name === 'provider:local')?.status).toBe('ok')
    expect(report.checks.find((c) => c.name === 'role:code')?.status).toBe('ok')

    const text = formatDoctorReport(report)
    expect(text).not.toContain(secret)
    expect(text).not.toContain(envSecret)
    expect(text).not.toContain(defaultEnvSecret)
    expect(text).toContain('All critical checks passed')

    const emptyHome = tempDir('idrix-doctor-empty-')
    const failing = runDoctor({ config, home: emptyHome, env: {}, nodeVersion: '18.20.0' })
    expect(failing.ok).toBe(false)
    expect(failing.checks.find((c) => c.name === 'node')?.status).toBe('fail')
    expect(failing.checks.find((c) => c.name === 'provider:b')?.status).toBe('fail')
    expect(failing.checks.find((c) => c.name === 'provider:b')?.detail).toContain('B_KEY')
    expect(failing.checks.find((c) => c.name === 'provider:c')?.detail).toContain(
      'DEEPSEEK_API_KEY',
    )
    expect(formatDoctorReport(failing)).toContain('Some checks failed')

    const malformedHome = tempDir('idrix-doctor-malformed-')
    writeFileSync(
      join(malformedHome, 'credentials'),
      '{"providers":{"x":"sk-should-not-leak-123456"',
      'utf8',
    )
    const malformed = runDoctor({
      config,
      home: malformedHome,
      env: { A_KEY: envSecret },
      nodeVersion: '24.0.0',
    })
    expect(malformed.ok).toBe(false)
    expect(malformed.checks.find((c) => c.name === 'credentials')?.status).toBe('fail')
    expect(malformed.checks.find((c) => c.name === 'provider:a')?.status).toBe('ok')
    const malformedText = formatDoctorReport(malformed)
    expect(malformedText).not.toContain('sk-should-not-leak-123456')
    expect(malformedText).toContain('credentials')

    const badConfig = configSchema.parse({
      providers: { local: { type: 'ollama' } },
      roles: { code: { provider: 'missing', model: 'x' } },
      models: { 'local/no-tools': { tools: false, streaming: false } },
    })
    const bad = runDoctor({ config: badConfig, home: emptyHome, env: {}, nodeVersion: '24.0.0' })
    expect(bad.ok).toBe(false)
    expect(bad.checks.find((c) => c.name === 'role:code')?.status).toBe('fail')
    expect(bad.checks.find((c) => c.name === 'role:code')?.detail).toContain('unknown provider')

    const noToolsConfig = configSchema.parse({
      providers: { local: { type: 'ollama' } },
      roles: { code: { provider: 'local', model: 'no-tools' } },
      models: { 'local/no-tools': { tools: false } },
    })
    const noTools = runDoctor({
      config: noToolsConfig,
      home: emptyHome,
      env: {},
      nodeVersion: '24.0.0',
    })
    expect(noTools.checks.find((c) => c.name === 'role:code')?.status).toBe('fail')
    expect(noTools.checks.find((c) => c.name === 'role:code')?.detail).toContain('tools')
  })
})
