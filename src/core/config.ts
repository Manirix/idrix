import { z } from 'zod'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'

import type { GateLevel, PermissionMode } from './permissions.js'

/**
 * Idrix configuration (CFG-1 settings layering).
 *
 * Layers are merged in this order (later wins for scalars/objects):
 *   1. global config       ~/.idrix/config.json        (providers, roles, limits)
 *   2. user settings       ~/.idrix/settings.json      (permissions, gates)
 *   3. project settings    <cwd>/.idrix/settings.json  (shared, checked in)
 *   4. project local       <cwd>/.idrix/settings.local.json (machine-local, gitignored)
 *
 * Permission rule arrays (`allow`, `ask`, `deny`) are unioned across layers
 * instead of replaced, so a project cannot erase a user's deny rules and a
 * local override can only add rules. Other arrays (e.g. `fallback`) are
 * replaced as before.
 *
 * Provider API keys are NEVER stored here — only the *name* of the env var
 * that holds the key (PROV-5). The key itself lives in the environment or in
 * the credentials store.
 */

export const providerTypeSchema = z.enum([
  'openrouter',
  'google',
  'openai',
  'anthropic',
  'deepseek',
  'moonshot',
  'openai-compatible',
  'ollama',
  'lmstudio',
])

export type ProviderType = z.infer<typeof providerTypeSchema>

export const providerSchema = z.object({
  type: providerTypeSchema,
  apiKeyEnv: z.string().optional(),
  baseURL: z.string().optional(),
  /** Static key. Discouraged; env var or credentials store is preferred. Never logged. */
  apiKey: z.string().optional(),
})

export type ProviderConfig = z.infer<typeof providerSchema>

export const roleSchema = z.object({
  provider: z.string(),
  model: z.string(),
})

export type RoleConfig = z.infer<typeof roleSchema>

/**
 * Per-model capability overrides (PROV-6). Keyed by `provider/model`
 * (provider is the config key), e.g. `"deepseek/deepseek-chat": { "contextWindow": 64000 }`.
 * Unset fields fall back to built-in presets, then to safe defaults.
 */
export const modelCapabilitiesSchema = z.object({
  tools: z.boolean().optional(),
  vision: z.boolean().optional(),
  streaming: z.boolean().optional(),
  contextWindow: z.number().int().positive().optional(),
  inputCostPerMTok: z.number().nonnegative().optional(),
  outputCostPerMTok: z.number().nonnegative().optional(),
  free: z.boolean().optional(),
})

export type ModelCapabilitiesConfig = z.infer<typeof modelCapabilitiesSchema>

export const permissionModeSchema = z.enum(['default', 'acceptEdits', 'plan', 'dontAsk'])
export const gateLevelSchema = z.enum(['minimal', 'normal', 'strict'])

export const configSchema = z.object({
  providers: z.record(z.string(), providerSchema).default({}),
  roles: z.record(z.string(), roleSchema).default({
    code: { provider: 'openrouter', model: 'openrouter/free' },
    planner: { provider: 'openrouter', model: 'openrouter/free' },
    vision: { provider: 'openrouter', model: 'openrouter/free' },
    fast: { provider: 'openrouter', model: 'openrouter/free' },
  }),
  /** Per-model capability and pricing overrides (PROV-6, PROV-7). */
  models: z.record(z.string(), modelCapabilitiesSchema).default({}),
  /**
   * Ordered fallback chain for roles (PROV-4): role names (e.g. "fast") or
   * "provider/model" strings. Used after the primary role model is throttled.
   */
  fallback: z.array(z.string()).default([]),
  limits: z
    .object({
      maxStepsPerTurn: z.number().int().positive().default(40),
      tokenBudgetPerTask: z.number().int().positive().default(400_000),
      /** Fraction of a model's context window that triggers auto-compaction (CORE-5). */
      autoCompactAt: z.number().min(0.1).max(0.95).default(0.8),
      /** Tokens kept free for the response; also caps the auto-compaction threshold. */
      contextReserveTokens: z.number().int().nonnegative().default(2048),
    })
    .default({
      maxStepsPerTurn: 40,
      tokenBudgetPerTask: 400_000,
      autoCompactAt: 0.8,
      contextReserveTokens: 2048,
    }),
  permissions: z
    .object({
      allow: z.array(z.string()).default([]),
      ask: z.array(z.string()).default([]),
      deny: z.array(z.string()).default([]),
      /** PERM-1 permission mode. */
      mode: permissionModeSchema.default('default'),
    })
    .default({ allow: [], ask: [], deny: [], mode: 'default' }),
  /** AGENT-4 human-in-the-loop gate strictness. */
  gates: gateLevelSchema.default('normal'),
})

