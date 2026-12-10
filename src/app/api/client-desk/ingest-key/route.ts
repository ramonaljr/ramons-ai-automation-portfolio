import { randomBytes } from 'node:crypto'

import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Makes a new Leads inbox key, keeps only its hash, and shows the key to the owner once. */
export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    const key = randomBytes(32).toString('hex')
    const { error } = await context.db.rpc('cd_apply', { p_command: { action: 'set_ingest_key', key } })

    if (error) return privateJson({ error: 'Could not make a new key.' }, 503)

    return privateJson({ key })
  } catch {
    return privateJson({ error: 'Could not make a new key.' }, 503)
  }
}
