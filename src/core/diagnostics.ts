import { existsSync, statSync } from 'node:fs'

import { globalConfigPath, globalDir, type IdrixConfig, type RoleConfig } from './config.js'
import { credentialsPath, loadCredentials } from './credentials.js'
import { formatCostReport } from './cost.js'
import { redactSecrets } from './redact.js'
import type { Session, SessionSummary } from './session.js'
import { resolveModelCapabilities } from '../providers/capabilities.js'
import { providerTypeInfo } from '../providers/presets.js'

/**
 * Phase 3 parity helpers (CFG-2 `/model`, UX-6 `/status` and `/doctor`).
 *
 * Everything here is pure or read-only so slash commands can call it from the
 * TUI and tests can exercise it without spawning Ink or touching the network.
 * Keys are only ever reported as present/absent, never printed.
 */

export interface ModelSwitch {
  role: string
  provider: string
  model: string
}

export type ModelSwitchParse = { ok: true; value: ModelSwitch } | { ok: false; error: string }

/**
 * Parse `/model` arguments:
 *   `<provider>/<model>`            → switch the `code` role
 *   `<role> <provider>/<model>`     → switch a named role
 */
export function parseModelSwitch(args: string): ModelSwitchParse {
  const tokens = args
    .trim()
    .split(/\s+/)
    .filter((token) => token !== '')
  if (tokens.length === 0) {
    return { ok: false, error: 'Usage: /model [role] <provider>/<model>' }
  }
  if (tokens.length > 2) {
    return {
      ok: false,
      error:
        'Usage: /model [role] <provider>/<model>. The model id may contain "/" but not spaces.',
    }
  }
  let role = 'code'
  let spec: string
  if (tokens.length === 1) {
    spec = tokens[0]!
  } else {
    role = tokens[0]!.toLowerCase()
    spec = tokens[1]!
  }
  const slash = spec.indexOf('/')
  if (slash <= 0 || slash === spec.length - 1) {
    return {
      ok: false,
      error: `Invalid model "${spec}". Use provider/model, e.g. openrouter/openrouter/free.`,
    }
  }
  const provider = spec.slice(0, slash)
  const model = spec.slice(slash + 1)
  if (model.trim() === '') {
    return { ok: false, error: `Invalid model "${spec}". Model id must not be empty.` }
  }
  return { ok: true, value: { role, provider, model } }
}

export interface ModelSwitchResult {
  config: IdrixConfig
  role: string
  provider: string
  model: string
}

/** Apply a `/model` switch to an in-memory config (session-scoped). */
export function applyModelSwitch(config: IdrixConfig, args: string): ModelSwitchResult {
  const parsed = parseModelSwitch(args)
  if (!parsed.ok) throw new Error(parsed.error)
  const { role, provider, model } = parsed.value
  if (!(role in config.roles)) {
    throw new Error(
      `Unknown role "${role}". Configured roles: ${Object.keys(config.roles).join(', ') || '(none)'}.`,
    )
  }
  if (!(provider in config.providers)) {
    throw new Error(
      `Unknown provider "${provider}". Configured providers: ${Object.keys(config.providers).join(', ') || '(none)'}. Add one with "idrix providers add ${provider} ...".`,
    )
  }
  const roles: Record<string, RoleConfig> = {
    ...config.roles,
    [role]: { provider, model },
  }
  return {
    config: { ...config, roles },
    role,
    provider,
    model,
  }
}

/** `/model` with no arguments: show configured roles and providers. */
export function formatModelList(config: IdrixConfig): string {
  const lines = ['Model roles:']
  const roleNames = Object.keys(config.roles)
  if (roleNames.length === 0) lines.push('  (none)')
  for (const role of roleNames) {
    const entry = config.roles[role]!
    lines.push(`  ${role} -> ${entry.provider}/${entry.model}`)
  }
  const providers = Object.keys(config.providers)
  lines.push(
    providers.length > 0
      ? `Providers: ${providers.join(', ')}`
      : 'Providers: (none configured — run "idrix init")',
  )
  lines.push('Switch for this session: /model [role] provider/model')
  return redactSecrets(lines.join('\n'))
}

export interface StatusReportOptions {
  config: IdrixConfig
  mode: 'plan' | 'build'
  permissionMode: string
  gates: string
  session?: Session
  /** Summary from listSessions(), when available (before first message). */
  sessionSummary?: SessionSummary
}

/** UX-6 — `/status` overview: mode, session, roles and usage. */
export function formatStatusReport(options: StatusReportOptions): string {
  const lines: string[] = [
    'Status:',
    `  Mode: ${options.mode.toUpperCase()} · permissions: ${options.permissionMode} · gates: ${options.gates}`,
  ]
  if (options.session) {
    const meta = options.session.meta
    lines.push(
      `  Session: ${meta.id} — ${meta.title} (${options.session.messages().length} messages)`,
    )
    const usage = options.session.usage()
    const usageText =
      usage.records.length === 0
        ? 'none recorded yet'
        : formatCostReport(usage)
            .split('\n')
            .slice(1, 5)
            .map((line) => line.trim())
            .join(' · ')
    lines.push(`  Usage: ${usageText}`)
  } else if (options.sessionSummary) {
    lines.push(
      `  Session: ${options.sessionSummary.id} — ${options.sessionSummary.title} (${options.sessionSummary.messageCount} messages)`,
    )
  } else {
    lines.push('  Session: (none yet — send a message to start one)')
  }
  lines.push(formatModelList(options.config))
  lines.push('  Provider health: run /doctor')
  return redactSecrets(lines.join('\n'))
}

export type DoctorCheckStatus = 'ok' | 'warn' | 'fail'

export interface DoctorCheck {
  name: string
  status: DoctorCheckStatus
  detail: string
}

