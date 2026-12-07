import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { parseTokenCapital } from '@/lib/mission-control/token-capital'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Today's token use per agent against its daily budget, and why an agent is held. Owner only. The
// migration may not be applied yet; the section then stays hidden.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const days = Number(new URL(request.url).searchParams.get('days') ?? 14)
  const { data, error } = await access.db.rpc('mc_agent_capital', { p_days: Number.isInteger(days) ? days : 14 })

  if (error) return privateJson({ ...parseTokenCapital(null), available: false })

  return privateJson(parseTokenCapital(data))
}
