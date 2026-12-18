import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  credentialsPath,
  getCredential,
  loadCredentials,
  removeCredential,
  resolveApiKey,
  setCredential,
} from '../src/core/credentials.js'
import { clearRegisteredSecrets, redactSecrets } from '../src/core/redact.js'

const dirs: string[] = []
const originalHome = process.env.IDRIX_HOME

function tempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'idrix-cred-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  clearRegisteredSecrets()
  delete process.env.IDRIX_CRED_TEST_KEY
  if (originalHome === undefined) delete process.env.IDRIX_HOME
  else process.env.IDRIX_HOME = originalHome
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('credentials store (PROV-5)', () => {
  it('stores keys in ~/.idrix/credentials with owner-only mode and never in config', () => {
    const home = tempHome()
    const key = 'sk-test-credential-1234567890'
    const path = setCredential('openrouter', key, home)

    expect(path).toBe(credentialsPath(home))
    const raw = readFileSync(path, 'utf8')
    expect(JSON.parse(raw)).toEqual({ version: 1, providers: { openrouter: key } })
    if (process.platform !== 'win32') {
      expect(statSync(path).mode & 0o777).toBe(0o600)
    }
    expect(getCredential('openrouter', home)).toBe(key)
    expect(loadCredentials(home)).toEqual({ openrouter: key })
  })

  it('resolves keys from env, config, or the credentials store without logging them', () => {
    const home = tempHome()
    process.env.IDRIX_HOME = home
    const stored = 'sk-stored-secret-1234567890'
    setCredential('myprovider', stored, home)

    // Credentials store fallback.
    expect(resolveApiKey({ type: 'openrouter' }, 'myprovider')).toBe(stored)
    expect(redactSecrets(`provider failed with ${stored}`)).not.toContain(stored)

    // Environment variable wins over the store when no explicit config key.
    process.env.IDRIX_CRED_TEST_KEY = 'sk-env-secret-0987654321'
    expect(
      resolveApiKey({ type: 'openrouter', apiKeyEnv: 'IDRIX_CRED_TEST_KEY' }, 'myprovider'),
    ).toBe('sk-env-secret-0987654321')

    // Explicit apiKey (discouraged) still works.
    expect(resolveApiKey({ type: 'openrouter', apiKey: 'sk-config-secret-11223344' })).toBe(
      'sk-config-secret-11223344',
    )
  })

  it('removes credentials and tolerates hand-edited flat maps', () => {
    const home = tempHome()
    const path = credentialsPath(home)
    writeFileSync(path, JSON.stringify({ openai: 'sk-flat-secret-1234567890' }), 'utf8')
    expect(getCredential('openai', home)).toBe('sk-flat-secret-1234567890')
    expect(removeCredential('openai', home)).toBe(true)
    expect(getCredential('openai', home)).toBeUndefined()
    expect(removeCredential('openai', home)).toBe(false)
  })

  it('reports malformed credential files without dumping their contents', () => {
    const home = tempHome()
    const secret = 'sk-do-not-print-this-secret'
    writeFileSync(credentialsPath(home), `{ "providers": ${secret}`, 'utf8')
    expect(() => loadCredentials(home)).toThrow(/could not parse credentials file/i)
    try {
      loadCredentials(home)
    } catch (err) {
      expect(String(err)).not.toContain(secret)
    }
  })

  it('rejects empty keys', () => {
    const home = tempHome()
    expect(() => setCredential('openrouter', '   ', home)).toThrow(/must not be empty/i)
    expect(() => setCredential('  ', 'sk-something-12345678', home)).toThrow(/provider name/i)
  })
})