export type IdrixConfig = z.infer<typeof configSchema>

export const DEFAULT_CONFIG: IdrixConfig = configSchema.parse({})

/** Home directory for global Idrix state: ~/.idrix (or $IDRIX_HOME). */
export function globalDir(): string {
  const override = process.env.IDRIX_HOME
  if (override !== undefined && override.trim() !== '') return resolve(override.trim())
  return join(homedir(), '.idrix')
}

export function globalConfigPath(home: string = globalDir()): string {
  return join(home, 'config.json')
}

export function userSettingsPath(home: string = globalDir()): string {
  return join(home, 'settings.json')
}

/** Project-local Idrix directory: <cwd>/.idrix */
export function projectDir(cwd: string): string {
  return join(cwd, '.idrix')
}

export function projectSettingsPath(cwd: string): string {
  return join(projectDir(cwd), 'settings.json')
}

export function projectLocalSettingsPath(cwd: string): string {
  return join(projectDir(cwd), 'settings.local.json')
}

function readJsonFile(path: string): unknown {
  if (!existsSync(path)) return {}
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown
  } catch (err) {
    throw new Error(
      `Idrix: could not parse ${path}: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Deep merge plain objects; arrays and scalars are replaced, not concatenated. */
export function mergeConfig<T>(base: T, override: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override === undefined ? base : (override as T)
  }
  const out: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue
    const current = out[key]
    out[key] = isPlainObject(current) && isPlainObject(value) ? mergeConfig(current, value) : value
  }
  return out as T
}

const RULE_KEYS = ['allow', 'ask', 'deny'] as const

/**
 * Merge configuration layers with settings-layering semantics: permission rule
 * arrays are unioned across every layer (order preserved, duplicates removed);
 * everything else is deep-merged with later layers winning.
 */
export function mergeConfigLayers(layers: unknown[]): unknown {
  let merged: unknown = {}
  const unions: Record<(typeof RULE_KEYS)[number], string[]> = {
    allow: [],
    ask: [],
    deny: [],
  }
  const ruleKeysSeen = new Set<(typeof RULE_KEYS)[number]>()

  for (const layer of layers) {
    if (layer === undefined || layer === null) continue
    if (!isPlainObject(layer)) {
      merged = layer
      continue
    }
    const perms = layer.permissions
    if (isPlainObject(perms)) {
      for (const key of RULE_KEYS) {
        const value = perms[key]
        if (Array.isArray(value)) {
          ruleKeysSeen.add(key)
          for (const item of value) {
            if (typeof item === 'string' && !unions[key].includes(item)) unions[key].push(item)
          }
        }
      }
    }
    merged = mergeConfig(merged, layer)
  }

  if (!isPlainObject(merged) || !isPlainObject(merged.permissions)) return merged
  const permissions: Record<string, unknown> = { ...merged.permissions }
  for (const key of RULE_KEYS) {
    if (ruleKeysSeen.has(key) && Array.isArray(merged.permissions[key])) {
      permissions[key] = unions[key]
    }
  }
  return { ...merged, permissions }
}

export interface LoadConfigOptions {
  /** Override the global ~/.idrix directory (tests, portable setups). */
  globalDir?: string
}

/**
 * Load and merge all configuration layers.
 * Invalid config throws with a path so the user can fix it.
 */
export function loadConfig(
  cwd: string = process.cwd(),
  options: LoadConfigOptions = {},
): IdrixConfig {
  const home = options.globalDir ?? globalDir()
  const layers = [
    readJsonFile(globalConfigPath(home)),
    readJsonFile(userSettingsPath(home)),
    readJsonFile(projectSettingsPath(cwd)),
    readJsonFile(projectLocalSettingsPath(cwd)),
  ]
  const merged = mergeConfigLayers(layers)

  const parsed = configSchema.safeParse(merged)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ')
    throw new Error(`Idrix: invalid configuration — ${issues}`)
  }
  return parsed.data
}

/** Resolve permission mode for the active UI mode and settings. */
export function effectivePermissionMode(
  settingsMode: PermissionMode,
  uiMode: 'plan' | 'build',
): PermissionMode {
  return uiMode === 'plan' ? 'plan' : settingsMode === 'plan' ? 'default' : settingsMode
}

/** Resolve gate level with a fallback for partial configs. */
export function effectiveGates(gates: GateLevel | undefined): GateLevel {
  return gates ?? 'normal'
}
