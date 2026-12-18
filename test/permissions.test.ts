import { describe, expect, it } from 'vitest'

import {
  checkPermission,
  checkPermissionDetailed,
  narrowPermissionSets,
  persistRuleFor,
  ruleMatchesRule,
  type PermissionConfig,
  type PermissionRules,
} from '../src/core/permissions.js'

const rules = (partial: Partial<PermissionRules>): PermissionRules => ({
  allow: partial.allow ?? [],
  ask: partial.ask ?? [],
  deny: partial.deny ?? [],
})

describe('checkPermission', () => {
  it('allows reading for free', () => {
    const cfg = { rules: rules({}) }
    expect(checkPermission({ tool: 'read_file' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'list_dir' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'grep' }, cfg)).toBe('allow')
  })

  it('asks before writing or running commands by default', () => {
    const cfg = { rules: rules({}) }
    expect(checkPermission({ tool: 'write_file' }, cfg)).toBe('ask')
    expect(checkPermission({ tool: 'edit_file' }, cfg)).toBe('ask')
    expect(checkPermission({ tool: 'bash' }, cfg)).toBe('ask')
  })

  it('applies deny before ask and allow', () => {
    const cfg = {
      rules: rules({
        allow: ['bash(npm test*)', 'bash(npm run *)'],
        ask: ['bash(*)'],
        deny: ['bash(rm -rf *)'],
      }),
    }
    expect(checkPermission({ tool: 'bash', target: 'npm test' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'bash', target: 'npm run build' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'bash', target: 'rm -rf /' }, cfg)).toBe('deny')
    expect(checkPermission({ tool: 'bash', target: 'curl example.com' }, cfg)).toBe('ask')
  })

  it('matches path patterns on file rules', () => {
    const cfg = { rules: rules({ deny: ['read_file(.env*)'] }) }
    expect(checkPermission({ tool: 'read_file', target: '.env' }, cfg)).toBe('deny')
    expect(checkPermission({ tool: 'read_file', target: '.env.local' }, cfg)).toBe('deny')
    expect(checkPermission({ tool: 'read_file', target: 'src/app.ts' }, cfg)).toBe('allow')
  })

  it('auto-accepts edits but still asks for shell when autoAcceptEdits is on', () => {
    const cfg = { rules: rules({}), autoAcceptEdits: true }
    expect(checkPermission({ tool: 'write_file', target: 'a.ts' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'edit_file', target: 'a.ts' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'bash', target: 'ls' }, cfg)).toBe('ask')
  })
})

describe('permission modes (PERM-1)', () => {
  const base = (mode: PermissionConfig['mode'], partial: Partial<PermissionRules> = {}) => ({
    rules: rules(partial),
    mode,
  })

  it('acceptEdits auto-allows edits but still asks for shell', () => {
    const cfg = base('acceptEdits')
    expect(checkPermission({ tool: 'write_file', target: 'a.ts' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'edit_file', target: 'a.ts' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'bash', target: 'ls' }, cfg)).toBe('ask')
  })

  it('acceptEdits still honours deny and ask rules', () => {
    expect(
      checkPermission(
        { tool: 'write_file', target: '.env' },
        base('acceptEdits', { deny: ['write_file(.env*)'] }),
      ),
    ).toBe('deny')
    expect(
      checkPermission(
        { tool: 'write_file', target: 'a.ts' },
        base('acceptEdits', { ask: ['write_file(a.ts)'] }),
      ),
    ).toBe('ask')
  })

  it('plan mode denies non-read tools even when allow rules match', () => {
    const cfg = base('plan', { allow: ['write_file', 'bash(*)'] })
    expect(checkPermission({ tool: 'read_file', target: 'a.ts' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'write_file', target: 'a.ts' }, cfg)).toBe('deny')
    expect(checkPermission({ tool: 'bash', target: 'ls' }, cfg)).toBe('deny')
    expect(checkPermissionDetailed({ tool: 'write_file', target: 'a.ts' }, cfg).reason).toMatch(
      /PLAN mode/,
    )
  })

  it('dontAsk allows reads and explicit allow rules, and denies everything else', () => {
    const cfg = base('dontAsk', { allow: ['bash(npm test*)'], ask: ['bash(git *)'] })
    expect(checkPermission({ tool: 'read_file', target: 'a.ts' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'bash', target: 'npm test' }, cfg)).toBe('allow')
    expect(checkPermission({ tool: 'bash', target: 'git status' }, cfg)).toBe('deny')
    expect(checkPermission({ tool: 'write_file', target: 'a.ts' }, cfg)).toBe('deny')
  })

  it('deny rules beat every mode', () => {
    const cfg = base('acceptEdits', { deny: ['write_file(secret.txt)'] })
    expect(checkPermission({ tool: 'write_file', target: 'secret.txt' }, cfg)).toBe('deny')
  })
})

