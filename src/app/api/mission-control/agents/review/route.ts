import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import { reviewCommandSchema } from '@/lib/mission-control/governance'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Record that the owner reviewed one agent. This pushes the next review 30 days out; it never
// changes the agent's status. Owner only.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 2_000)

    if ('response' in read) return read.response
    const command = reviewCommandSchema.safeParse(read.body)

    if (!command.success) return privateJson({ error: 'Supply a valid review.' }, 400)

    const { data, error } = await access.db.rpc('mc_agent_review', {
      p_agent: command.data.agentId,
      p_note: command.data.note ?? null
    })

    if (error) return agentRpcFailure(error, 'Reviews are unavailable.')
    if (!data) return privateJson({ error: 'Reviews are unavailable.' }, 503)

    return privateJson({ result: data })
  } catch {
    return privateJson({ error: 'Reviews are unavailable.' }, 503)
  }
}
