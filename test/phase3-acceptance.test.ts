import { afterEach, describe, expect, it } from 'vitest'
import { execSync, spawn } from 'node:child_process'
import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { credentialsPath, setCredential } from '../src/core/credentials.js'
import { clearRegisteredSecrets } from '../src/core/redact.js'

/**
 * Phase 3 "Done when" checks (IMPLEMENTATION_PLAN.md):
 *   1. switching the `code` role between two providers needs only a config edit;
 *   2. a forced 429 triggers backoff and fallback to the next configured model;
 *   3. keys never appear in logs (session files are grepped).
 *
 * A local OpenAI-compatible mock server keeps the checks offline while still
 * exercising the real provider SDK, registry, fallback wrapper, headless loop
 * and session log in fresh Node processes (`dist/cli.js`).
 */

interface RecordedRequest {
  path: string
  model: string
  authorization: string
  at: number
}

interface MockServer {
  url: string
  requests: RecordedRequest[]
  close: () => Promise<void>
}

type Handler = (request: RecordedRequest, response: ServerResponse) => void

const tempDirs: string[] = []
const CLI = join(process.cwd(), 'dist', 'cli.js')

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function ensureBuilt(): void {
  if (!existsSync(CLI)) {
    execSync('npm run build', { cwd: process.cwd(), stdio: 'ignore' })
  }
}

function cliEnv(home: string): NodeJS.ProcessEnv {
  return { ...process.env, IDRIX_HOME: home }
}

function writeConfig(home: string, config: unknown): string {
  const path = join(home, 'config.json')
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  return path
}

function sendTextStream(response: ServerResponse, text: string, model: string): void {
  const id = `chatcmpl-test-${Date.now()}`
  const created = Math.floor(Date.now() / 1000)
  response.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  response.write(
    `data: ${JSON.stringify({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }],
    })}\n\n`,
  )
  response.write(
    `data: ${JSON.stringify({
      id,
      object: 'chat.completion.chunk',
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 },
    })}\n\n`,
  )
  response.end('data: [DONE]\n\n')
}

function sendRateLimit(response: ServerResponse): void {
  response.writeHead(429, { 'Content-Type': 'application/json' })
  response.end(
    JSON.stringify({
      error: { message: 'Too many requests (forced 429 for test)', type: 'rate_limit_error' },
    }),
  )
}

async function startMockServer(handler: Handler): Promise<MockServer> {
  const requests: RecordedRequest[] = []
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      let body: Record<string, unknown> = {}
      try {
        const parsed: unknown = JSON.parse(raw)
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          body = parsed as Record<string, unknown>
        }
      } catch {
        // ignore malformed body; handler still records the request
      }
      const request: RecordedRequest = {
        path: req.url ?? '',
        model: typeof body.model === 'string' ? body.model : '',
        authorization:
          typeof req.headers.authorization === 'string' ? req.headers.authorization : '',
        at: Date.now(),
      }
      requests.push(request)
      try {
        handler(request, res)
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' })
        res.end(err instanceof Error ? err.message : String(err))
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
  const address = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  }
}

function runCli(
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      cwd: options.cwd,
      env: options.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

function readAllFiles(dir: string): string {
  if (!existsSync(dir)) return ''
  let out = ''
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out += readAllFiles(full)
    else out += readFileSync(full, 'utf8')
  }
  return out
}

