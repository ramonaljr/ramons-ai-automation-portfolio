import { createClient } from '@supabase/supabase-js'

import { actionConfiguration, getConnectorStatuses, parseAuthorizePayload } from '@/lib/mission-control/actions'
import { privateJson, tooMany } from '@/lib/mission-control/owner'
import { consumeRateLimit, requestClientKey } from '@/lib/rate-limit'

export async function POST(request: Request) {
  try {
    const cfg = actionConfiguration()
    const owner = process.env.IDEA_OWNER_ID
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    const used = consumeRateLimit(`authorize:${requestClientKey(request)}`, 120, 60_000)

    if (!used.allowed) return tooMany(used.retryAfterSeconds)

    if (!cfg?.enabled || !owner || !url || !key) return privateJson({ allowed: false }, 503)
    const text = await request.text()
    let input: unknown = null

    try {
      input = text.length < 24000 ? JSON.parse(text) : null
    } catch {
      return privateJson({ allowed: false }, 400)
    }

    const parsed = parseAuthorizePayload(input, cfg.list)

    if (!parsed.ok) return privateJson({ allowed: false }, parsed.status)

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

    return privateJson(
      { allowed: result.data === true && !result.error },
      result.error ? 503 : result.data === true ? 200 : 403
    )
  } catch {
    return privateJson({ allowed: false }, 503)
  }
}
