import { agentActionTarget, agentTransitionSchema, parseAgentRoster } from '@/lib/mission-control/agents'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The agent roster from the registry. Owner only.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const { data, error } = await access.db.rpc('mc_agent_roster')

  // The migration may not be applied yet; the dashboard then keeps its built-in roster.
  if (error) return privateJson({ agents: [], available: false })

  return privateJson({ agents: parseAgentRoster(data), available: true })
}

// Pause, resume or retire one agent. The database owns the state machine: this route only checks
// the owner session, validates the command and maps the database's refusals to status codes.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    if (Number(request.headers.get('content-length')) > 4096) return privateJson({ error: 'Request too large.' }, 413)
    const input = await request.text()

    if (Buffer.byteLength(input, 'utf8') > 4096) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(input)
    } catch {
      return privateJson({ error: 'A JSON command is required.' }, 400)
    }

    const command = agentTransitionSchema.safeParse(body)

    if (!command.success) return privateJson({ error: 'Supply a valid agent command.' }, 400)

    const { data, error } = await access.db.rpc('mc_agent_transition', {
      p_agent: command.data.agentId,
      p_to: agentActionTarget[command.data.action],
      p_note: command.data.note ?? null,
      p_expected_status: command.data.expectedStatus ?? null
    })

    if (error?.code === 'P0002') return privateJson({ error: 'Agent was not found.' }, 404)

    // MC409 carries a plain-language reason written in the migration (illegal move, work in progress).
    if (error?.code === 'MC409') return privateJson({ error: error.message }, 409)
    if (error?.code === '42501') return privateJson({ error: 'Sign in to Mission Control.' }, 401)
    if (error || !data) return privateJson({ error: 'Agent lifecycle is unavailable.' }, 503)

    return privateJson({ agent: data })
  } catch {
    return privateJson({ error: 'Agent lifecycle is unavailable.' }, 503)
  }
}
