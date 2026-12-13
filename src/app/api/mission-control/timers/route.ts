import { timersCommandSchema } from '@/lib/mission-control/always-on'
import { ownerFailure, readOwnerBody } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Follow-up and schedule timers. Agents add follow-ups through the worker; the owner can only read them
// here and cancel a pending one.

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  try {
    const { data, error } = await access.db.rpc('mc_timers_snapshot')

    if (error || !data) return ownerFailure(error, { unavailable: 'Timers are unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'Timers are unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const body = await readOwnerBody(request, 1024)

  if (body.response) return body.response

  const parsed = timersCommandSchema.safeParse(body.value)

  if (!parsed.success) return privateJson({ error: 'Choose a timer to cancel.' }, 400)

  try {
    const { data, error } = await access.db.rpc('mc_timer_cancel', { p_id: parsed.data.id })

    if (error || !data) {
      return ownerFailure(error, {
        unavailable: 'The timer could not be canceled.',
        notFound: 'That timer was not found. Refresh and try again.',
        conflict: 'That timer already fired or was canceled.'
      })
    }

    return privateJson(data)
  } catch {
    return privateJson({ error: 'The timer could not be canceled.' }, 503)
  }
}
