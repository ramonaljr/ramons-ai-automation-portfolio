import { outboxCommandSchema } from '@/lib/mission-control/always-on'
import { ownerFailure, readOwnerBody } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The outbox: today's notifications and their state, "Mute for 2 hours", and cancelling a queued item.
// Sending happens only in the n8n dispatcher (POST /api/mission-control/outbox/dispatch). Pacing
// settings are saved through /api/mission-control/always-on.

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  try {
    const { data, error } = await access.db.rpc('mc_outbox_snapshot')

    if (error || !data) return ownerFailure(error, { unavailable: 'The outbox is unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'The outbox is unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const body = await readOwnerBody(request, 1024)

  if (body.response) return body.response

  const parsed = outboxCommandSchema.safeParse(body.value)

  if (!parsed.success) return privateJson({ error: 'Mute for up to 24 hours, or choose an item to cancel.' }, 400)

  try {
    const command = parsed.data

    const { data, error } =
      command.action === 'mute'
        ? await access.db.rpc('mc_outbox_mute', { p_minutes: command.minutes })
        : await access.db.rpc('mc_outbox_cancel', { p_id: command.id })

    if (error) {
      return ownerFailure(error, {
        unavailable: 'The outbox could not be updated.',
        notFound: 'That item was not found. Refresh and try again.',
        conflict: 'That item was already sent or canceled.'
      })
    }

    return privateJson(data ?? { ok: true })
  } catch {
    return privateJson({ error: 'The outbox could not be updated.' }, 503)
  }
}