export interface DoctorReport {
  ok: boolean
  checks: DoctorCheck[]
}

export interface DoctorOptions {
  config: IdrixConfig
  home?: string
  env?: NodeJS.ProcessEnv
  /** Override for tests; defaults to process.versions.node. */
  nodeVersion?: string
}

function providerHasKey(
  provider: {
    apiKey?: string
    apiKeyEnv?: string
  },
  providerName: string,
  envVar: string | undefined,
  stored: Record<string, string>,
  env: NodeJS.ProcessEnv,
): boolean {
  if (provider.apiKey !== undefined && provider.apiKey.trim() !== '') return true
  if (envVar !== undefined && (env[envVar] ?? '').trim() !== '') return true
  return stored[providerName] !== undefined
}

/** UX-6 — `/doctor`: read-only environment, config, provider and key checks. */
export function runDoctor(options: DoctorOptions): DoctorReport {
  const home = options.home ?? globalDir()
  const env = options.env ?? process.env
  const checks: DoctorCheck[] = []

  const nodeVersion = options.nodeVersion ?? process.versions.node
  const major = Number.parseInt(nodeVersion.split('.')[0] ?? '', 10)
  checks.push({
    name: 'node',
    status: Number.isFinite(major) && major >= 20 ? 'ok' : 'fail',
    detail: `Node ${nodeVersion}${Number.isFinite(major) && major >= 20 ? '' : ' (Node 20+ required)'}`,
  })

  let stored: Record<string, string> = {}
  let credentialsError: string | undefined
  try {
    stored = loadCredentials(home)
  } catch (err) {
    credentialsError = err instanceof Error ? err.message : String(err)
  }

  const providerNames = Object.keys(options.config.providers).sort()
  checks.push({
    name: 'config',
    status: providerNames.length > 0 ? 'ok' : 'warn',
    detail:
      providerNames.length > 0
        ? `${providerNames.length} provider${providerNames.length === 1 ? '' : 's'} configured (${credentialsPath(home)})`
        : `No providers configured in ${globalConfigPath(home)}; run "idrix init" or "idrix providers add"`,
  })

  for (const name of providerNames) {
    const provider = options.config.providers[name]!
    const info = providerTypeInfo(provider.type)
    if (!info.requiresKey) {
      checks.push({
        name: `provider:${name}`,
        status: 'ok',
        detail: `${provider.type} (no API key required)`,
      })
      continue
    }
    const envVar = provider.apiKeyEnv?.trim() || info.defaultApiKeyEnv
    const hasKey = providerHasKey(provider, name, envVar, stored, env)
    const unreadable = credentialsError !== undefined ? '; credentials file unreadable' : ''
    checks.push({
      name: `provider:${name}`,
      status: hasKey ? 'ok' : 'fail',
      detail: hasKey
        ? `${provider.type} (API key available)`
        : `${provider.type} (missing API key — set ${envVar ?? 'apiKeyEnv'} or store one with "idrix providers add ${name} --key-stdin"${unreadable})`,
    })
  }

  const roleNames = Object.keys(options.config.roles).sort()
  if (roleNames.length === 0) {
    checks.push({ name: 'roles', status: 'fail', detail: 'No model roles configured.' })
  }
  for (const role of roleNames) {
    const entry = options.config.roles[role]!
    const provider = options.config.providers[entry.provider]
    if (!provider) {
      checks.push({
        name: `role:${role}`,
        status: 'fail',
        detail: `references unknown provider "${entry.provider}"`,
      })
      continue
    }
    const capabilities = resolveModelCapabilities(options.config, entry.provider, entry.model)
    const missing: string[] = []
    if (!capabilities.tools) missing.push('tools')
    if (!capabilities.streaming) missing.push('streaming')
    const label = `${entry.provider}/${entry.model}`
    checks.push({
      name: `role:${role}`,
      status: missing.length === 0 ? 'ok' : 'fail',
      detail:
        missing.length === 0
          ? `${label} (context ${capabilities.contextWindow.toLocaleString('en-US')}${capabilities.vision ? ', vision' : ''})`
          : `${label} is missing required capability: ${missing.join(', ')} (override under models["${label}"])`,
    })
  }

  const credFile = credentialsPath(home)
  if (credentialsError !== undefined) {
    checks.push({
      name: 'credentials',
      status: 'fail',
      detail: `could not read ${credFile}: ${credentialsError}`,
    })
  } else if (!existsSync(credFile)) {
    checks.push({
      name: 'credentials',
      status: 'ok',
      detail: 'no credentials file yet (environment variables or keyless providers can be used)',
    })
  } else {
    let modeOk = true
    let modeNote = ''
    if (process.platform !== 'win32') {
      try {
        const mode = statSync(credFile).mode & 0o777
        modeOk = (mode & 0o077) === 0
        modeNote = modeOk ? '' : ` — permissions ${mode.toString(8)} should be 600`
      } catch {
        modeOk = false
        modeNote = ' — could not read file permissions'
      }
    }
    checks.push({
      name: 'credentials',
      status: modeOk ? 'ok' : 'fail',
      detail: `${credFile}${modeNote}`,
    })
  }

  const ok = checks.every((check) => check.status !== 'fail')
  return { ok, checks }
}

export function formatDoctorReport(report: DoctorReport): string {
  const lines = ['Doctor:']
  for (const check of report.checks) {
    const mark = check.status === 'ok' ? '✓' : check.status === 'warn' ? '!' : '✗'
    lines.push(`  ${mark} ${check.name}: ${check.detail}`)
  }
  lines.push(
    report.ok ? 'All critical checks passed.' : 'Some checks failed; fix the ✗ items above.',
  )
  return redactSecrets(lines.join('\n'))
}
