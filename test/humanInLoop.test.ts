import { describe, expect, it } from 'vitest'
import { join } from 'node:path'

import {
  LARGE_EDIT_THRESHOLD,
  applyPlanApproval,
  evaluateGate,
  planApprovalOptions,
} from '../src/agents/humanInLoop.js'
import type { PermissionConfig } from '../src/core/permissions.js'

const root = join('/tmp', 'idrix-project')
const rules = { allow: [], ask: [], deny: [] }
const cfg = (partial: Partial<PermissionConfig> = {}): PermissionConfig => ({
  rules,
  ...partial,
})

describe('human-in-the-loop gates (AGENT-4)', () => {
  it('lets read-only tools through and asks for writes by default', () => {
    const read = evaluateGate({ tool: 'read_file', target: 'a.ts' }, cfg(), { root })
    expect(read.decision).toBe('allow')
    expect(read.allowPersist).toBe(false)

    const write = evaluateGate({ tool: 'write_file', target: 'a.ts' }, cfg(), { root })
    expect(write.decision).toBe('ask')
    expect(write.allowPersist).toBe(true)
    expect(write.persistRule).toBe('write_file(a.ts)')
  })

  it('offers a persistable command-family rule for simple npm commands', () => {
    const gate = evaluateGate({ tool: 'bash', target: 'npm test' }, cfg(), { root })
    expect(gate.decision).toBe('ask')
    expect(gate.allowPersist).toBe(true)
    expect(gate.persistRule).toBe('bash(npm *)')
  })

  it('escalates protected paths to an explicit, non-persisted prompt (PERM-2)', () => {
    const allowed = cfg({
      rules: { allow: ['write_file(*)', 'write_file(.env*)'], ask: [], deny: [] },
      mode: 'acceptEdits',
    })
    const env = evaluateGate({ tool: 'write_file', target: '.env' }, allowed, { root })
    expect(env.decision).toBe('ask')
    expect(env.allowPersist).toBe(false)
    expect(env.reason).toMatch(/Protected path/i)

    const settings = evaluateGate({ tool: 'edit_file', target: '.idrix/settings.json' }, allowed, {
      root,
    })
    expect(settings.decision).toBe('ask')
    expect(settings.allowPersist).toBe(false)
  })

  it('denies protected paths in dontAsk mode', () => {
    const dontAsk = cfg({
      rules: { allow: ['write_file(*)'], ask: [], deny: [] },
      mode: 'dontAsk',
    })
    const gate = evaluateGate({ tool: 'write_file', target: '.idrix/settings.json' }, dontAsk, {
      root,
    })
    expect(gate.decision).toBe('deny')
  })

  it('strict gates require confirmation even when an allow rule matches', () => {
    const strict = cfg({ rules: { allow: ['bash(npm *)'], ask: [], deny: [] } })
    const normal = evaluateGate({ tool: 'bash', target: 'npm test' }, strict, {
      root,
      gates: 'normal',
    })
    expect(normal.decision).toBe('allow')

    const gate = evaluateGate({ tool: 'bash', target: 'npm test' }, strict, {
      root,
      gates: 'strict',
    })
    expect(gate.decision).toBe('ask')
    expect(gate.allowPersist).toBe(false)
    expect(gate.reason).toMatch(/Strict gates/i)
  })

  it('strict gates keep reading free and deny rules intact', () => {
    const strict = cfg({ rules: { allow: [], ask: [], deny: ['bash(rm -rf *)'] } })
    expect(
      evaluateGate({ tool: 'read_file', target: 'a.ts' }, strict, { root, gates: 'strict' })
        .decision,
    ).toBe('allow')
    expect(
      evaluateGate({ tool: 'bash', target: 'rm -rf /' }, strict, { root, gates: 'strict' })
        .decision,
    ).toBe('deny')
  })

  it('forces confirmation with a diff preview for large edits (HIST-3)', () => {
    const before = Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n')
    const after = Array.from({ length: 60 }, (_, i) => `changed ${i}`).join('\n')
    const accept = cfg({ rules, mode: 'acceptEdits' })
    const change = { filePath: join(root, 'big.ts'), before, after }

    const gate = evaluateGate({ tool: 'write_file', target: 'big.ts', change }, accept, {
      root,
      gates: 'normal',
    })
    expect(gate.largeEdit).toBe(true)
    expect(gate.decision).toBe('ask')
    expect(gate.allowPersist).toBe(false)
    expect(gate.preview).toContain('--- a/big.ts')
    expect(gate.preview).toContain('-line 0')
    expect(gate.preview).toContain('+changed 0')
  })

  it('does not force the large-edit gate for small edits or minimal gates/headless', () => {
    const accept = cfg({ rules, mode: 'acceptEdits' })
    const small = evaluateGate(
      {
        tool: 'write_file',
        target: 'a.ts',
        change: { filePath: join(root, 'a.ts'), before: 'a\n', after: 'b\n' },
      },
      accept,
      { root },
    )
    expect(small.largeEdit).toBe(false)
    expect(small.decision).toBe('allow')

    const big = {
      filePath: join(root, 'big.ts'),
      before: Array.from({ length: LARGE_EDIT_THRESHOLD + 5 }, (_, i) => `a${i}`).join('\n'),
      after: Array.from({ length: LARGE_EDIT_THRESHOLD + 5 }, (_, i) => `b${i}`).join('\n'),
    }
    expect(
      evaluateGate({ tool: 'write_file', target: 'big.ts', change: big }, accept, {
        root,
        gates: 'minimal',
      }).decision,
    ).toBe('allow')
    expect(
      evaluateGate({ tool: 'write_file', target: 'big.ts', change: big }, accept, {
        root,
        gates: 'normal',
        interactive: false,
      }).decision,
    ).toBe('allow')
  })

  it('never offers auto-accept-edits under strict gates and applies approval choices', () => {
    expect(planApprovalOptions('normal').map((o) => o.choice)).toEqual([
      'build',
      'auto-accept-edits',
      'edit-plan',
      'keep-planning',
    ])
    expect(planApprovalOptions('strict').map((o) => o.choice)).toEqual([
      'build',
      'edit-plan',
      'keep-planning',
    ])

    expect(applyPlanApproval('build', { mode: 'plan', permissionMode: 'acceptEdits' })).toEqual({
      mode: 'build',
      permissionMode: 'default',
    })
    expect(
      applyPlanApproval('auto-accept-edits', { mode: 'plan', permissionMode: 'default' }),
    ).toEqual({ mode: 'build', permissionMode: 'acceptEdits' })
    expect(applyPlanApproval('keep-planning', { mode: 'plan', permissionMode: 'default' })).toEqual(
      {
        mode: 'plan',
        permissionMode: 'default',
      },
    )
  })
})
