import { createClient } from '@supabase/supabase-js'

import { businessEventSchema } from '@/lib/mission-control/events'
import { privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'

export async function POST(request: Request) {
  const credential = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const owner = process.env.IDEA_OWNER_ID

  if (!credential) return privateJson({ error: 'Invalid intake credential.' }, 401)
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

  try {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })

    const { data, error } = await db.rpc('mc_ingest_business_event', {
      p_owner: owner,
      p_credential: credential.toLowerCase(),
      p_event: event.data
    })

    if (error?.code === '28000') return privateJson({ error: 'Invalid intake credential.' }, 401)
    if (error?.code === '42501') return privateJson({ error: 'Event is outside the credential scope.' }, 403)
    if (error?.code === '22023') return privateJson({ error: 'Event facts are invalid.' }, 400)
    if (error?.code === 'MC409') return privateJson({ error: 'Event ID already exists with different facts.' }, 409)
    if (error || !data) return privateJson({ error: 'Event intake is unavailable.' }, 503)

    return privateJson(data, data.duplicate === true ? 200 : 201)
  } catch {
    return privateJson({ error: 'Event intake is unavailable.' }, 503)
  }
}