describe('rule syntax (PERM-3)', () => {
  it('uses path glob semantics for file tools and command semantics for bash', () => {
    // `*` does not cross `/` for paths; `**` does.
    expect(ruleMatchesRule('write_file(src/*.ts)', 'write_file', 'src/a.ts')).toBe(true)
    expect(ruleMatchesRule('write_file(src/*.ts)', 'write_file', 'src/nested/a.ts')).toBe(false)
    expect(ruleMatchesRule('write_file(src/**/*.ts)', 'write_file', 'src/nested/a.ts')).toBe(true)
    // For commands `*` matches spaces and slashes.
    expect(ruleMatchesRule('bash(npm *)', 'bash', 'npm run build -- --watch')).toBe(true)
    expect(ruleMatchesRule('bash(rm -rf *)', 'bash', 'rm -rf /')).toBe(true)
    // Windows path separators are normalised.
    expect(ruleMatchesRule('write_file(src/**)', 'write_file', 'src\\nested\\a.ts')).toBe(true)
  })

  it('matches bare tool names and wildcarded tool names', () => {
    expect(ruleMatchesRule('read_file', 'read_file', 'a.ts')).toBe(true)
    expect(ruleMatchesRule('web_*', 'web_fetch', 'https://example.com')).toBe(true)
    expect(ruleMatchesRule('read_file(.env*)', 'read_file', '.env.local')).toBe(true)
  })

  it('persists a command-family rule for simple npm commands', () => {
    expect(persistRuleFor('bash', 'npm test')).toBe('bash(npm *)')
    expect(persistRuleFor('bash', 'npm run build')).toBe('bash(npm *)')
    expect(persistRuleFor('bash', 'npm')).toBe('bash(npm)')
    expect(ruleMatchesRule(persistRuleFor('bash', 'npm test')!, 'bash', 'npm install')).toBe(true)
  })

  it('does not widen a compound shell command when persisting', () => {
    const rule = persistRuleFor('bash', 'npm test && rm -rf /')
    expect(rule).toBe('bash(npm test && rm -rf /)')
    expect(ruleMatchesRule(rule!, 'bash', 'npm test')).toBe(false)
    expect(ruleMatchesRule(rule!, 'bash', 'npm test && rm -rf /')).toBe(true)
  })

  it('persists exact rules for file paths and refuses targets with glob characters', () => {
    expect(persistRuleFor('write_file', 'src/a.ts')).toBe('write_file(src/a.ts)')
    expect(persistRuleFor('bash', 'echo *')).toBeUndefined()
    expect(persistRuleFor('read_file')).toBe('read_file')
  })
})

describe('narrowPermissionSets', () => {
  it('never lets a skill widen an ask into an allow', () => {
    const current = rules({ ask: ['bash(*)'] })
    const narrowed = narrowPermissionSets(current, { allow: ['bash(*)'] })
    expect(narrowed.allow).toEqual([])
    expect(narrowed.ask).toEqual(['bash(*)'])
  })

  it('lets a skill add deny rules', () => {
    const current = rules({ allow: ['bash(npm test*)'] })
    const narrowed = narrowPermissionSets(current, { deny: ['bash(npm test*)'] })
    expect(narrowed.deny).toEqual(['bash(npm test*)'])
    // The allow rule is dropped because the skill narrowed it away.
    expect(narrowed.allow).toEqual([])
  })

  it('keeps the narrower of two allow rules', () => {
    const current = rules({ allow: ['bash(npm test*)', 'bash(npm run *)'] })
    const narrowed = narrowPermissionSets(current, { allow: ['bash(npm test*)'] })
    expect(narrowed.allow).toEqual(['bash(npm test*)'])
  })
})
