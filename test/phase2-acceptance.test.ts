import { afterEach, describe, expect, it } from 'vitest'
import { execSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MockLanguageModel } from './mock-provider.js'
import { runToolAgent } from '../src/agents/toolAgent.js'
import { FileCheckpointStore } from '../src/core/checkpoints.js'
import { loadConfig } from '../src/core/config.js'
import { addProjectPermissionRule } from '../src/core/settings.js'
import { Session, loadSessionState } from '../src/core/session.js'
import type { TodoItem } from '../src/core/todo.js'

/**
 * Phase 2 "Done when" checks (IMPLEMENTATION_PLAN.md):
 *   1. plan mode cannot write (tool absent);
 *   2. "don't ask again for npm" persists;
 *   3. `/undo` works after restart;
 *   4. resume restores the todo list.
 */

const tempDirs: string[] = []
const originalHome = process.env.IDRIX_HOME

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  if (originalHome === undefined) delete process.env.IDRIX_HOME
  else process.env.IDRIX_HOME = originalHome
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('Phase 2 done-when checks', () => {
  it('done-when: plan mode cannot write (tool absent)', async () => {
    const root = tempDir('idrix-p2-plan-')
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'blocked.txt', content: 'x' } },
      { type: 'text', text: 'I can only plan.' },
    ])

    const result = await runToolAgent({
      model,
      root,
      mode: 'plan',
      messages: [{ role: 'user', content: 'write blocked.txt' }],
      maxSteps: 4,
      permissionConfig: {
        rules: { allow: ['write_file', 'bash(*)'], ask: [], deny: [] },
        mode: 'plan',
      },
      askPermission: () => {
        throw new Error('plan mode must not ask for write tools')
      },
    })

    // The model was never offered write/edit/bash tools at all.
    const offered = (model.calls[0]?.tools ?? []) as Array<{ name?: string }>
    const names = offered.map((t) => t.name)
    expect(names).toContain('read_file')
    expect(names).not.toContain('write_file')
    expect(names).not.toContain('edit_file')
    expect(names).not.toContain('bash')

    // A forged call is refused and never writes.
    expect(result.hadDenial).toBe(true)
    expect(result.outcomes[0]?.error).toMatch(/not available in PLAN mode/i)
    expect(existsSync(join(root, 'blocked.txt'))).toBe(false)
    console.log('PASS — plan mode cannot write (tool absent)')
  })

  it('done-when: "don\'t ask again for npm" persists', async () => {
    const root = tempDir('idrix-p2-npm-')
    const home = tempDir('idrix-p2-home-')
    const asked: string[] = []
    const saved: string[] = []

    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'bash', input: { command: 'npm --version' } },
      { type: 'text', text: 'Ran npm.' },
    ])
    const first = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'run npm --version' }],
      maxSteps: 4,
      permissionConfig: { rules: { allow: [], ask: [], deny: [] } },
      askPermission: (request) => {
        asked.push(request.target ?? '')
        return 'yes-always'
      },
      onPersistAllow: (_tool, _target, rule) => {
        if (!rule) return
        addProjectPermissionRule(root, 'allow', rule)
        saved.push(rule)
      },
    })

    expect(first.hadDenial).toBe(false)
    expect(asked).toEqual(['npm --version'])
    expect(saved).toEqual(['bash(npm *)'])

    // The rule is written in the project settings file...
    const onDisk = JSON.parse(readFileSync(join(root, '.idrix', 'settings.json'), 'utf8')) as {
      permissions: { allow: string[] }
    }
    expect(onDisk.permissions.allow).toContain('bash(npm *)')

    // ...and loaded back from disk by a fresh config load (as after restart).
    const reloaded = loadConfig(root, { globalDir: home })
    expect(reloaded.permissions.allow).toContain('bash(npm *)')

    // A later run with no interactive approval callback runs npm without asking.
    const model2 = new MockLanguageModel([
      { type: 'tool', toolName: 'bash', input: { command: 'npm --version' } },
      { type: 'text', text: 'Ran npm again.' },
    ])
    const second = await runToolAgent({
      model: model2,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'run npm --version again' }],
      maxSteps: 4,
      permissionConfig: {
        rules: {
          allow: reloaded.permissions.allow,
          ask: reloaded.permissions.ask,
          deny: reloaded.permissions.deny,
        },
        mode: 'default',
      },
    })

    expect(second.hadDenial).toBe(false)
    expect(second.outcomes[0]?.denied).toBe(false)
    console.log('PASS — "don\'t ask again for npm" persists')
  }, 30_000)

  it('done-when: /undo works after restart', () => {
    const root = tempDir('idrix-p2-undo-')
    const home = tempDir('idrix-p2-undo-home-')
    const file = join(root, 'hello.txt')
    writeFileSync(file, 'original content', 'utf8')

    // Process 1: the agent snapshots the file, then changes it.
    const store = new FileCheckpointStore(root, 'session-before-restart')
    store.snapshot(file)
    writeFileSync(file, 'changed content', 'utf8')

    // Process 2 (a brand-new process): undo reads only the disk history.
    const cli = join(process.cwd(), 'dist', 'cli.js')
    if (!existsSync(cli)) {
      execSync('npm run build', { cwd: process.cwd(), stdio: 'ignore' })
    }
    const env = { ...process.env, IDRIX_HOME: home }

    const history = spawnSync(process.execPath, [cli, 'history'], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
    expect(history.status).toBe(0)
    expect(history.stdout).toContain('modified hello.txt')

    const undo = spawnSync(process.execPath, [cli, 'undo'], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
    expect(undo.status).toBe(0)
    expect(undo.stdout).toContain('Restored')
    expect(readFileSync(file, 'utf8')).toBe('original content')

    // A second undo reports there is nothing left to restore.
    const again = spawnSync(process.execPath, [cli, 'undo'], {
      cwd: root,
      env,
      encoding: 'utf8',
    })
    expect(again.status).toBe(1)
    expect(again.stderr).toMatch(/nothing to undo/i)
    console.log('PASS — /undo works after restart')
  }, 60_000)

  it('done-when: resume restores the todo list', () => {
    const root = tempDir('idrix-p2-resume-')
    const home = tempDir('idrix-p2-resume-home-')
    process.env.IDRIX_HOME = home

    const todos: TodoItem[] = [
      { content: 'Read the existing code', status: 'completed' },
      { content: 'Add the todo tool', status: 'in_progress' },
      { content: 'Write tests', status: 'pending' },
    ]
    const session = Session.create(root, 'Track the work')
    session.append({ role: 'user', content: 'Track the work' })
    session.append({
      role: 'tool',
      content: JSON.stringify({ items: todos }),
      tool: 'todo',
      meta: { kind: 'todo', items: todos },
    })
    session.append({ role: 'assistant', content: 'Tasks recorded.' })

    // Simulate a new process: drop the object and reload everything from disk.
    const restored = loadSessionState(session.id)
    expect(restored.session.id).toBe(session.id)
    expect(restored.todos).toEqual(todos)
    expect(restored.active.some((m) => m.role === 'user' && m.content === 'Track the work')).toBe(
      true,
    )
    console.log('PASS — resume restores the todo list')
  })
})
