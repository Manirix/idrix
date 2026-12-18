import { existsSync, mkdirSync, readFileSync } from 'node:fs'

import {
  configSchema,
  globalConfigPath,
  globalDir,
  loadConfig,
  providerTypeSchema,
  type IdrixConfig,
  type ProviderConfig,
  type ProviderType,
} from './config.js'
import { credentialsPath, loadCredentials, removeCredential, setCredential } from './credentials.js'
import { redactSecrets } from './redact.js'
import { writeFileAtomic } from './atomic.js'
import {
  FREE_PRESETS,
  PAID_PROVIDER_PRESETS,
  providerTypeInfo,
  type ProviderPreset,
} from '../providers/presets.js'

/**
 * Provider setup helpers behind `idrix init` and `idrix providers ...`
 * (PROV-1, PROV-3, PROV-5).
 *
 * Config edits go only to `~/.idrix/config.json` and contain provider types,
 * base URLs, env-var names and role mappings — never API keys. Secrets given
 * to the wizard/CLI are written to the owner-only credentials file instead.
 */

export const KNOWN_ROLES = ['code', 'planner', 'vision', 'fast'] as const
export type KnownRole = (typeof KNOWN_ROLES)[number]

const PROVIDER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function validateProviderName(name: string): string {
  const trimmed = name.trim()
  if (trimmed === '') throw new Error('Provider name must not be empty.')
  if (!PROVIDER_NAME_PATTERN.test(trimmed)) {
    throw new Error(
      `Invalid provider name "${trimmed}". Use letters, digits, dots, dashes or underscores.`,
    )
  }
  return trimmed
}

/** Expand role flags, accepting "all" for every built-in role. */
export function normalizeRoleNames(roles: readonly string[] | undefined): KnownRole[] {
  if (!roles || roles.length === 0) return []
  const requested = new Set<(typeof KNOWN_ROLES)[number]>()
  for (const raw of roles) {
    const role = raw.trim().toLowerCase()
    if (role === '') continue
    if (role === 'all') {
      for (const name of KNOWN_ROLES) requested.add(name)
      continue
    }
    if (!(KNOWN_ROLES as readonly string[]).includes(role)) {
      throw new Error(`Unknown role "${raw}". Valid roles: ${KNOWN_ROLES.join(', ')} (or "all").`)
    }
    requested.add(role as KnownRole)
  }
  return KNOWN_ROLES.filter((role) => requested.has(role))
}

function readGlobalConfigForWrite(home: string): IdrixConfig {
  const path = globalConfigPath(home)
  if (!existsSync(path)) return configSchema.parse({})
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch (err) {
    throw new Error(`Idrix: could not parse ${path}: ${errorText(err)}`)
  }
  if (!isPlainObject(raw)) {
    throw new Error(`Idrix: ${path} must contain a JSON object.`)
  }
  const parsed = configSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ')
    throw new Error(`Idrix: invalid configuration in ${path} — ${issues}`)
  }
  return parsed.data
}

