import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ModelMessage } from 'ai'

import { runToolAgent, toolAgentToolNames } from '../src/agents/toolAgent.js'
import { MockLanguageModel } from './mock-provider.js'

const DEFAULT_RULES = { allow: [], ask: [], deny: [] }

describe('tool agent (AGENT-1)', () => {
  let root: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'idrix-agent-'))
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('narrows tools by mode and never lets allowedTools widen them', () => {
    const planTools = toolAgentToolNames('plan')
    expect(planTools).toContain('read_file')
    expect(planTools).not.toContain('write_file')
    expect(planTools).not.toContain('bash')

    // allowedTools can only narrow the mode's set.
    expect(toolAgentToolNames('build', ['read_file', 'bash'])).toEqual(['read_file', 'bash'])
    expect(toolAgentToolNames('plan', ['bash'])).toEqual([])
    expect(toolAgentToolNames('build', ['not_a_tool'])).toEqual([])
  })

  it('runs a read-only tool without asking and feeds the result back to the model', async () => {
    writeFileSync(join(root, 'note.txt'), 'hello from disk', 'utf8')
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'read_file', input: { path: 'note.txt' } },
      { type: 'text', text: 'It says hello from disk.' },
    ])
    const messages: ModelMessage[] = [{ role: 'user', content: 'read note.txt' }]
    const asked: string[] = []

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages,
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
      askPermission: (request) => {
        asked.push(request.tool)
        return 'no'
      },
    })

    expect(asked).toEqual([])
    expect(result.text).toBe('It says hello from disk.')
    expect(result.hadDenial).toBe(false)
    expect(result.outcomes).toHaveLength(1)
    expect(result.outcomes[0]?.toolName).toBe('read_file')
    expect(result.outcomes[0]?.result).toEqual({
      type: 'text',
      text: expect.stringContaining('hello from disk'),
    })

    // The tool result was passed back to the model.
    const secondCallPrompt = JSON.stringify(model.calls[1]?.prompt ?? [])
    expect(secondCallPrompt).toContain('hello from disk')
    expect(secondCallPrompt).toContain('tool-result')
  })

  it('denies ask decisions immediately when no interactive approval exists (PERM-7)', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'out.txt', content: 'x' } },
      { type: 'text', text: 'I could not write out.txt.' },
    ])
    const messages: ModelMessage[] = [{ role: 'user', content: 'write out.txt' }]

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages,
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
      // No askPermission → headless/non-interactive.
    })

    expect(result.hadDenial).toBe(true)
    expect(result.deniedCount).toBe(1)
    expect(result.outcomes[0]?.denied).toBe(true)
    expect(result.outcomes[0]?.error).toMatch(/no interactive approval/i)
    expect(existsSync(join(root, 'out.txt'))).toBe(false)
    expect(result.text).toBe('I could not write out.txt.')
  })

  it('does not run a tool when the user declines the prompt', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'out.txt', content: 'x' } },
      { type: 'text', text: 'Okay, I will not write it.' },
    ])

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'write out.txt' }],
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
      askPermission: () => 'no',
    })

    expect(result.hadDenial).toBe(true)
    expect(result.outcomes[0]?.denied).toBe(true)
    expect(result.outcomes[0]?.error).toMatch(/declined/i)
    expect(existsSync(join(root, 'out.txt'))).toBe(false)
  })

  it('executes the write when the user approves it', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'out.txt', content: 'hello' } },
      { type: 'text', text: 'Wrote out.txt.' },
    ])
    const asked: Array<{ tool: string; target?: string }> = []
    const checkpoints: string[] = []

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'write out.txt' }],
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
      askPermission: (request) => {
        asked.push({ tool: request.tool, target: request.target })
        return 'yes'
      },
      checkpoint: (filePath) => checkpoints.push(filePath),
    })

    expect(asked).toEqual([{ tool: 'write_file', target: 'out.txt' }])
    expect(readFileSync(join(root, 'out.txt'), 'utf8')).toBe('hello')
    expect(checkpoints).toEqual([join(root, 'out.txt')])
    expect(result.hadDenial).toBe(false)
    expect(result.text).toBe('Wrote out.txt.')
  })

  it('persists "yes, don\'t ask again" choices through onPersistAllow', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'out.txt', content: 'hi' } },
      { type: 'text', text: 'done' },
    ])
    const persisted: Array<{ tool: string; target?: string }> = []

    await runToolAgent({
      model,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'write out.txt' }],
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
      askPermission: () => 'yes-always',
      onPersistAllow: (tool, target) => persisted.push({ tool, target }),
    })

    expect(persisted).toEqual([{ tool: 'write_file', target: 'out.txt' }])
    expect(readFileSync(join(root, 'out.txt'), 'utf8')).toBe('hi')
  })

  it('deny rules always win over approval', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'out.txt', content: 'x' } },
      { type: 'text', text: 'Blocked.' },
    ])
    let asked = false

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'write out.txt' }],
      maxSteps: 5,
      permissionConfig: {
        rules: { allow: ['write_file'], ask: [], deny: ['write_file(out.txt)'] },
      },
      askPermission: () => {
        asked = true
        return 'yes'
      },
    })

    expect(asked).toBe(false)
    expect(result.hadDenial).toBe(true)
    expect(result.outcomes[0]?.error).toMatch(/deny rules/i)
    expect(existsSync(join(root, 'out.txt'))).toBe(false)
  })

  it('plan mode hides write tools and refuses calls even with permissive settings', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'write_file', input: { path: 'out.txt', content: 'x' } },
      { type: 'text', text: 'Plan only.' },
    ])
    let asked = false

    const result = await runToolAgent({
      model,
      root,
      mode: 'plan',
      messages: [{ role: 'user', content: 'write out.txt' }],
      maxSteps: 5,
      permissionConfig: { rules: { allow: ['write_file'], ask: [], deny: [] } },
      askPermission: () => {
        asked = true
        return 'yes'
      },
    })

    expect(asked).toBe(false)
    expect(result.hadDenial).toBe(true)
    expect(result.outcomes[0]?.error).toMatch(/not available in PLAN mode/i)
    expect(existsSync(join(root, 'out.txt'))).toBe(false)

    // The model was never offered write_file.
    const offered = (model.calls[0]?.tools ?? []) as Array<{ name?: string }>
    expect(offered.some((t) => t.name === 'write_file')).toBe(false)
    expect(offered.some((t) => t.name === 'read_file')).toBe(true)
  })

  it('redacts secrets from tool output before the model sees it', async () => {
    writeFileSync(join(root, 'config.txt'), 'secret = "supersecretvalue123"\n', 'utf8')
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'read_file', input: { path: 'config.txt' } },
      { type: 'text', text: 'Checked the config.' },
    ])
    const messages: ModelMessage[] = [{ role: 'user', content: 'read config.txt' }]

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages,
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
    })

    const outcome = result.outcomes[0]
    expect(outcome?.result.type).toBe('text')
    const text = outcome?.result.type === 'text' ? outcome.result.text : ''
    expect(text).not.toContain('supersecretvalue123')
    expect(text).toContain('[REDACTED]')

    // The model received the redacted text, not the secret.
    const serialized = JSON.stringify(model.calls[1]?.prompt ?? [])
    expect(serialized).not.toContain('supersecretvalue123')
    expect(serialized).toContain('[REDACTED]')
  })

  it('reports unknown tool calls as denials instead of crashing', async () => {
    const model = new MockLanguageModel([
      { type: 'tool', toolName: 'no_such_tool', input: {} },
      { type: 'text', text: 'Sorry.' },
    ])

    const result = await runToolAgent({
      model,
      root,
      mode: 'build',
      messages: [{ role: 'user', content: 'do something' }],
      maxSteps: 5,
      permissionConfig: { rules: DEFAULT_RULES },
    })

    expect(result.hadDenial).toBe(true)
    expect(result.outcomes[0]?.error).toMatch(/Unknown tool/i)
  })
})
