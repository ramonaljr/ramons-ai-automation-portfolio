import { randomBytes } from 'node:crypto'

import { intakeKeyCommandSchema } from '@/lib/mission-control/events'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Event intake keys for n8n and other apps. A new key is made here, only its hash is stored, and the
// key itself is returned once. When the key table isn't set up yet, `available` is false.

export async function GET(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const { data, error } = await ctx.db.rpc('mc_intake_keys_list')

    return privateJson({ keys: error || !Array.isArray(data) ? [] : data, available: !error })
  } catch {
    return privateJson({ error: 'Intake keys are unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const raw = await request.text()

    if (raw.length > 1024) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(raw)
    } catch {
      return privateJson({ error: 'Invalid request.' }, 400)
    }

    const parsed = intakeKeyCommandSchema.safeParse(body)

    if (!parsed.success) return privateJson({ error: 'Choose a source, and keep the label under 80 characters.' }, 400)

    if (parsed.data.action === 'revoke') {
      const { error } = await ctx.db.rpc('mc_intake_key_revoke', { p_id: parsed.data.id })

      if (error?.code === 'P0002') return privateJson({ error: 'That key was not found.' }, 404)
      if (error) return privateJson({ error: 'Could not revoke the key.' }, 503)

      return privateJson({ revoked: true })
    }

    const key = randomBytes(32).toString('hex')

    const { data, error } = await ctx.db.rpc('mc_intake_key_create', {
      p_source: parsed.data.source,
      p_label: parsed.data.label || null,
      p_key: key
    })

    if (error?.code === 'P0001') return privateJson({ error: 'Revoke an old key before making another.' }, 409)
    if (error) return privateJson({ error: 'Intake keys are not set up yet, or the key could not be made.' }, 503)

    return privateJson({ key, created: data }, 201)
  } catch {
    return privateJson({ error: 'Intake keys are unavailable.' }, 503)
  }
}
