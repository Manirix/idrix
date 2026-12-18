/**
 * Permission engine (MODE-3, PERM-1..3, and the non-negotiable
 * "reading is free; writes/commands/network require permission" rule).
 *
 * Rule syntax in settings files (`.idrix/settings.json`, `settings.local.json`
 * or the user settings file):
 *   { "permissions": {
 *       "allow": ["read_file", "list_dir", "grep", "bash(npm test*)", "bash(npm run *)"],
 *       "ask":   ["write_file", "edit_file", "bash(*)"],
 *       "deny":  ["bash(rm -rf *)", "read_file(.env*)"] } }
 *
 * Resolution order: deny → allow → ask → mode/default.
 *
 * Rule shapes:
 *   - `tool`            matches any call of that tool (tool may contain `*`)
 *   - `tool(pattern)`   matches calls whose target matches `pattern`
 *
 * Pattern syntax:
 *   - For file/path tools: `*` matches within one path segment, `**` crosses
 *     segments, `?` matches one character.
 *   - For other tools (e.g. bash commands): `*` matches any run of characters
 *     (including spaces and `/`), `?` matches one character.
 *
 * Permission modes (PERM-1):
 *   - default     reads are free; everything else asks unless rules say otherwise
 *   - acceptEdits file writes/edits are allowed (unless deny/ask rules match);
 *                 shell and other tools still ask
 *   - plan        read-only tools only; everything else is denied
 *   - dontAsk     never prompts: non-read tools not explicitly allowed are denied
 *   (`auto` and `bypass` modes are post-v1 per the plan.)
 *
 * IMPORTANT: skills, plugins and MCP servers can only ever *narrow* permissions.
 * `narrowPermissionSets` is the only way they are allowed to change a decision.
 */

export type Decision = 'allow' | 'ask' | 'deny'

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'dontAsk'

export type GateLevel = 'minimal' | 'normal' | 'strict'

export interface PermissionRules {
  allow: string[]
  ask: string[]
  deny: string[]
}

export interface PermissionRequest {
  /** Tool name, e.g. "bash". */
  tool: string
  /** Optional target: command string, file path, URL. */
  target?: string
  /** Extra context shown to the user in the approval prompt. */
  description?: string
}

export interface PermissionConfig {
  rules: PermissionRules
  /** Permission mode (PERM-1). Defaults to `default`. */
  mode?: PermissionMode
  /** Legacy alias for `mode: 'acceptEdits'` (MODE-4). */
  autoAcceptEdits?: boolean
}

export interface PermissionDecision {
  decision: Decision
  /** Human-readable reason when the decision was not a default allow/ask. */
  reason?: string
}

function globToRegex(glob: string, pathMode: boolean): RegExp {
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!
    if (c === '*') {
      if (glob[i + 1] === '*') {
        out += '.*'
        i++
        if (glob[i + 1] === '/') i++
      } else {
        out += pathMode ? '[^/]*' : '.*'
      }
    } else if (c === '?') {
      out += pathMode ? '[^/]' : '.'
    } else if ('.+^${}()|[]\\'.includes(c)) {
      out += '\\' + c
    } else {
      out += c
    }
  }
  return new RegExp(`^${out}$`)
}

/** Tools whose target is a project-relative path (path glob semantics). */
const PATH_TARGET_TOOLS = new Set([
  'read_file',
  'write_file',
  'edit_file',
  'list_dir',
  'glob',
  'grep',
])

/** Tools that only mutate files (MODE-4 auto-accept-edits scope). */
export const EDIT_TOOLS = new Set(['write_file', 'edit_file'])

function normalizeTarget(tool: string, target: string | undefined): string | undefined {
  if (target === undefined) return undefined
  if (PATH_TARGET_TOOLS.has(tool)) {
    return target.replace(/\\/g, '/')
  }
  return target
}

/**
 * Check whether a rule string matches a tool call.
 * Exported for tests and for the settings UI.
 */
