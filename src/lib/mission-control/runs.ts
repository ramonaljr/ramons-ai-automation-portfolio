/**
 * The Runs list: one row per Hermes attempt with its step, status, tokens and USD. USD is what the
 * worker reported; runs on the ChatGPT login often report tokens only, so a missing cost stays null
 * instead of reading as $0.
 */

export type RunRow = {
  id: string
  missionId: string
  missionTitle: string
  assignmentId: string
  stepTitle: string
  profile: string
  purpose: 'assignment' | 'review'
  status: 'leased' | 'running' | 'submitted' | 'blocked' | 'expired' | 'superseded'
  startedAt: string
  finishedAt: string | null
  tokensIn: number | null
  tokensOut: number | null
  tokensTotal: number | null
  costUsd: number | null
  billingSource: string | null
  model: string | null
}

const statuses = new Set(['leased', 'running', 'submitted', 'blocked', 'expired', 'superseded'])

function num(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value

  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

function text(value: unknown, max = 200): string | null {
  return typeof value === 'string' && value.trim() ? value.slice(0, max) : null
}

export function parseRuns(value: unknown): RunRow[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    const id = text(row.id, 64)
    const startedAt = text(row.startedAt, 64)

    if (!id || !startedAt || Number.isNaN(Date.parse(startedAt)) || !statuses.has(String(row.status))) return []

    return [
      {
        id,
        missionId: text(row.missionId, 64) ?? '',
        missionTitle: text(row.missionTitle) ?? 'Untitled mission',
        assignmentId: text(row.assignmentId, 64) ?? '',
        stepTitle: text(row.stepTitle) ?? 'Step',
        profile: text(row.profile, 60) ?? '',
        purpose: row.purpose === 'review' ? 'review' : 'assignment',
        status: row.status as RunRow['status'],
        startedAt,
        finishedAt: text(row.finishedAt, 64),
        tokensIn: num(row.tokensIn),
        tokensOut: num(row.tokensOut),
        tokensTotal: num(row.tokensTotal),
        costUsd: num(row.costUsd),
        billingSource: text(row.billingSource, 30),
        model: text(row.model, 80)
      }
    ]
  })
}

export type RunTotals = { runs: number; tokens: number; costUsd: number; costMissing: number; running: number }

export function runTotals(runs: RunRow[]): RunTotals {
  return runs.reduce<RunTotals>(
    (sum, run) => ({
      runs: sum.runs + 1,
      tokens: sum.tokens + (run.tokensTotal ?? 0),
      costUsd: sum.costUsd + (run.costUsd ?? 0),
      costMissing:
        sum.costMissing + (run.costUsd === null && run.status !== 'leased' && run.status !== 'running' ? 1 : 0),
      running: sum.running + (run.status === 'leased' || run.status === 'running' ? 1 : 0)
    }),
    { runs: 0, tokens: 0, costUsd: 0, costMissing: 0, running: 0 }
  )
}

export function runDurationSeconds(run: Pick<RunRow, 'startedAt' | 'finishedAt'>): number | null {
  if (!run.finishedAt) return null
  const ms = Date.parse(run.finishedAt) - Date.parse(run.startedAt)

  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null
}