afterEach(() => {
  clearRegisteredSecrets()
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('Phase 3 done-when checks', () => {
  it('done-when: switching the code role between two providers needs only a config edit', async () => {
    ensureBuilt()
    const root = tempDir('idrix-p3-switch-')
    const home = tempDir('idrix-p3-switch-home-')
    const server = await startMockServer((request, response) => {
      const who = request.path.startsWith('/one/') ? 'one' : 'two'
      sendTextStream(response, `answer from ${who}`, request.model)
    })
    try {
      setCredential('one', 'sk-one-provider-secret-123456', home)
      setCredential('two', 'sk-two-provider-secret-123456', home)
      const configPath = writeConfig(home, {
        providers: {
          one: { type: 'openai-compatible', baseURL: `${server.url}/one/v1` },
          two: { type: 'openai-compatible', baseURL: `${server.url}/two/v1` },
        },
        roles: {
          code: { provider: 'one', model: 'model-one' },
          planner: { provider: 'one', model: 'model-one' },
          vision: { provider: 'one', model: 'model-one' },
          fast: { provider: 'one', model: 'model-one' },
        },
        limits: { maxStepsPerTurn: 4 },
      })

      const first = await runCli(['-p', 'which provider answers?'], {
        cwd: root,
        env: cliEnv(home),
      })
      expect(first.status).toBe(0)
      expect(first.stdout).toContain('answer from one')
      expect(first.stderr).not.toContain('falling back')

      // The only change is editing roles.code in config.json; a fresh process uses it.
      const config = JSON.parse(readFileSync(configPath, 'utf8')) as {
        roles: Record<string, { provider: string; model: string }>
      }
      config.roles.code = { provider: 'two', model: 'model-two' }
      writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8')

      const second = await runCli(['-p', 'which provider answers now?'], {
        cwd: root,
        env: cliEnv(home),
      })
      expect(second.status).toBe(0)
      expect(second.stdout).toContain('answer from two')
      expect(server.requests.map((request) => request.path)).toEqual([
        '/one/v1/chat/completions',
        '/two/v1/chat/completions',
      ])
      expect(server.requests.map((request) => request.model)).toEqual(['model-one', 'model-two'])
      console.log('PASS — switching the code role between two providers needs only a config edit')
    } finally {
      await server.close()
    }
  }, 30_000)

  it('done-when: forced 429 triggers backoff then fallback', async () => {
    ensureBuilt()
    const root = tempDir('idrix-p3-429-')
    const home = tempDir('idrix-p3-429-home-')
    const server = await startMockServer((request, response) => {
      if (request.path.startsWith('/limited/')) {
        sendRateLimit(response)
      } else if (request.path.startsWith('/backup/')) {
        sendTextStream(response, 'backup answered after 429', request.model)
      } else {
        response.writeHead(404)
        response.end()
      }
    })
    try {
      setCredential('limited', 'sk-limited-secret-1234567890', home)
      setCredential('backup', 'sk-backup-secret-1234567890', home)
      writeConfig(home, {
        providers: {
          limited: { type: 'openai-compatible', baseURL: `${server.url}/limited/v1` },
          backup: { type: 'openai-compatible', baseURL: `${server.url}/backup/v1` },
        },
        roles: {
          code: { provider: 'limited', model: 'limited-model' },
          planner: { provider: 'limited', model: 'limited-model' },
          vision: { provider: 'limited', model: 'limited-model' },
          fast: { provider: 'backup', model: 'backup-model' },
        },
        fallback: ['backup/backup-model'],
        limits: { maxStepsPerTurn: 4 },
      })

      const result = await runCli(['-p', 'answer after a forced 429'], {
        cwd: root,
        env: cliEnv(home),
      })
      expect(result.status).toBe(0)
      expect(result.stdout).toContain('backup answered after 429')
      expect(result.stderr).toMatch(/retry 1\/1/i)
      expect(result.stderr).toMatch(/falling back to backup\/backup-model/i)
      expect(result.stderr).not.toContain('sk-limited-secret')
      expect(result.stderr).not.toContain('sk-backup-secret')

      // One backoff retry on the limited model, then the configured fallback.
      expect(server.requests.map((request) => request.path)).toEqual([
        '/limited/v1/chat/completions',
        '/limited/v1/chat/completions',
        '/backup/v1/chat/completions',
      ])
      expect(server.requests.map((request) => request.model)).toEqual([
        'limited-model',
        'limited-model',
        'backup-model',
      ])
      const retryDelay = server.requests[1]!.at - server.requests[0]!.at
      expect(retryDelay).toBeGreaterThanOrEqual(400)
      console.log('PASS — forced 429 triggers backoff then fallback')
    } finally {
      await server.close()
    }
  }, 30_000)

  it('done-when: keys never appear in logs (session files are grepped)', async () => {
    ensureBuilt()
    const root = tempDir('idrix-p3-keys-')
    const home = tempDir('idrix-p3-keys-home-')
    const secret = 'sk-p3-super-secret-1234567890abcdef'
    const server = await startMockServer((request, response) => {
      // Deliberately echo the Authorization header back to prove redaction.
      sendTextStream(response, `server saw ${request.authorization}`, request.model)
    })
    try {
      setCredential('echo', secret, home)
      writeConfig(home, {
        providers: {
          echo: { type: 'openai-compatible', baseURL: `${server.url}/echo/v1` },
        },
        roles: {
          code: { provider: 'echo', model: 'echo-model' },
          planner: { provider: 'echo', model: 'echo-model' },
          vision: { provider: 'echo', model: 'echo-model' },
          fast: { provider: 'echo', model: 'echo-model' },
        },
        limits: { maxStepsPerTurn: 4 },
      })

      const result = await runCli(['-p', 'please repeat what the server says'], {
        cwd: root,
        env: cliEnv(home),
      })
      expect(result.status).toBe(0)
      expect(server.requests).toHaveLength(1)
      expect(server.requests[0]?.authorization).toBe(`Bearer ${secret}`)
      expect(result.stdout).not.toContain(secret)
      expect(result.stdout).toContain('[REDACTED]')
      expect(result.stderr).not.toContain(secret)

      // Grep every session log file; the key must never have been written.
      const sessionDir = join(home, 'sessions')
      const logs = readAllFiles(sessionDir)
      expect(logs.length).toBeGreaterThan(0)
      expect(logs).not.toContain(secret)
      expect(logs).toContain('[REDACTED]')
      expect(logs).toContain('echo/echo-model')

      if (process.platform !== 'win32') {
        expect(statSync(credentialsPath(home)).mode & 0o777).toBe(0o600)
      }
      console.log('PASS — keys never appear in logs (session files are grepped)')
    } finally {
      await server.close()
    }
  }, 30_000)
})