function writeGlobalConfigFile(config: IdrixConfig, home: string): string {
  if (!existsSync(home)) mkdirSync(home, { recursive: true, mode: 0o700 })
  const path = globalConfigPath(home)
  writeFileAtomic(path, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  return path
}

export function allProviderPresets(): ProviderPreset[] {
  return [...FREE_PRESETS, ...PAID_PROVIDER_PRESETS]
}

/** Resolve a preset by id, provider type or suggested provider name. */
export function findAnyPreset(idOrType: string): ProviderPreset | undefined {
  const key = idOrType.trim().toLowerCase()
  if (key === '') return undefined
  const all = allProviderPresets()
  const byId = all.find((preset) => preset.id.toLowerCase() === key)
  if (byId) return byId
  const byName = all.find((preset) => preset.name.toLowerCase() === key)
  if (byName) return byName
  // Label words (e.g. "kimi" from "Moonshot / Kimi") are handy aliases.
  const byLabelWord = all.find((preset) =>
    preset.label
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .includes(key),
  )
  if (byLabelWord) return byLabelWord
  // Prefer a free preset when a type has both free and paid templates.
  return (
    all.find((preset) => preset.type === key && preset.free) ??
    all.find((preset) => preset.type === key)
  )
}

export function defaultModelForType(type: ProviderType): string | undefined {
  const free = FREE_PRESETS.find((preset) => preset.type === type)
  if (free) return free.model
  return PAID_PROVIDER_PRESETS.find((preset) => preset.type === type)?.model
}

function providerEntry(
  type: ProviderType,
  options: { baseURL?: string; apiKeyEnv?: string },
): ProviderConfig {
  const info = providerTypeInfo(type)
  const entry: ProviderConfig = { type }
  const baseURL = options.baseURL?.trim() || info.defaultBaseUrl
  if (baseURL) entry.baseURL = baseURL
  const apiKeyEnv = options.apiKeyEnv?.trim() || info.defaultApiKeyEnv
  if (apiKeyEnv) entry.apiKeyEnv = apiKeyEnv
  return entry
}

export interface AddProviderOptions {
  name: string
  type: ProviderType
  baseURL?: string
  apiKeyEnv?: string
  model?: string
  /** Roles to point at this provider/model; ["all"] expands to all four roles. */
  roles?: string[]
  /** Replace the configured fallback chain when provided. */
  fallback?: string[]
  /** Secret to store in the 0600 credentials file (never written to config). */
  apiKey?: string
  home?: string
}

export interface ProviderChangeResult {
  config: IdrixConfig
  configPath: string
  credentialsPath: string
  providerName: string
  type: ProviderType
  model?: string
  assignedRoles: KnownRole[]
  keyStored: boolean
  warnings: string[]
}

function keyWarningFor(
  config: IdrixConfig,
  providerName: string,
  home: string,
  apiKeyProvided: boolean,
): string | undefined {
  const provider = config.providers[providerName]
  if (!provider) return undefined
  const info = providerTypeInfo(provider.type)
  if (!info.requiresKey) return undefined
  if (apiKeyProvided) return undefined
  const envName = provider.apiKeyEnv ?? info.defaultApiKeyEnv
  if (envName && process.env[envName]?.trim()) return undefined
  try {
    if (loadCredentials(home)[providerName] !== undefined) return undefined
  } catch {
    return `Credentials file ${credentialsPath(home)} could not be read.`
  }
  return envName
    ? `No API key configured yet for "${providerName}". Set ${envName} or store one with "idrix providers add ${providerName} --key-stdin".`
    : `No API key configured yet for "${providerName}". Add an apiKeyEnv to its config entry or store a key.`
}

export function addProvider(options: AddProviderOptions): ProviderChangeResult {
  const home = options.home ?? globalDir()
  const name = validateProviderName(options.name)
  const typeResult = providerTypeSchema.safeParse(options.type)
  if (!typeResult.success) {
    throw new Error(
      `Unknown provider type "${String(options.type)}". Valid types: ${providerTypeSchema.options.join(', ')}.`,
    )
  }
  const type = typeResult.data
  const baseURL = options.baseURL?.trim() || undefined
  if (type === 'openai-compatible' && !baseURL) {
    throw new Error(
      'Provider type "openai-compatible" needs a base URL, e.g. --base-url https://host/v1.',
    )
  }
  const apiKeyEnv = options.apiKeyEnv?.trim() || undefined
  const assignedRoles = normalizeRoleNames(options.roles)
  const model = options.model?.trim() || defaultModelForType(type)
  if (assignedRoles.length > 0 && !model) {
    throw new Error(`Provide --model for provider "${name}" before assigning roles.`)
  }

  const base = readGlobalConfigForWrite(home)
  const entry = providerEntry(type, {
    ...(baseURL !== undefined ? { baseURL } : {}),
    ...(apiKeyEnv !== undefined ? { apiKeyEnv } : {}),
  })
  const providers = { ...base.providers, [name]: entry }
  const roles = { ...base.roles }
  for (const role of assignedRoles) {
    roles[role] = { provider: name, model: model! }
  }
  const fallback =
    options.fallback === undefined
      ? base.fallback
      : options.fallback.map((item) => item.trim()).filter((item) => item !== '')

  const next = configSchema.parse({ ...base, providers, roles, fallback })
  const configPath = writeGlobalConfigFile(next, home)

  let keyStored = false
  const key = options.apiKey?.trim()
  if (key !== undefined && key !== '') {
    setCredential(name, key, home)
    keyStored = true
  }

  const warning = keyWarningFor(next, name, home, keyStored)
  return {
    config: next,
    configPath,
    credentialsPath: credentialsPath(home),
    providerName: name,
    type,
    ...(model !== undefined ? { model } : {}),
    assignedRoles,
    keyStored,
    warnings: warning ? [warning] : [],
  }
}

export interface RemoveProviderResult {
  config: IdrixConfig
  configPath: string
  providerName: string
  removedRoles: KnownRole[]
  removedFallbackEntries: string[]
  removedKey: boolean
}

export function removeProvider(
  name: string,
  options: { forgetKey?: boolean; home?: string } = {},
): RemoveProviderResult {
  const home = options.home ?? globalDir()
  const providerName = validateProviderName(name)
  const base = readGlobalConfigForWrite(home)
  if (!(providerName in base.providers)) {
    throw new Error(`Provider "${providerName}" is not configured.`)
  }
  const providers = { ...base.providers }
  delete providers[providerName]

  const roles: IdrixConfig['roles'] = { ...base.roles }
  const removedRoles: KnownRole[] = []
  for (const role of KNOWN_ROLES) {
    const entry = roles[role]
    if (entry?.provider === providerName) {
      delete roles[role]
      removedRoles.push(role)
    }
  }
  const removedRoleSet = new Set<string>(removedRoles)
  const removedFallbackEntries = base.fallback.filter(
    (entry) => removedRoleSet.has(entry) || entry.startsWith(`${providerName}/`),
  )
  const fallback = base.fallback.filter((entry) => !removedFallbackEntries.includes(entry))

  const next = configSchema.parse({ ...base, providers, roles, fallback })
  const configPath = writeGlobalConfigFile(next, home)
  let removedKey = false
  if (options.forgetKey) removedKey = removeCredential(providerName, home)

  return {
    config: next,
    configPath,
    providerName,
    removedRoles,
    removedFallbackEntries,
    removedKey,
  }
}

export interface ListProvidersOptions {
  home?: string
  env?: NodeJS.ProcessEnv
}

/** Human-readable provider, role and fallback list. Never prints key values. */
export function formatProvidersList(
  config: IdrixConfig,
  options: ListProvidersOptions = {},
): string {
  const home = options.home ?? globalDir()
  const env = options.env ?? process.env
  let stored: Record<string, string> = {}
  let credentialsError = false
  try {
    stored = loadCredentials(home)
  } catch {
    credentialsError = true
  }

  const lines: string[] = []
  const providerNames = Object.keys(config.providers).sort()
  if (providerNames.length === 0) {
    lines.push('No providers configured. Run "idrix init" or "idrix providers add".')
  } else {
    lines.push('Providers:')
    for (const name of providerNames) {
      const provider = config.providers[name]!
      const info = providerTypeInfo(provider.type)
      const envName = provider.apiKeyEnv ?? info.defaultApiKeyEnv
      const baseURL = provider.baseURL ?? info.defaultBaseUrl
      let keyStatus: string
      if (provider.apiKey !== undefined && provider.apiKey.trim() !== '') {
        keyStatus = 'key in config (discouraged; move it to credentials)'
      } else if (Object.prototype.hasOwnProperty.call(stored, name)) {
        keyStatus = 'key stored in credentials file'
      } else if (envName !== undefined && env[envName]?.trim()) {
        keyStatus = `key from $${envName}`
      } else if (envName !== undefined) {
        keyStatus = `key missing (set $${envName})`
      } else {
        keyStatus = info.requiresKey ? 'key missing' : 'no key needed'
      }
      if (credentialsError && provider.apiKey === undefined) {
        keyStatus = `credentials file could not be read at ${credentialsPath(home)}`
      }
      lines.push(
        `  ${name}  type=${provider.type}` +
          `${baseURL ? `  baseURL=${baseURL}` : ''}` +
          `  apiKeyEnv=${envName ?? '-'}  ${keyStatus}`,
      )
    }
  }

  lines.push('Roles:')
  const roleNames = [
    ...KNOWN_ROLES.filter((role) => config.roles[role] !== undefined),
    ...Object.keys(config.roles)
      .filter((role) => !(KNOWN_ROLES as readonly string[]).includes(role))
      .sort(),
  ]
  if (roleNames.length === 0) {
    lines.push('  (none)')
  } else {
    for (const role of roleNames) {
      const entry = config.roles[role]!
      lines.push(`  ${role} -> ${entry.provider}/${entry.model}`)
    }
  }
  if (config.fallback.length > 0) {
    lines.push(`Fallback: ${config.fallback.join(', ')}`)
  }
  return redactSecrets(lines.join('\n'))
}

/** Effective provider list for a project/root (layers merged). */
export function listProvidersForRoot(root: string, options: ListProvidersOptions = {}): string {
  const home = options.home ?? globalDir()
  const config = loadConfig(root, { globalDir: home })
  return formatProvidersList(config, options)
}

export interface InitFromPresetOptions {
  presetId: string
  name?: string
  model?: string
  baseURL?: string
  apiKeyEnv?: string
  roles?: string[]
  fallback?: string[]
  apiKey?: string
  home?: string
}

export interface InitFromPresetResult extends ProviderChangeResult {
  preset: ProviderPreset
}

export function initFromPreset(options: InitFromPresetOptions): InitFromPresetResult {
  const preset = findAnyPreset(options.presetId)
  if (!preset) {
    const ids = allProviderPresets()
      .map((item) => `${item.id} (${item.type})`)
      .join(', ')
    throw new Error(`Unknown preset "${options.presetId}". Available presets: ${ids}.`)
  }
  const roles = options.roles === undefined || options.roles.length === 0 ? ['all'] : options.roles
  const result = addProvider({
    name: options.name?.trim() || preset.name,
    type: preset.type,
    ...(options.baseURL !== undefined
      ? { baseURL: options.baseURL }
      : preset.baseURL !== undefined
        ? { baseURL: preset.baseURL }
        : {}),
    ...(options.apiKeyEnv !== undefined
      ? { apiKeyEnv: options.apiKeyEnv }
      : preset.apiKeyEnv !== undefined
        ? { apiKeyEnv: preset.apiKeyEnv }
        : {}),
    model: options.model?.trim() || preset.model,
    roles,
    ...(options.fallback !== undefined ? { fallback: options.fallback } : {}),
    ...(options.apiKey !== undefined ? { apiKey: options.apiKey } : {}),
    ...(options.home !== undefined ? { home: options.home } : {}),
  })
  return { ...result, preset }
}

export interface InitPrompter {
  ask(question: string): Promise<string>
  print(text: string): void
}

/**
 * Interactive setup wizard. Shows the free-tier presets and their known
 * limits, optionally stores an API key in the credentials file, then writes
 * the chosen provider and role mappings to the global config.
 */
export async function runInitWizard(
  prompter: InitPrompter,
  options: { home?: string; env?: NodeJS.ProcessEnv } = {},
): Promise<InitFromPresetResult | null> {
  const home = options.home ?? globalDir()
  const env = options.env ?? process.env

  prompter.print('Idrix setup — choose a provider preset:')
  FREE_PRESETS.forEach((preset, index) => {
    const keyNote = preset.needsKey
      ? `needs ${preset.apiKeyEnv ?? providerTypeInfo(preset.type).defaultApiKeyEnv ?? 'API key'}`
      : 'no API key needed'
    prompter.print(
      `  ${index + 1}) ${preset.label}\n     model: ${preset.model} · ${keyNote} · free\n     ${preset.notes}`,
    )
  })
  prompter.print('  q) Quit without changes')
  prompter.print('Paid providers can be added later with "idrix providers add".')

  let selected: ProviderPreset | undefined
  for (let attempts = 0; attempts < 10 && !selected; attempts++) {
    const answer = (await prompter.ask(`Choose a free setup [1-${FREE_PRESETS.length} or q]:`))
      .trim()
      .toLowerCase()
    if (answer === 'q' || answer === 'quit' || answer === 'exit') return null
    if (answer === '') continue
    const number = Number(answer)
    if (Number.isInteger(number) && number >= 1 && number <= FREE_PRESETS.length) {
      selected = FREE_PRESETS[number - 1]
      break
    }
    const byId = FREE_PRESETS.find((preset) => preset.id === answer)
    if (byId) {
      selected = byId
      break
    }
    prompter.print(`Please choose 1-${FREE_PRESETS.length} or q.`)
  }
  if (!selected) throw new Error('No valid setup choice was made.')

  let apiKey: string | undefined
  const envName =
    selected.apiKeyEnv ?? providerTypeInfo(selected.type).defaultApiKeyEnv ?? undefined
  if (selected.needsKey) {
    const fromEnv = envName !== undefined ? env[envName] : undefined
    if (fromEnv !== undefined && fromEnv.trim() !== '') {
      prompter.print(`Using ${envName} from the environment; no key needs to be stored.`)
    } else {
      const entered = (
        await prompter.ask(
          `Paste your ${selected.label} API key (leave blank to set ${envName ?? 'apiKeyEnv'} later):`,
        )
      ).trim()
      if (entered !== '') {
        apiKey = entered
      } else {
        prompter.print(
          `No key stored. Set ${envName ?? 'apiKeyEnv'} in your environment or run "idrix providers add ${selected.name} --key-stdin".`,
        )
      }
    }
  }

  const result = initFromPreset({
    presetId: selected.id,
    ...(apiKey !== undefined ? { apiKey } : {}),
    home,
  })

  prompter.print(
    `Configured provider "${result.providerName}" (${result.type}) with model ${result.model ?? '(per role)'}.`,
  )
  prompter.print(
    `Roles: ${result.assignedRoles
      .map((role) => `${role} -> ${result.providerName}/${result.model}`)
      .join(', ')}.`,
  )
  prompter.print(`Saved config to ${result.configPath} (no API keys are written to config).`)
  if (result.keyStored) {
    prompter.print(`Stored the API key in ${result.credentialsPath} with owner-only permissions.`)
  }
  for (const warning of result.warnings) prompter.print(`Warning: ${warning}`)
  prompter.print('Setup complete. Run "idrix" to start.')
  return result
}
