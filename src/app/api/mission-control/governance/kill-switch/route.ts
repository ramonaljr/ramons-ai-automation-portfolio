import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import { governanceCommandSchema } from '@/lib/mission-control/governance'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Pause or resume every agent of a kind or a department at once. Owner only. The database pauses
// active agents, resumes only those this switch paused, and writes one audit row per agent.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 2_000)

    if ('response' in read) return read.response
    const command = governanceCommandSchema.safeParse(read.body)

    if (!command.success || command.data.action !== 'kill_switch') {
      return privateJson({ error: 'Supply a valid kill switch command.' }, 400)
    }

    const { data, error } = await access.db.rpc('mc_governance_kill_switch', {
      p_scope: command.data.scope,
      p_value: command.data.value,
      p_paused: command.data.paused
    })

    if (error?.code === 'P0002') return privateJson({ error: 'No agents match that kind or department.' }, 404)
    if (error) return agentRpcFailure(error, 'The kill switch is unavailable.')
    if (!data) return privateJson({ error: 'The kill switch is unavailable.' }, 503)

    return privateJson({ result: data })
  } catch {
    return privateJson({ error: 'The kill switch is unavailable.' }, 503)
  }
}
