/**
 * Local-only scope guard (PRD SEC-3 / docs/PRD.md §5.2.5).
 *
 * Dynamic tests run only against localhost, 127.0.0.0/8 and ::1, or the port
 * the audit process itself started — never another host, IP, domain or the
 * user's network range. Refused targets are recorded so the report can note
 * that dynamic probes were skipped rather than executed.
 */

export type ScopeCheck = 'ok' | 'refused' | 'localOnly'

const LOCAL_HOSTS: ReadonlyArray<string> = ['localhost', '::1']

function normalizeTarget(target: string): { host: string; port: number } {
  // Strip protocol and any path.
  const rest = target
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
  // Bracketed IPv6, e.g. [::1]:8080
  if (rest.startsWith('[')) {
    const end = rest.indexOf(']')
    if (end !== -1) {
      const host = rest.slice(1, end).toLowerCase()
      const after = rest.slice(end + 1)
      const port = /^:(\d+)$/.test(after) ? Number.parseInt(after.slice(1), 10) : 0
      return { host, port }
    }
  }
  // Bare IPv6 literal (more than one colon) has no port.
  if ((rest.match(/:/g) ?? []).length > 1) {
    return { host: rest.toLowerCase(), port: 0 }
  }
  const idx = rest.lastIndexOf(':')
  if (idx !== -1 && /^\d+$/.test(rest.slice(idx + 1))) {
    return {
      host: rest.slice(0, idx).toLowerCase(),
      port: Number.parseInt(rest.slice(idx + 1), 10),
    }
  }
  return { host: rest.toLowerCase(), port: 0 }
}

/**
 * Local-only means loopback: localhost, ::1 and 127.0.0.0/8. Private LAN ranges
 * (10/8, 172.16/12, 192.168/16) are NOT local-only — they are other machines on
 * the user's network and must be refused.
 */
function matchesLocal(host: string): boolean {
  if (LOCAL_HOSTS.includes(host)) return true
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) {
    return host.split('.').every((part) => Number(part) >= 0 && Number(part) <= 255)
  }
  return false
}

/** Check whether a target host is local-only. Throws on genuinely refused targets. */
export function assertLocal(target: string, selfPort = 0): ScopeCheckResult {
  const { host, port } = normalizeTarget(target)
  if (matchesLocal(host)) {
    return { status: 'ok', host, port: selfPort || port, refused: false }
  }
  throw new Error(
    `Refused to scan ${target} — dynamic tests run only against localhost / your own local copy.`,
  )
}

export interface ScopeCheckResult {
  status: 'ok' | 'refused'
  host: string
  port: number
  refused: boolean
  /** Why the target was refused. Present only when `refused` is true. */
  reason?: string
}

/** Used by scanDirectory overrides so scanDirectory can record refused targets. */
export function localOnlyTargetGuard(target: string, selfPort = 0): ScopeCheckResult {
  try {
    assertLocal(target, selfPort)
    return { status: 'ok', host: normalizeTarget(target).host, port: selfPort, refused: false }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    return {
      status: 'refused',
      host: normalizeTarget(target).host,
      port: selfPort,
      refused: true,
      reason: msg,
    }
  }
}
