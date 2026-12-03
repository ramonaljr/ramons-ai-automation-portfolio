import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

import { readHermesOverview } from '@/lib/mission-control/hermes'
import { missionControlSample } from '@/lib/mission-control/sample'
import type { MissionControlOverview } from '@/lib/mission-control/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function json(data: MissionControlOverview, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

function sampleFallback(status: 'sample' | 'disconnected' | 'error', message: string): MissionControlOverview {
  return { ...missionControlSample, status, message }
}

async function isPrivateOwner(request: Request): Promise<boolean> {
  const authorization = request.headers.get('authorization') ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(authorization)
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const ownerId = process.env.IDEA_OWNER_ID

  if (!match || !url || !anonKey || !ownerId) return false

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  try {
    const { data, error } = await supabase.auth.getUser(match[1])

    return !error && data.user?.id === ownerId
  } catch {
    return false
  }
}

export async function GET(request: Request) {
  if (!(await isPrivateOwner(request))) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'private, no-store' } })
  }

  if (process.env.MISSION_CONTROL_MODE === 'sample') {
    return json(sampleFallback('sample', 'Sample replay. This is illustrative data, not a live Hermes board.'))
  }

  const baseUrl = process.env.HERMES_BASE_URL
  const token = process.env.HERMES_DASHBOARD_SESSION_TOKEN
  const boardSlug = process.env.HERMES_KANBAN_BOARD
  const boardName = process.env.HERMES_KANBAN_BOARD_NAME ?? 'Ramon AI Automation'

  if (!baseUrl || !token || !boardSlug) {
    return json(sampleFallback(
      'disconnected',
      'Hermes is not connected. Showing sample replay; no live board data is available.'
    ))
  }

  try {
    const overview = await readHermesOverview({ baseUrl, boardSlug, boardName, token })

    return json(overview)
  } catch {
    return json(sampleFallback(
      'error',
      'Hermes could not be reached or returned an invalid response. Showing sample replay; the live board is unavailable.'
    ), 200)
  }
}
