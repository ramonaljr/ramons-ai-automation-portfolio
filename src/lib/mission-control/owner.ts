import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

export function privateJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

export async function getMissionOwner(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const owner = process.env.IDEA_OWNER_ID

  if (!token) return { response: privateJson({ error: 'Sign in to Mission Control.' }, 401) }
  if (!url || !key || !owner) return { response: privateJson({ error: 'Owner access is unavailable.' }, 503) }

  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  })

  try {
    const { data, error } = await db.auth.getUser(token)

    if (error || !data.user) return { response: privateJson({ error: 'Your session could not be verified.' }, 401) }
    if (data.user.id !== owner)
      return { response: privateJson({ error: 'This workspace is available to its owner.' }, 403) }

    return { db, owner }
  } catch {
    return { response: privateJson({ error: 'Owner access is unavailable.' }, 503) }
  }
}