export function ruleMatchesRule(
  rule: string,
  tool: string,
  target?: string,
): boolean {
  const open = rule.indexOf('(')
  if (open === -1) {
    // Bare tool name, possibly with a glob.
    return globToRegex(rule, false).test(tool)
  }
  if (!rule.endsWith(')')) return false
  const ruleTool = rule.slice(0, open)
  const pattern = rule.slice(open + 1, -1)
  if (!globToRegex(ruleTool, false).test(tool)) return false
  const normalized = normalizeTarget(tool, target)
  if (normalized === undefined) return false
  return globToRegex(pattern, PATH_TARGET_TOOLS.has(tool)).test(normalized)
}

/** Check whether a requested rule narrows / keeps a current rule. */
function ruleNarrows(currentRule: string, requestedRule: string): boolean {
  // Exact match keeps the rule.
  if (currentRule === requestedRule) return true

  // Extract tool name and optional pattern.
  const currentOpen = currentRule.indexOf('(')
  const requestedOpen = requestedRule.indexOf('(')

  const currentTool = currentOpen === -1 ? currentRule : currentRule.slice(0, currentOpen)
  const requestedTool = requestedOpen === -1 ? requestedRule : requestedRule.slice(0, requestedOpen)

  // Tool names must match (bare tool or tool(name)).
  if (currentTool !== requestedTool) return false

  // Both have patterns — check narrowing.
  if (currentOpen !== -1 && requestedOpen !== -1) {
    const currentPat = currentRule.slice(currentOpen + 1, -1)
    const requestedPat = requestedRule.slice(requestedOpen + 1, -1)
    const curHasStar = currentPat.includes('*')
    const reqHasStar = requestedPat.includes('*')

    if (curHasStar && reqHasStar) {
      const curPrefix = currentPat.replace('*', '').toLowerCase()
      const reqPrefix = requestedPat.replace('*', '').toLowerCase()
      return reqPrefix.length > curPrefix.length
    }
    if (curHasStar && !reqHasStar) return true
    if (!curHasStar && reqHasStar) return false
    return false
  }

  // Only current has pattern (requested is bare tool).
  if (currentOpen !== -1 && requestedOpen === -1) return true
  // Only requested has pattern (current is bare tool).
  if (currentOpen === -1 && requestedOpen !== -1) return false

  return false
}

function effectiveMode(cfg: PermissionConfig): PermissionMode {
  if (cfg.mode) return cfg.mode
  return cfg.autoAcceptEdits ? 'acceptEdits' : 'default'
}

/**
 * Decide whether a tool call needs approval, with a reason for non-standard
 * decisions. Order: deny → plan guard → allow → mode → ask → default.
 */
export function checkPermissionDetailed(
  req: PermissionRequest,
  cfg: PermissionConfig,
): PermissionDecision {
  const { allow, ask, deny } = cfg.rules
  const target = req.target
  const mode = effectiveMode(cfg)
  const readOnly = READ_ONLY_TOOLS.has(req.tool)

  for (const rule of deny) {
    if (ruleMatchesRule(rule, req.tool, target)) {
      return { decision: 'deny', reason: "Blocked by the project's deny rules." }
    }
  }

  // MODE-1 / PERM-1: plan mode is read-only, even if an allow rule matches.
  if (mode === 'plan' && !readOnly) {
    return {
      decision: 'deny',
      reason: `${req.tool} is not available in PLAN mode (read-only).`,
    }
  }

  for (const rule of allow) {
    if (ruleMatchesRule(rule, req.tool, target)) {
      return { decision: 'allow' }
    }
  }

  // PERM-1 dontAsk: never prompt; non-read tools that are not explicitly
  // allowed are denied.
  if (mode === 'dontAsk') {
    if (ask.some((rule) => ruleMatchesRule(rule, req.tool, target))) {
      return {
        decision: 'deny',
        reason: 'The project is in dontAsk mode; this action was not explicitly allowed.',
      }
    }
    if (readOnly) return { decision: 'allow' }
    return {
      decision: 'deny',
      reason: 'The project is in dontAsk mode; this action was not explicitly allowed.',
    }
  }

  for (const rule of ask) {
    if (ruleMatchesRule(rule, req.tool, target)) {
      return { decision: 'ask' }
    }
  }

  // MODE-4 / PERM-1: auto-accept edits (file writes only), shell still asks.
  if (mode === 'acceptEdits' && EDIT_TOOLS.has(req.tool)) {
    return { decision: 'allow' }
  }

  // Default: reading is free, everything else asks.
  if (readOnly) return { decision: 'allow' }
  return { decision: 'ask' }
}

