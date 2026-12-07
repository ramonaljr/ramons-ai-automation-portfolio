import { missionCommandSchema } from '@/lib/mission-control/missions'
import { getMissionOwner, privateJson as reply } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function unavailable() {
  return reply({ error: 'Mission storage is unavailable.' }, 503)
}

export async function GET(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    const { data, error } = await context.db.rpc('mc_missions_snapshot')

    return error || !data ? unavailable() : reply(data)
  } catch {
    return unavailable()
  }
}

export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response

    if (Number(request.headers.get('content-length')) > 65_536) {
      return reply({ error: 'Mission command is too large.' }, 413)
    }

    let body: unknown

    try {
      const input = await request.text()

      if (input.length > 65_536) return reply({ error: 'Mission command is too large.' }, 413)
      body = JSON.parse(input)
    } catch {
      return reply({ error: 'A JSON mission command is required.' }, 400)
    }

    const command = missionCommandSchema.safeParse(body)

    if (!command.success) return reply({ error: 'Supply a valid mission command and its required fields.' }, 400)

    const rpc =
      command.data.action === 'reassign'
        ? 'mc_assignment_reassign'
        : command.data.action === 'replan'
          ? 'mc_request_replan'
          : 'mc_mission_apply'

    const { data, error } = await context.db.rpc(rpc, { p_command: command.data })

    if (error?.code === 'P0002') return reply({ error: 'Mission, assignment, or engagement was not found.' }, 404)
    if (error?.code === 'MC409')
      return reply({ error: 'The current mission state or version does not allow that change.' }, 409)
    if (error?.code === '22023') return reply({ error: 'That command is invalid for this mission.' }, 400)

    return error || !data ? unavailable() : reply(data)
  } catch {
    return unavailable()
  }
}
