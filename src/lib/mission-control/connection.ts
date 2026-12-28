export type WorkerPollStatus = 'current' | 'stale' | 'unavailable' | 'not_configured' | null

export type RuntimeConnectionState = 'ok' | 'paused' | 'stale' | 'not_configured' | 'unavailable'

export function resolveRuntimeState(
  runtime: { status?: string | null; dispatchPaused?: boolean; settings?: { dispatchPaused?: boolean } | null } | null | undefined,
  unavailable = false
): RuntimeConnectionState {
  if (!runtime) return 'unavailable'
  if (runtime.status === 'not_configured') return 'not_configured'
  if (runtime.status === 'stale') return 'stale'
  if (unavailable || runtime.status === 'unavailable' || runtime.status !== 'current') return 'unavailable'
  if (runtime.dispatchPaused === true || runtime.settings?.dispatchPaused === true) return 'paused'

  return 'ok'
}

export function runtimeStateLabel(state: RuntimeConnectionState): string {
  switch (state) {
    case 'ok':
      return 'Hermes online'
    case 'paused':
      return 'Hermes paused · dispatch paused'
    case 'stale':
      return 'Hermes worker stale'
    case 'not_configured':
      return 'Hermes not configured'
    case 'unavailable':
    default:
      return 'Hermes offline'
  }
}

// The overview comes from the Kanban board bridge, but the worker reports on its own. A missing board must not
// read as Hermes being offline while the worker is still polling.
export function boardDownLabel(worker: WorkerPollStatus, options?: { dispatchPaused?: boolean }): string {
  if (worker === 'current') {
    return options?.dispatchPaused ? 'Hermes paused · dispatch paused' : 'Hermes online'
  }

  if (worker === 'stale') return 'Hermes worker not polling · board not connected'
  if (worker === 'not_configured') return 'Hermes not configured'

  return 'Hermes offline'
}

export function parseWorkerPollStatus(value: unknown): WorkerPollStatus {
  if (!value || typeof value !== 'object') return null
  const status = (value as { status?: unknown }).status

  return status === 'current' || status === 'stale' || status === 'unavailable' || status === 'not_configured'
    ? status
    : null
}

// The Kanban board view is optional telemetry. When the worker itself is checking in and dispatch is active,
// a missing or unreachable board must not flip the whole cockpit to "degraded" or the heartbeat to "offline".
// Stale, not_configured, unavailable, or paused worker states must never be hidden behind a false-green status.
export function boardOnlyDown(
  overview: { status?: string | null; stale?: boolean } | null | undefined,
  runtime: { status?: string | null; dispatchPaused?: boolean; settings?: { dispatchPaused?: boolean } | null } | null | undefined
): boolean {
  const boardDown = overview?.status === 'error' || overview?.status === 'disconnected' || Boolean(overview?.stale)
  const paused = runtime?.dispatchPaused === true || runtime?.settings?.dispatchPaused === true

  return boardDown && runtime?.status === 'current' && !paused
}
