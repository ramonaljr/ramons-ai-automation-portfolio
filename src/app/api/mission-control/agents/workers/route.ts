import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { parseWorkerAgentsOverview, workerRouteSchema } from '@/lib/mission-control/worker-agents'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Nash and Miku with their inbox counts, routed triggers and the shared owner memory. Owner only.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const { data, error } = await access.db.rpc('mc_worker_agents_overview')

  // The migration may not be applied yet; the section then stays hidden.
  if (error) return privateJson({ ...parseWorkerAgentsOverview(null), available: false })

  return privateJson({ ...parseWorkerAgentsOverview(data), available: true })
}

// Route a schedule or an intake credential to a worker agent (or clear it). The database refuses a
// target that is not an active worker agent; this route only checks the session and the command.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 2048)

    if ('response' in read) return read.response
    const command = workerRouteSchema.safeParse(read.body)

    if (!command.success) return privateJson({ error: 'Supply a valid routing command.' }, 400)

    const { data, error } =
      command.data.kind === 'schedule'
        ? await access.db.rpc('mc_schedule_route', { p_template: command.data.template, p_agent: command.data.agentId })
        : await access.db.rpc('mc_event_credential_route', {
            p_credential: command.data.credentialId,
            p_agent: command.data.agentId
          })

    if (error?.code === 'P0002') return privateJson({ error: 'That schedule or event source was not found.' }, 404)
    if (error?.code === '28000') return privateJson({ error: 'Sign in to Mission Control.' }, 401)
    if (error) return agentRpcFailure(error, 'Routing is unavailable.')
    if (!data) return privateJson({ error: 'Routing is unavailable.' }, 503)

    return privateJson({ route: data })
  } catch {
    return privateJson({ error: 'Routing is unavailable.' }, 503)
  }
}
