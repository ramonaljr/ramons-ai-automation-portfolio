import { createClient } from '@supabase/supabase-js'

import { actionConfiguration, uuid } from '@/lib/mission-control/actions'
import { privateJson } from '@/lib/mission-control/owner'

export async function POST(request: Request) {
  const cfg = actionConfiguration()
  const owner = process.env.IDEA_OWNER_ID
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!cfg?.enabled || !owner || !url || !key) return privateJson({ allowed: false }, 503)
  const text = await request.text()
  let input

  try {
    input = text.length < 24000 && JSON.parse(text)
  } catch {
    return privateJson({ allowed: false }, 400)
  }

  if (
    !input ||
    typeof input.operationId !== 'string' ||
    !uuid.test(input.operationId) ||
    typeof input.claimToken !== 'string' ||
    !uuid.test(input.claimToken) ||
    typeof input.title !== 'string' ||
    !Array.isArray(input.checklist) ||
    input.listId !== cfg.list
  )
    return privateJson({ allowed: false }, 400)
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

  const result = await db.rpc('mc_action_consume', {
    p_key: cfg.key,
    p_owner: owner,
    p_action: input.operationId,
    p_claim: input.claimToken,
    p_title: input.title,
    p_items: input.checklist,
    p_list: input.listId
  })

  return privateJson(
    { allowed: result.data === true && !result.error },
    result.error ? 503 : result.data === true ? 200 : 403
  )
}
