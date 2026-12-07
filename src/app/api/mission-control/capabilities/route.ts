import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import {
  capabilityCommandSchema,
  parseCapabilitiesOverview,
  saveCommandPayload,
  type CapabilityCommand
} from '@/lib/mission-control/capabilities'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The capability catalog, pending task-agent requests and pool usage. Owner only.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const { data, error } = await access.db.rpc('mc_capabilities_overview')

  // The migration may not be applied yet; the section then stays hidden.
  if (error) return privateJson({ ...parseCapabilitiesOverview(null), available: false })

  return privateJson({ ...parseCapabilitiesOverview(data), available: true })
}

type Db = Awaited<ReturnType<typeof getMissionOwner>>['db']

function runCommand(db: NonNullable<Db>, command: CapabilityCommand) {
  switch (command.action) {
    case 'save':
      return db.rpc('mc_capability_save', { p_command: saveCommandPayload(command) })
    case 'approve':
      return db.rpc('mc_capability_approve', { p_capability: command.capabilityId })
    case 'retire':
      return db.rpc('mc_capability_retire', { p_capability: command.capabilityId })
    case 'auto_accept':
      return db.rpc('mc_capability_set_auto_accept', { p_capability: command.capabilityId, p_enabled: command.enabled })
    case 'start':
      return db.rpc('mc_task_agent_start', {
        p_mission: command.missionId,
        p_capability: command.capabilityId,
        p_instruction: command.instruction
      })
    case 'decide':
      return db.rpc('mc_task_agent_decide', {
        p_run: command.runId,
        p_approve: command.approve,
        p_reason: command.reason ?? null
      })
  }
}

// One owner command per request. The database re-checks every rule (approved capabilities only,
// pool and mission limits, frozen content) and answers in plain language; this route only checks
// the session and the shape of the command.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 12_000)

    if ('response' in read) return read.response
    const command = capabilityCommandSchema.safeParse(read.body)

    if (!command.success) return privateJson({ error: 'Supply a valid capability command.' }, 400)

    const { data, error } = await runCommand(access.db, command.data)

    if (error?.code === 'P0002')
      return privateJson({ error: 'That capability, request or mission was not found.' }, 404)
    if (error) return agentRpcFailure(error, 'Capabilities are unavailable.')
    if (!data) return privateJson({ error: 'Capabilities are unavailable.' }, 503)

    return privateJson({ result: data })
  } catch {
    return privateJson({ error: 'Capabilities are unavailable.' }, 503)
  }
}
