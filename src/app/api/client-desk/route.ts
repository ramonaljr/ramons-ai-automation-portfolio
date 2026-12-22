import { clientDeskCommandSchema } from '@/lib/client-desk/pipeline'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const dynamic = 'force-dynamic'
const unavailable = () => privateJson({ error: 'Client Desk storage is unavailable.' }, 503)

export async function GET(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    const { data, error } = await context.db.rpc('cd_snapshot')

    return error || !data ? unavailable() : privateJson(data)
  } catch {
    return unavailable()
  }
}

export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response

    if (Number(request.headers.get('content-length') ?? 0) > 16384) {
      return privateJson({ error: 'Request too large.' }, 413)
    }

    const input = await request.text()

    if (Buffer.byteLength(input, 'utf8') > 16384) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(input)
    } catch {
      return privateJson({ error: 'A JSON command is required.' }, 400)
    }

    const command = clientDeskCommandSchema.safeParse(body)

    if (!command.success) return privateJson({ error: 'Check the fields and try again.' }, 400)
    const { data, error } = await context.db.rpc('cd_apply', { p_command: command.data })

    if (error?.code === 'P0002') return privateJson({ error: 'That row was not found. Refresh and try again.' }, 404)
    if (error?.code === '22023' || error?.code === '23514')
      return privateJson({ error: 'Check the fields and try again.' }, 400)

    return error || !data ? unavailable() : privateJson(data)
  } catch {
    return unavailable()
  }
}
