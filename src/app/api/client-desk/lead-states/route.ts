import { ownerFailure } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Hermes' state for each lead on Leads & Pipeline (queued, drafting, draft ready, done, failed), with
// its mission and any follow-up date. Read only; owner only, like the rest of Client Desk.
export async function GET(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    const { data, error } = await context.db.rpc('mc_lead_states')

    if (error || !data) return ownerFailure(error, { unavailable: 'Lead states are unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'Lead states are unavailable.' }, 503)
  }
}
