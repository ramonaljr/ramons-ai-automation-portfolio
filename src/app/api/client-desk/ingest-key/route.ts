import { randomBytes } from 'node:crypto'

import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { consumeRateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 256

/** Makes a new Leads inbox key, keeps only its hash, and shows the key to the owner once. */
export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response

    const allowed = consumeRateLimit(`client-desk-ingest-key-rotate:${context.owner}`, 10, 60_000)

    if (!allowed.allowed) {
      return privateJson({ error: 'Too many key rotations. Try again shortly.' }, 429)
    }

    if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
      return privateJson({ error: 'Request too large.' }, 413)
    }

    const raw = await request.text()

    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
      return privateJson({ error: 'Request too large.' }, 413)
    }

    if (raw.trim()) {
      try {
        const parsed = JSON.parse(raw)

        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.keys(parsed).length > 0) {
          return privateJson({ error: 'No request body fields are expected.' }, 400)
        }
      } catch {
        return privateJson({ error: 'Invalid request body.' }, 400)
      }
    }

    const key = randomBytes(32).toString('hex')
    const { error } = await context.db.rpc('cd_apply', { p_command: { action: 'set_ingest_key', key } })

    if (error) return privateJson({ error: 'Could not make a new key.' }, 503)

    return privateJson({ key })
  } catch {
    return privateJson({ error: 'Could not make a new key.' }, 503)
  }
}
