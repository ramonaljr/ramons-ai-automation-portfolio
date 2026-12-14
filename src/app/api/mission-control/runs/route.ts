import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { parseRuns, runTotals } from '@/lib/mission-control/runs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The newest Hermes runs with their tokens and USD.
export async function GET(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const raw = new URL(request.url).searchParams.get('limit')
    const requested = raw && /^\d+$/.test(raw) ? Number(raw) : 0
    const limit = requested > 0 ? Math.min(200, requested) : 50
    const { data, error } = await ctx.db.rpc('mc_runs_recent', { p_limit: limit })

    if (error) return privateJson({ runs: [], totals: runTotals([]), available: false })

    const runs = parseRuns(data)

    return privateJson({ runs, totals: runTotals(runs), available: true })
  } catch {
    return privateJson({ error: 'Runs are unavailable.' }, 503)
  }
}
