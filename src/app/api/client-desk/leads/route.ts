import { createClient } from '@supabase/supabase-js'

import { leadIngestSchema } from '@/lib/client-desk/pipeline'
import { privateJson, tooMany } from '@/lib/mission-control/owner'
import { blockedFor, consumeRateLimit, requestClientKey } from '@/lib/rate-limit'

export const runtime = 'nodejs'

/**
 * Leads inbox intake for n8n and forms. The caller sends the Leads inbox key in the
 * X-Client-Desk-Key header; the database checks its hash. A repeated leadKey is accepted
 * and ignored, so a source can safely retry.
 */
export async function POST(request: Request) {
  const credential = /^[a-f0-9]{64}$/i.exec(request.headers.get('x-client-desk-key') ?? '')?.[0]
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const client = requestClientKey(request)
  const failureKey = `leads-fail:${client}`
  const wait = blockedFor(failureKey, 30)

  if (wait) return tooMany(wait)
  const used = consumeRateLimit(`leads:${client}`, 120, 60_000)

  if (!used.allowed) return tooMany(used.retryAfterSeconds)

  const refused = () => {
    consumeRateLimit(failureKey, 30, 10 * 60_000)

    return privateJson({ error: 'Invalid Leads inbox key.' }, 401)
  }

  if (!credential) return refused()
  if (!url || !key) return privateJson({ error: 'Leads inbox is unavailable.' }, 503)
  if (Number(request.headers.get('content-length')) > 8192) return privateJson({ error: 'Lead is too large.' }, 413)

  let payload: unknown

  try {
    const body = await request.text()

    if (Buffer.byteLength(body) > 8192) return privateJson({ error: 'Lead is too large.' }, 413)
    payload = JSON.parse(body)
  } catch {
    return privateJson({ error: 'A JSON lead is required.' }, 400)
  }

  const lead = leadIngestSchema.safeParse(payload)

  if (!lead.success) return privateJson({ error: 'Supply leadKey and name, plus any optional fields.' }, 400)

  try {
    const db = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })

    const { data, error } = await db.rpc('cd_lead_ingest', { p_key: credential.toLowerCase(), p_lead: lead.data })

    if (error?.code === '42501') return refused()
    if (error || !data) return privateJson({ error: 'Leads inbox is unavailable.' }, 503)

    return privateJson(data, data.duplicate === true ? 200 : 201)
  } catch {
    return privateJson({ error: 'Leads inbox is unavailable.' }, 503)
  }
}
