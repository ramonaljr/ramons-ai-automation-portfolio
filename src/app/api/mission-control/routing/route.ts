import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function readSetting(value: unknown): { autoAcceptRoutePlan: boolean } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const keys = Object.keys(value)
  const setting = (value as Record<string, unknown>).autoAcceptRoutePlan

  return keys.length === 1 && typeof setting === 'boolean' ? { autoAcceptRoutePlan: setting } : null
}

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const { data, error } = await access.db.rpc('mc_hermes_routing_settings')

  if (error) return privateJson({ error: 'Routing settings are unavailable.' }, 503)

  // No worker row means the Hermes worker has not been provisioned for this owner.
  if (data === null) return privateJson({ error: 'The Hermes worker has not been provisioned.' }, 404)

  const settings = readSetting(data)

  return settings ? privateJson({ settings }) : privateJson({ error: 'Routing settings are unavailable.' }, 503)
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  let input: unknown

  try {
    const text = await request.text()

    if (Buffer.byteLength(text) > 256) return privateJson({ error: 'Routing settings are too large.' }, 413)
    input = JSON.parse(text)
  } catch {
    return privateJson({ error: 'Routing settings could not be read.' }, 400)
  }

  const requested = readSetting(input)

  if (!requested) return privateJson({ error: 'Send autoAcceptRoutePlan as true or false.' }, 400)

  const { data, error } = await access.db.rpc('mc_hermes_routing_save', {
    p_auto_accept: requested.autoAcceptRoutePlan
  })

  if (error?.code === 'P0002') return privateJson({ error: 'The Hermes worker has not been provisioned.' }, 404)
  if (error) return privateJson({ error: 'Routing settings could not be saved.' }, error.code === '22023' ? 400 : 503)

  const saved = readSetting(data)

  return saved ? privateJson({ settings: saved }) : privateJson({ error: 'Routing settings are unavailable.' }, 503)
}
