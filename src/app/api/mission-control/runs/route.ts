import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { parseRuns, runTotals } from '@/lib/mission-control/runs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The newest Hermes runs with their tokens and USD.
export async function GET(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response
  const requested = Number(new URL(request.url).searchParams.get('limit') ?? 50)
  const limit = Number.isSafeInteger(requested) ? Math.min(200, Math.max(1, requested)) : 50
  const { data, error } = await ctx.db.rpc('mc_runs_recent', { p_limit: limit })

  if (error) return privateJson({ runs: [], totals: runTotals([]), available: false })

  const runs = parseRuns(data)

  return privateJson({ runs, totals: runTotals(runs), available: true })
}
