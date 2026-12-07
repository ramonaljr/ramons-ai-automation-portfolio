import { isUuid, parseConsults } from '@/lib/mission-control/consults'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Consults between agents, newest last. Owner only. Pass missionId to limit the list to one mission.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const missionId = new URL(request.url).searchParams.get('missionId')

  if (missionId !== null && !isUuid(missionId)) return privateJson({ error: 'Choose a mission.' }, 400)

  const { data, error } = await access.db.rpc('mc_consults_list', { p_mission: missionId })

  // The migration may not be applied yet; show an empty list rather than an error.
  if (error) return privateJson({ consults: [], available: false })

  return privateJson({ consults: parseConsults(data), available: true })
}

// The owner cancels an open consult: the consult is declined and the asking step is ready again.
export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  let input: unknown

  try {
    const text = await request.text()

    if (Buffer.byteLength(text) > 512) return privateJson({ error: 'The request is too large.' }, 413)
    input = JSON.parse(text)
  } catch {
    return privateJson({ error: 'The request could not be read.' }, 400)
  }

  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null

  if (!body || Object.keys(body).length !== 2 || body.action !== 'cancel' || !isUuid(body.consultId)) {
    return privateJson({ error: 'Send action "cancel" and a consultId.' }, 400)
  }

  const { error } = await access.db.rpc('mc_consult_cancel', { p_consult: body.consultId })

  if (error?.code === 'P0002') return privateJson({ error: 'That consult was not found.' }, 404)
  if (error?.code === 'MC409') return privateJson({ error: 'That consult is no longer open.' }, 409)
  if (error) return privateJson({ error: 'The consult could not be cancelled.' }, 503)

  return privateJson({ ok: true })
}
