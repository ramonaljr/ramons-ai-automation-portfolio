export type WorkerPollStatus = 'current' | 'stale' | 'unavailable' | 'not_configured' | null

// The overview comes from the Kanban board bridge, but the worker reports on its own. A missing board must not
// read as Hermes being offline while the worker is still polling.
export function boardDownLabel(worker: WorkerPollStatus): string {
  if (worker === 'current') return 'Hermes online'
  if (worker === 'stale') return 'Hermes worker not polling · board not connected'

  return 'Hermes offline'
}

export function parseWorkerPollStatus(value: unknown): WorkerPollStatus {
  if (!value || typeof value !== 'object') return null
  const status = (value as { status?: unknown }).status

  return status === 'current' || status === 'stale' || status === 'unavailable' || status === 'not_configured'
    ? status
    : null
}

// The Kanban board view is optional telemetry. When the worker itself is checking in, a missing or unreachable
// board must not flip the whole cockpit to "degraded" or the heartbeat to "offline".
export function boardOnlyDown(
  overview: { status?: string | null; stale?: boolean } | null | undefined,
  runtime: { status?: string | null } | null | undefined
): boolean {
  const boardDown = overview?.status === 'error' || overview?.status === 'disconnected' || Boolean(overview?.stale)

  return boardDown && runtime?.status === 'current'
}
