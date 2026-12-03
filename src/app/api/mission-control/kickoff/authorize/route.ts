import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

import { isKickoffClaimToken, kickoffConfiguration, KICKOFF_OPERATION_ID } from '@/lib/mission-control/kickoff'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function reply(allowed: boolean, status: number) {
  return NextResponse.json({ allowed }, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function POST(request: Request) {
  const configuration = kickoffConfiguration()
  const owner = process.env.IDEA_OWNER_ID
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!configuration || !owner || !url || !anonKey) return reply(false, 503)
  if (Number(request.headers.get('content-length')) > 256) return reply(false, 400)

  let payload: unknown

  try {
    const body = await request.text()

    if (body.length > 256) return reply(false, 400)
    payload = JSON.parse(body)
  } catch {
    return reply(false, 400)
  }

  if (!payload || typeof payload !== 'object' || !('operationId' in payload) || !('claimToken' in payload) ||
    payload.operationId !== KICKOFF_OPERATION_ID || !isKickoffClaimToken(payload.claimToken)) {
    return reply(false, 400)
  }

  try {
    const supabase = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })

    const { data, error } = await supabase.rpc('mc_kickoff_consume_v2', {
      p_control_key: configuration.controlKey,
      p_owner: owner,
      p_claim_token: payload.claimToken,
    })

    if (error) return reply(false, 503)

    return data === true ? reply(true, 200) : reply(false, 403)
  } catch {
    return reply(false, 503)
  }
}
