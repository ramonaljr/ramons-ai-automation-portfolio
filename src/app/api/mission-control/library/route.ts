import { libraryCommandSchema } from '@/lib/mission-control/library'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const dynamic = 'force-dynamic'
const unavailable = () => privateJson({ error: 'Library storage is unavailable.' }, 503)

export async function GET(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    const { data, error } = await context.db.rpc('mc_library_snapshot')

    return error || !data ? unavailable() : privateJson(data)
  } catch {
    return unavailable()
  }
}

export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    if (Number(request.headers.get('content-length')) > 20000) return privateJson({ error: 'Request too large.' }, 413)
    const input = await request.text()

    if (input.length > 20000) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(input)
    } catch {
      return privateJson({ error: 'A JSON command is required.' }, 400)
    }

    const command = libraryCommandSchema.safeParse(body)

    if (!command.success) return privateJson({ error: 'Supply a valid library command.' }, 400)
    const { data, error } = await context.db.rpc('mc_library_apply', { p_command: command.data })

    if (error?.code === 'P0002') return privateJson({ error: 'Item, version, or engagement was not found.' }, 404)
    if (error?.code === 'MC409') return privateJson({ error: 'This item changed. Refresh before saving.' }, 409)

    return error || !data ? unavailable() : privateJson(data)
  } catch {
    return unavailable()
  }
}