/** Backwards-compatible wrapper returning just the decision. */
export function checkPermission(req: PermissionRequest, cfg: PermissionConfig): Decision {
  return checkPermissionDetailed(req, cfg).decision
}

/**
 * Derive the permission rule persisted when the user picks
 * "yes, don't ask again for this project".
 *
 * For a simple shell command (no chaining/redirection) the first word becomes
 * a command pattern, so "yes, don't ask again" for `npm test` persists
 * `bash(npm *)`. Compound commands are persisted verbatim so approving one
 * command can never silently approve a chained command.
 */
export function persistRuleFor(tool: string, target?: string): string | undefined {
  if (target === undefined || target.trim() === '') return tool
  // Glob metacharacters would change the meaning of an "exact" persisted rule.
  if (/[*?\n\r]/.test(target)) return undefined

  if (tool === 'bash') {
    const trimmed = target.trim()
    const compound = /(?:&&|\|\||[;|<>`]|\$\()/.test(trimmed)
    if (!compound) {
      const parts = trimmed.split(/\s+/)
      const head = parts[0] ?? ''
      if (head !== '' && /^[A-Za-z0-9._/-]+$/.test(head)) {
        if (parts.length === 1) return `bash(${trimmed})`
        return `bash(${head} *)`
      }
    }
    return `bash(${trimmed})`
  }

  return `${tool}(${target})`
}

/**
 * Narrow permissions — used by skills/plugins/MCP servers, which may only remove
 * permissions, never add them.
 *
 * Given the current rules and a set of rules a skill wants to apply, produce the
 * intersection. A skill asking to allow `bash(*)` against a user config that asks
 * for `bash(*)` leaves the result as `ask`, never `allow`.
 */
export function narrowPermissionSets(
  current: PermissionRules,
  requested: Partial<PermissionRules>,
): PermissionRules {
  let allow = [...current.allow]
  let ask = [...current.ask]
  let deny = [...current.deny]

  // If the skill explicitly requests allow/ask, filter current rules to only
  // those that the requested rules match/narrow.
  if (requested.allow !== undefined) {
    allow =
      requested.allow.length > 0
        ? current.allow.filter((r) => requested.allow!.some((nr) => ruleNarrows(r, nr)))
        : []
  }
  if (requested.ask !== undefined) {
    ask =
      requested.ask.length > 0
        ? current.ask.filter((r) => requested.ask!.some((nr) => ruleNarrows(r, nr)))
        : []
  }

  // If the skill requests deny, remove any matching rules from allow/ask
  // and add them to deny.
  if (requested.deny !== undefined && requested.deny.length > 0) {
    const requestedDeny = requested.deny
    // Remove from allow
    allow = allow.filter((r) => !requestedDeny.some((dr) => ruleNarrows(r, dr)))
    // Remove from ask
    ask = ask.filter((r) => !requestedDeny.some((dr) => ruleNarrows(r, dr)))
    // Add to deny
    deny = union(deny, requestedDeny)
  }

  return { allow, ask, deny }
}

/**
 * Tools that do not mutate the filesystem, spawn processes or touch the
 * network. Writing, commands and network calls always go through permissions.
 */
export const READ_ONLY_TOOLS = new Set(['read_file', 'list_dir', 'glob', 'grep', 'todo'])

/** Union of two rule arrays (deduped). */
function union(a: string[], b: string[]): string[] {
  return Array.from(new Set([...a, ...b]))
}
