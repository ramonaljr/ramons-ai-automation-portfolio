import { createClient } from '@supabase/supabase-js'

import { businessEventSchema } from '@/lib/mission-control/events'
import { privateJson, tooMany } from '@/lib/mission-control/owner'
import { blockedFor, consumeRateLimit, requestClientKey } from '@/lib/rate-limit'
import { eventIsFresh } from '@/lib/security'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  const credential = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const owner = process.env.IDEA_OWNER_ID
  const client = requestClientKey(request)
  const failureKey = `events-fail:${client}`
  const wait = blockedFor(failureKey, 30)

  if (wait) return tooMany(wait)
  const used = consumeRateLimit(`events:${client}`, 120, 60_000)

  if (!used.allowed) return tooMany(used.retryAfterSeconds)

  const refused = () => {
    consumeRateLimit(failureKey, 30, 10 * 60_000)

    return privateJson({ error: 'Invalid intake credential.' }, 401)
  }

  if (!credential) return refused()
  if (!url || !key || !owner) return privateJson({ error: 'Event intake is unavailable.' }, 503)

  if (Number(request.headers.get('content-length')) > 8192) {
    return privateJson({ error: 'Event payload is too large.' }, 413)
  }

  let payload: unknown

  try {
    const body = await request.text()

    if (Buffer.byteLength(body) > 8192) return privateJson({ error: 'Event payload is too large.' }, 413)
    payload = JSON.parse(body)
  } catch {
    return privateJson({ error: 'A JSON business event is required.' }, 400)
  }

  const event = businessEventSchema.safeParse(payload)

  if (!event.success) return privateJson({ error: 'Supply a supported event and its normalized facts.' }, 400)

  // A captured old request can't come back as new work: the event must have happened in the last 30 days.
  if (!eventIsFresh(event.data.occurredAt)) {
    return privateJson({ error: 'The event time is too old or in the future.' }, 400)
  }

  try {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })

    const { data, error } = await db.rpc('mc_ingest_business_event', {
      p_owner: owner,
      p_credential: credential.toLowerCase(),
      p_event: event.data
    })

    if (error?.code === '28000') return refused()
    if (error?.code === '42501') return privateJson({ error: 'Event is outside the credential scope.' }, 403)
    if (error?.code === '22023') return privateJson({ error: 'Event facts are invalid.' }, 400)
    if (error?.code === 'MC409') return privateJson({ error: 'Event ID already exists with different facts.' }, 409)
    if (error || !data) return privateJson({ error: 'Event intake is unavailable.' }, 503)

    return privateJson(data, data.duplicate === true ? 200 : 201)
  } catch {
    return privateJson({ error: 'Event intake is unavailable.' }, 503)
  }
}
