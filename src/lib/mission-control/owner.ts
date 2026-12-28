import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

import { blockedFor, consumeRateLimit, requestClientKey } from '@/lib/rate-limit'
import { scrubText } from '@/lib/security'

// An error message never carries a token, key or email address out of the server.
export function privateJson(data: unknown, status = 200, headers: Record<string, string> = {}) {
  const body =
    status >= 400 && data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
      ? { ...data, error: scrubText((data as { error: string }).error) }
      : data

  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } })
}

export function tooMany(retryAfterSeconds: number) {
  return privateJson({ error: 'Too many requests. Try again shortly.' }, 429, {
    'Retry-After': String(retryAfterSeconds)
  })
}

// Limits per server instance. Sign-in failures are counted per address; signed-in use is counted per
// owner, with a lower limit for changes than for reads.
export const OWNER_LIMITS = { failures: 20, reads: 600, writes: 120, windowMs: 60_000, failureWindowMs: 10 * 60_000 }

export type MissionOwnerAccess =
  | { response: NextResponse; db?: undefined; owner?: undefined }
  | { response?: undefined; db: SupabaseClient; owner: string }

const jwtShapePattern = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

export async function getMissionOwner(request: Request): Promise<MissionOwnerAccess> {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const owner = process.env.IDEA_OWNER_ID

  // A blocked address only stops callers who fail to sign in. The owner's own valid token still gets
  // through, so someone sharing or spoofing that address can't lock the owner out.
  const failureKey = `owner-fail:${requestClientKey(request)}`
  const wait = blockedFor(failureKey, OWNER_LIMITS.failures)

  const fail = (response: NextResponse) => {
    if (!wait) consumeRateLimit(failureKey, OWNER_LIMITS.failures, OWNER_LIMITS.failureWindowMs)

    return { response: wait ? tooMany(wait) : response }
  }

  if (!token) return fail(privateJson({ error: 'Sign in to Mission Control.' }, 401))
  if (!jwtShapePattern.test(token)) return fail(privateJson({ error: 'Your session could not be verified.' }, 401))
  if (!url || !key || !owner) return { response: privateJson({ error: 'Owner access is unavailable.' }, 503) }

  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } }
  })

  try {
    const { data, error } = await db.auth.getUser(token)

    if (error || !data.user) return fail(privateJson({ error: 'Your session could not be verified.' }, 401))
    if (data.user.id !== owner) return fail(privateJson({ error: 'This workspace is available to its owner.' }, 403))

    const write = !['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())
    const limit = write ? OWNER_LIMITS.writes : OWNER_LIMITS.reads
    const used = consumeRateLimit(`owner:${owner}:${write ? 'w' : 'r'}`, limit, OWNER_LIMITS.windowMs)

    if (!used.allowed) return { response: tooMany(used.retryAfterSeconds) }

    return { db, owner }
  } catch {
    return { response: privateJson({ error: 'Owner access is unavailable.' }, 503) }
  }
}
