import { alwaysOnSettingsSchema } from '@/lib/mission-control/always-on'
import { ownerFailure, readOwnerBody } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The always-on switches and numbers (inbox, batching, dedup, timers, outbox, digest, quiet hours,
// urgent cap). POST takes any subset and answers with the full settings. Turning timers on also copies
// the owner's schedules into timers once; the database does that.

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  try {
    const { data, error } = await access.db.rpc('mc_always_on_settings')

    if (error || !data) return ownerFailure(error, { unavailable: 'Always-on settings are unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'Always-on settings are unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const body = await readOwnerBody(request, 2048)

  if (body.response) return body.response

  const parsed = alwaysOnSettingsSchema.safeParse(body.value)

  if (!parsed.success) {
    return privateJson(
      { error: 'Check the settings: times as HH:MM, a time zone such as Asia/Manila, numbers within range.' },
      400
    )
  }

  try {
    const { data, error } = await access.db.rpc('mc_always_on_settings_save', { p_settings: parsed.data })

    if (error || !data) {
      return ownerFailure(error, {
        unavailable: 'The settings could not be saved.',
        invalid: 'Check the settings and try again.'
      })
    }

    return privateJson(data)
  } catch {
    return privateJson({ error: 'The settings could not be saved.' }, 503)
  }
}
