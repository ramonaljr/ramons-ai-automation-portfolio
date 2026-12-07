import { agentOnboardingSchema, agentSavePayload } from '@/lib/mission-control/agents'
import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const unavailable = 'Agent onboarding is unavailable.'

// Onboarding commands for one agent: save a draft (create or edit), submit it for onboarding, or
// activate it. Owner session only. The database owns every rule; activation in particular needs a
// fresh passing check reported by the worker, which this route cannot supply or skip.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 40_000)

    if ('response' in read) return read.response
    const command = agentOnboardingSchema.safeParse(read.body)

    if (!command.success) {
      return privateJson({ error: command.error.issues[0]?.message ?? 'Supply a valid onboarding command.' }, 400)
    }

    const { data, error } =
      command.data.action === 'save'
        ? await access.db.rpc('mc_agent_save', { p_command: agentSavePayload(command.data) })
        : command.data.action === 'submit'
          ? await access.db.rpc('mc_agent_transition', {
              p_agent: command.data.agentId,
              p_to: 'onboarding',
              p_note: null,
              p_expected_status: command.data.expectedStatus ?? null
            })
          : await access.db.rpc('mc_agent_activate', {
              p_agent: command.data.agentId,
              p_expected_status: command.data.expectedStatus ?? null
            })

    if (error) return agentRpcFailure(error, unavailable)
    if (!data) return privateJson({ error: unavailable }, 503)

    return privateJson({ agent: data })
  } catch {
    return privateJson({ error: unavailable }, 503)
  }
}
