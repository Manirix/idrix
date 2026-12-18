import { diffStats, unifiedDiff } from '../core/diff.js'
import { protectedPathReason, resolveInRoot, toRelative } from '../core/paths.js'
import {
  EDIT_TOOLS,
  READ_ONLY_TOOLS,
  checkPermissionDetailed,
  persistRuleFor,
  type Decision,
  type GateLevel,
  type PermissionConfig,
  type PermissionMode,
  type PermissionRequest,
} from '../core/permissions.js'

/**
 * AGENT-4 — human-in-the-loop gates.
 *
 * Every risky tool call passes through `evaluateGate`, which combines:
 *   - the permission rule engine (MODE-3, PERM-1...3);
 *   - PERM-2 protected paths — never silently modified, even in acceptEdits;
 *   - AGENT-4 gate strictness (`minimal` / `normal` / `strict`);
 *   - HIST-3 large-edit diff confirmation (normal/ strict, interactive runs);
 *   - MODE-3 persistable "don't ask again" rule derivation.
 *
 * The tool agent is the only caller; UI components render the resulting
 * decision, diff preview and plan-approval choices.
 */

export const LARGE_EDIT_THRESHOLD = 40

export interface PlannedChange {
  /** Absolute path of the file being changed. */
  filePath: string
  /** Current content, or undefined for a new file. */
  before?: string
  /** Content that would be written. */
  after?: string
}

export interface GateRequest extends PermissionRequest {
  /** File change details for edit tools (used for diff previews). */
  change?: PlannedChange
}

export interface GateContext {
  root: string
  gates?: GateLevel
  /**
   * Whether an interactive approval prompt is available. When false (headless
   * mode), the large-edit diff gate is skipped so explicit allow rules can
   * still run without a human at the keyboard.
   */
  interactive?: boolean
}

export interface GateResult {
  decision: Decision
  reason?: string
  /** Whether the UI may offer "yes, don't ask again for this project". */
  allowPersist: boolean
  /** Unified diff to show before applying a large edit. */
  preview?: string
  largeEdit: boolean
  /** Rule to persist if the user chooses yes-always. */
  persistRule?: string
}

function relativeProtectedReason(root: string, target: string): string | undefined {
  let abs: string
  try {
    abs = resolveInRoot(root, target)
  } catch {
    return undefined
  }
  return protectedPathReason(toRelative(root, abs))
}

export function previewChange(root: string, change: PlannedChange): string {
  let rel: string
  try {
    rel = toRelative(root, change.filePath)
  } catch {
    rel = change.filePath
  }
  return unifiedDiff(rel || change.filePath, change.before, change.after)
}

export function evaluateGate(
  req: GateRequest,
  cfg: PermissionConfig,
  ctx: GateContext,
): GateResult {
  const gates = ctx.gates ?? 'normal'
  const mode: PermissionMode = cfg.mode ?? (cfg.autoAcceptEdits ? 'acceptEdits' : 'default')
  const base = checkPermissionDetailed(req, cfg)
  let decision = base.decision
  let reason = base.reason
  let forcedByGate = false

  let preview: string | undefined
  let largeEdit = false
  if (req.change && EDIT_TOOLS.has(req.tool)) {
    preview = previewChange(ctx.root, req.change)
    const stats = diffStats(preview)
    largeEdit = stats.added + stats.removed >= LARGE_EDIT_THRESHOLD
  }

  if (decision === 'deny') {
    return {
      decision,
      reason,
      allowPersist: false,
      largeEdit,
      ...(largeEdit && preview ? { preview } : {}),
    }
  }

  // PERM-2: protected paths are never silently written. They always require an
  // explicit, non-persisted approval; in dontAsk/headless runs they are denied.
  if (req.target !== undefined && EDIT_TOOLS.has(req.tool)) {
    const protectedReason = relativeProtectedReason(ctx.root, req.target)
    if (protectedReason !== undefined) {
      forcedByGate = true
      decision = mode === 'dontAsk' ? 'deny' : 'ask'
      reason = `Protected path (${protectedReason}) requires explicit approval.`
    }
  }

  // AGENT-4 strict gates: every non-read-only action requires confirmation,
  // even when an allow rule or acceptEdits would normally auto-approve it.
  if (gates === 'strict' && !READ_ONLY_TOOLS.has(req.tool) && decision !== 'deny') {
    if (decision === 'allow') {
      decision = mode === 'dontAsk' ? 'deny' : 'ask'
      reason = reason ?? 'Strict gates require confirmation for every risky action.'
      // A deny caused by strict + dontAsk still has a clear reason.
      if (decision === 'deny') {
        reason = 'Strict gates require confirmation, but dontAsk mode never prompts.'
      }
      forcedByGate = true
    }
    // Under strict gates, allow rules are never persisted from the prompt.
    forcedByGate = true
  }

  // HIST-3: large edits show a diff and require confirmation in interactive
  // normal/strict runs, even when a rule or acceptEdits would allow them.
  if (
    preview &&
    largeEdit &&
    gates !== 'minimal' &&
    ctx.interactive !== false &&
    decision !== 'deny'
  ) {
    if (decision === 'allow') {
      decision = mode === 'dontAsk' ? 'deny' : 'ask'
      reason =
        decision === 'deny'
          ? 'Large edits require confirmation, but dontAsk mode never prompts.'
          : 'Large edit: review the diff before applying it.'
      forcedByGate = true
    }
  }

  let allowPersist = decision === 'ask' && !forcedByGate && gates !== 'strict'
  const persistRule =
    decision === 'ask' && allowPersist ? persistRuleFor(req.tool, req.target) : undefined
  if (decision === 'ask' && !persistRule) allowPersist = false

  return {
    decision,
    ...(reason !== undefined ? { reason } : {}),
    allowPersist,
    ...(largeEdit && preview ? { preview } : {}),
    largeEdit,
    ...(persistRule !== undefined ? { persistRule } : {}),
  }
}

// ---------------------------------------------------------------------------
// PERM-4 — plan approval
// ---------------------------------------------------------------------------

export type PlanApprovalChoice = 'build' | 'auto-accept-edits' | 'edit-plan' | 'keep-planning'

export interface PlanApprovalOption {
  choice: PlanApprovalChoice
  label: string
  description?: string
}

/** Approval menu choices from PRD §4 "Plan mode". */
export function planApprovalOptions(gates: GateLevel = 'normal'): PlanApprovalOption[] {
  const options: PlanApprovalOption[] = [
    { choice: 'build', label: 'Yes, switch to BUILD mode' },
    { choice: 'auto-accept-edits', label: 'Yes, and auto-accept edits' },
    { choice: 'edit-plan', label: 'Edit the plan' },
    { choice: 'keep-planning', label: 'Keep planning' },
  ]
  // Strict gates never allow auto-accept-edits.
  return gates === 'strict' ? options.filter((o) => o.choice !== 'auto-accept-edits') : options
}

export interface PlanApprovalState {
  mode: 'plan' | 'build'
  permissionMode: PermissionMode
}

/** Apply a plan approval choice to the UI mode / permission mode state. */
export function applyPlanApproval(
  choice: PlanApprovalChoice,
  current: PlanApprovalState,
): PlanApprovalState {
  switch (choice) {
    case 'build':
      return { mode: 'build', permissionMode: 'default' }
    case 'auto-accept-edits':
      return { mode: 'build', permissionMode: 'acceptEdits' }
    case 'edit-plan':
    case 'keep-planning':
      return { mode: 'plan', permissionMode: current.permissionMode }
  }
}
