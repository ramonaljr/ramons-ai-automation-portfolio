import { createClient } from '@supabase/supabase-js'

import { ALWAYS_ON_UNAVAILABLE, isMissingRpc, outboxDispatchSchema, uniqueIds } from '@/lib/mission-control/always-on'
import { privateJson, tooMany } from '@/lib/mission-control/owner'
import { blockedFor, consumeRateLimit, requestClientKey } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The n8n Outbox dispatcher's only door, with an intake key whose source is `outbox`. It claims due
// notifications (urgent, or the daily digest) and marks what it posted as sent or failed. Quiet hours,
// mute, the daily cap and the digest time are all decided in the database. This route never calls a
// model and never sends anything itself.

const MAX_BODY_BYTES = 8192

export async function POST(request: Request) {
  const credential = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const owner = process.env.IDEA_OWNER_ID
  const client = requestClientKey(request)
  const failureKey = `outbox-dispatch-fail:${client}`
  const wait = blockedFor(failureKey, 30)

  if (wait) return tooMany(wait)
  const used = consumeRateLimit(`outbox-dispatch:${client}`, 60, 60_000)

  if (!used.allowed) return tooMany(used.retryAfterSeconds)

  const refused = () => {
    consumeRateLimit(failureKey, 30, 10 * 60_000)

    return privateJson({ error: 'Invalid intake credential.' }, 401)
  }

  if (!credential) return refused()
  if (!url || !key || !owner) return privateJson({ error: 'The outbox is unavailable.' }, 503)

  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    return privateJson({ error: 'The request is too large.' }, 413)
  }

  let payload: unknown

  try {
    const body = await request.text()

    if (Buffer.byteLength(body) > MAX_BODY_BYTES) return privateJson({ error: 'The request is too large.' }, 413)
    payload = JSON.parse(body)
  } catch {
    return privateJson({ error: 'A JSON command is required.' }, 400)
  }

  const parsed = outboxDispatchSchema.safeParse(payload)

  if (!parsed.success) {
    return privateJson({ error: 'Send {action: "claim", mode} or {action: "mark", claimToken, ids, status}.' }, 400)
  }

  try {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })

    const command = parsed.data

    const { data, error } =
      command.action === 'claim'
        ? await db.rpc('mc_outbox_claim', {
            p_owner: owner,
            p_credential: credential.toLowerCase(),
            p_mode: command.mode
          })
        : await db.rpc('mc_outbox_mark', {
            p_owner: owner,
            p_credential: credential.toLowerCase(),
            p_claim: command.claimToken,
            p_ids: uniqueIds(command.ids),
            p_status: command.status,
            p_error: command.error ?? null
          })

    if (error?.code === '28000') return refused()
    if (error?.code === '42501') return privateJson({ error: 'This key is not an outbox dispatcher key.' }, 403)
    if (error?.code === '22023') return privateJson({ error: 'The outbox command is invalid.' }, 400)
    if (error?.code === 'P0002') return privateJson({ error: 'Those outbox items were not found.' }, 404)
    if (error?.code === 'MC409') return privateJson({ error: 'That claim is no longer current. Claim again.' }, 409)
    if (isMissingRpc(error)) return privateJson({ error: ALWAYS_ON_UNAVAILABLE }, 503)
    if (error) return privateJson({ error: 'The outbox is unavailable.' }, 503)

    return privateJson(data ?? { ok: true })
  } catch {
    return privateJson({ error: 'The outbox is unavailable.' }, 503)
  }
}
