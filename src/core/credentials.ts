import { chmodSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeFileAtomic } from './atomic.js'
import { globalDir, type ProviderConfig } from './config.js'
import { registerSecretValue } from './redact.js'

/**
 * Credentials store (PROV-5).
 *
 * API keys live in `~/.idrix/credentials` with mode 0600 (owner read/write
 * only) instead of in config.json, session logs or output. The file is JSON:
 *
 *   { "version": 1, "providers": { "openrouter": "sk-..." } }
 *
 * Keys are registered with the redactor as soon as they are read so provider
 * error messages and tool output never leak them. Idrix never prints keys.
 */

export interface CredentialsFile {
  version: 1
  providers: Record<string, string>
}

export function credentialsPath(home: string = globalDir()): string {
  return join(home, 'credentials')
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export function loadCredentials(home: string = globalDir()): Record<string, string> {
  const path = credentialsPath(home)
  if (!existsSync(path)) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch {
    throw new Error(`Idrix: could not parse credentials file ${path}.`)
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`Idrix: credentials file ${path} must contain a JSON object.`)
  }
  // Accept both `{ version, providers: {name: key} }` and a flat map for
  // hand-edited files, but always write the versioned shape.
  const source = isPlainObject(parsed.providers) ? parsed.providers : parsed
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(source)) {
    if (name === 'version') continue
    if (typeof value !== 'string' || value.trim() === '') continue
    out[name] = value.trim()
    registerSecretValue(value.trim())
  }
  return out
}

export function getCredential(
  providerName: string,
  home: string = globalDir(),
): string | undefined {
  return loadCredentials(home)[providerName]
}

export function setCredential(
  providerName: string,
  apiKey: string,
  home: string = globalDir(),
): string {
  const name = providerName.trim()
  const key = apiKey.trim()
  if (name === '') throw new Error('Idrix: provider name must not be empty.')
  if (key === '') throw new Error('Idrix: API key must not be empty.')

  const current = loadCredentials(home)
  const next: CredentialsFile = {
    version: 1,
    providers: { ...current, [name]: key },
  }
  if (!existsSync(home)) mkdirSync(home, { recursive: true, mode: 0o700 })
  const path = credentialsPath(home)
  writeFileAtomic(path, `${JSON.stringify(next, null, 2)}\n`, 'utf8', { mode: 0o600 })
  try {
    chmodSync(path, 0o600)
  } catch {
    // Windows has no POSIX mode bits; ACLs protect the user profile instead.
  }
  registerSecretValue(key)
  return path
}

export function removeCredential(providerName: string, home: string = globalDir()): boolean {
  const current = loadCredentials(home)
  if (!(providerName in current)) return false
  const providers = { ...current }
  delete providers[providerName]
  const path = credentialsPath(home)
  writeFileAtomic(path, `${JSON.stringify({ version: 1, providers }, null, 2)}\n`, 'utf8', {
    mode: 0o600,
  })
  try {
    chmodSync(path, 0o600)
  } catch {
    /* see setCredential */
  }
  return true
}

/**
 * Resolve an API key for a provider (PROV-5).
 * Order: explicit config value → environment variable named by `apiKeyEnv`
 * → secure credentials store (keyed by provider name).
 * Returns undefined when no key is available (local providers may not need one).
 */
export function resolveApiKey(
  provider: ProviderConfig,
  providerName?: string,
  home?: string,
): string | undefined {
  let key: string | undefined
  if (provider.apiKey && provider.apiKey.trim() !== '') {
    key = provider.apiKey.trim()
  } else if (provider.apiKeyEnv) {
    const fromEnv = process.env[provider.apiKeyEnv]
    if (fromEnv && fromEnv.trim() !== '') key = fromEnv.trim()
  }
  if (key === undefined && providerName !== undefined) {
    const fromStore = loadCredentials(home)[providerName]
    if (fromStore !== undefined) key = fromStore
  }
  if (key !== undefined) registerSecretValue(key)
  return key
}
