import { createClient } from '@supabase/supabase-js'

import {
  ALWAYS_ON_UNAVAILABLE,
  INBOX_EVENT_MAX_BYTES,
  inboxEventForRpc,
  inboxEventSchema,
  isMissingRpc
} from '@/lib/mission-control/always-on'
import { ownerFailure, retryInboxItem } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson, tooMany } from '@/lib/mission-control/owner'
import { blockedFor, consumeRateLimit, requestClientKey } from '@/lib/rate-limit'
import { eventIsFresh } from '@/lib/security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The always-on event inbox.
// - POST with an intake key (`Authorization: Bearer <64 hex>`): n8n and other apps hand in an event.
//   It is only written to the inbox; the worker on the VPS routes it later. This path never calls a
//   model and never starts work by itself.
// - POST with the owner's session and `{action: "retry", id}`: a failed row goes back to pending (the
//   same as POST /api/mission-control/inbox/retry).
// - GET with the owner's session: the inbox snapshot.

const intakeKey = /^Bearer ([a-f0-9]{64})$/i

// A signed-in owner's session token is a JWT (three dot-separated base64url parts); an intake key is
// 64 hex characters. Anything that is not a JWT stays on the intake path and is refused there.
const sessionToken = /^Bearer\s+eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const raw = new URL(request.url).searchParams.get('limit')
  const limit = raw === null ? 50 : Number(raw)

  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    return privateJson({ error: 'Choose a limit from 1 to 200.' }, 400)
  }

  try {
    const { data, error } = await access.db.rpc('mc_inbox_snapshot', { p_limit: limit })

    if (error || !data) return ownerFailure(error, { unavailable: 'The inbox is unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'The inbox is unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization') ?? ''

  if (!intakeKey.test(authorization) && sessionToken.test(authorization)) return retryInboxItem(request)

  return ingest(request, intakeKey.exec(authorization)?.[1])
}

async function ingest(request: Request, credential: string | undefined) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const owner = process.env.IDEA_OWNER_ID
  const client = requestClientKey(request)
  const failureKey = `inbox-fail:${client}`
  const wait = blockedFor(failureKey, 30)

  if (wait) return tooMany(wait)
  const used = consumeRateLimit(`inbox:${client}`, 120, 60_000)

  if (!used.allowed) return tooMany(used.retryAfterSeconds)

  const refused = () => {
    consumeRateLimit(failureKey, 30, 10 * 60_000)

    return privateJson({ error: 'Invalid intake credential.' }, 401)
  }

  if (!credential) return refused()
  if (!url || !key || !owner) return privateJson({ error: 'Event intake is unavailable.' }, 503)

  if (Number(request.headers.get('content-length')) > INBOX_EVENT_MAX_BYTES) {
    return privateJson({ error: 'Event payload is too large.' }, 413)
  }

  let payload: unknown

  try {
    const body = await request.text()

    if (Buffer.byteLength(body) > INBOX_EVENT_MAX_BYTES)
      return privateJson({ error: 'Event payload is too large.' }, 413)
    payload = JSON.parse(body)
  } catch {
    return privateJson({ error: 'A JSON inbox event is required.' }, 400)
  }

  const event = inboxEventSchema.safeParse(payload)

  if (!event.success) return privateJson({ error: 'Supply a supported event kind and its payload.' }, 400)

  // A captured old request can't come back as new work: the event must have happened in the last 30 days.
  if (!eventIsFresh(event.data.occurredAt)) {
    return privateJson({ error: 'The event time is too old or in the future.' }, 400)
  }

  try {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })

    const { data, error } = await db.rpc('mc_inbox_ingest', {
      p_owner: owner,
      p_credential: credential.toLowerCase(),
      p_event: inboxEventForRpc(event.data)
    })

    if (error?.code === '28000') return refused()
    if (error?.code === '42501') return privateJson({ error: 'Event is outside the credential scope.' }, 403)
    if (error?.code === '22023') return privateJson({ error: 'Event facts are invalid.' }, 400)
    if (error?.code === 'MC409') return privateJson({ error: 'Event ID already exists with different facts.' }, 409)
    if (isMissingRpc(error)) return privateJson({ error: ALWAYS_ON_UNAVAILABLE }, 503)
    if (error || !data) return privateJson({ error: 'Event intake is unavailable.' }, 503)

    return privateJson(data, data.duplicate === true ? 200 : 202)
  } catch {
    return privateJson({ error: 'Event intake is unavailable.' }, 503)
  }
}
