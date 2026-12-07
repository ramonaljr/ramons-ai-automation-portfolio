import { parseAgentRoster } from '@/lib/mission-control/agents'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The agent roster from the registry. Owner only and read only: registry writes are owner RPCs added
// in a later slice, and the worker credential can never write it.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const { data, error } = await access.db.rpc('mc_agent_roster')

  // The migration may not be applied yet; the dashboard then keeps its built-in roster.
  if (error) return privateJson({ agents: [], available: false })

  return privateJson({ agents: parseAgentRoster(data), available: true })
}
