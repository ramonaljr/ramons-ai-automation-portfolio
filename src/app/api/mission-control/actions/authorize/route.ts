import { createClient } from '@supabase/supabase-js'

import { actionConfiguration, getConnectorStatuses, parseAuthorizePayload } from '@/lib/mission-control/actions'
import { privateJson, tooMany } from '@/lib/mission-control/owner'
import { blockedFor, consumeRateLimit, requestClientKey } from '@/lib/rate-limit'

const MAX_BODY_BYTES = 24_000

export async function POST(request: Request) {
  const client = requestClientKey(request)
  const failureKey = `authorize-fail:${client}`
  const wait = blockedFor(failureKey, 30)

  if (wait) return tooMany(wait)
  const used = consumeRateLimit(`authorize:${client}`, 120, 60_000)

  if (!used.allowed) return tooMany(used.retryAfterSeconds)

  const refuse = (status: number) => {
    consumeRateLimit(failureKey, 30, 10 * 60_000)

    return privateJson({ allowed: false }, status)
  }

  try {
    const cfg = actionConfiguration()
    const owner = process.env.IDEA_OWNER_ID
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

    if (!cfg?.enabled || !owner || !url || !key) return privateJson({ allowed: false }, 503)

    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
      return refuse(413)
    }

    const text = await request.text()

    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return refuse(413)

    let input: unknown = null

    try {
      input = JSON.parse(text)
    } catch {
      return refuse(400)
    }

    const parsed = parseAuthorizePayload(input, cfg.list)

    if (!parsed.ok) return refuse(parsed.status)

    if (parsed.mode === 'clickup') {
      if (!cfg.clickupEnabled) return privateJson({ allowed: false }, 503)
    } else {
      const connector = getConnectorStatuses().find(c => c.actionType === parsed.actionType)

      if (!connector?.enabled) return privateJson({ allowed: false }, 503)
    }

    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

    const result =
      parsed.mode === 'clickup'
        ? await db.rpc('mc_action_consume', {
            p_key: cfg.key,
            p_owner: owner,
            p_action: parsed.operationId,
            p_claim: parsed.claimToken,
            p_title: parsed.title,
            p_items: parsed.checklist,
            p_list: parsed.listId
          })
        : await db.rpc('mc_action_consume_typed', {
            p_key: cfg.key,
            p_owner: owner,
            p_action: parsed.operationId,
            p_claim: parsed.claimToken,
            p_action_type: parsed.actionType
          })

    if (result.error) return privateJson({ allowed: false }, 503)
    if (result.data !== true) return refuse(403)

    return privateJson({ allowed: true }, 200)
  } catch {
    return privateJson({ allowed: false }, 503)
  }
}
