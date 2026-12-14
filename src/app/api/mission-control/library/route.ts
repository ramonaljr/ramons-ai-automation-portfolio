import { libraryCommandSchema } from '@/lib/mission-control/library'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const dynamic = 'force-dynamic'
const unavailable = () => privateJson({ error: 'Library storage is unavailable.' }, 503)

function normalizeSnapshot(data: unknown) {
  if (!data || typeof data !== 'object' || !('items' in data) || !Array.isArray(data.items)) return data

  return {
    ...data,
    items: data.items.map(item =>
      item && typeof item === 'object'
        ? {
            ...item,
            departments: Array.isArray((item as { departments?: unknown }).departments)
              ? (item as { departments: string[] }).departments
              : []
          }
        : item
    )
  }
}

export async function GET(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    const { data, error } = await context.db.rpc('mc_library_snapshot')

    return error || !data ? unavailable() : privateJson(normalizeSnapshot(data))
  } catch {
    return unavailable()
  }
}

export async function POST(request: Request) {
  try {
    const context = await getMissionOwner(request)

    if (context.response) return context.response
    if (Number(request.headers.get('content-length')) > 32768) return privateJson({ error: 'Request too large.' }, 413)
    const input = await request.text()

    if (input.length > 32768) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(input)
    } catch {
      return privateJson({ error: 'A JSON command is required.' }, 400)
    }

    const command = libraryCommandSchema.safeParse(body)

    if (!command.success) return privateJson({ error: 'Supply a valid library command.' }, 400)

    if (command.data.action === 'archive') {
      const { data, error } = await context.db.rpc('mc_library_archive', { p_id: command.data.id })

      if (error?.code === 'P0002') return privateJson({ error: 'Item, version, or engagement was not found.' }, 404)
      if (error?.code === 'MC409') return privateJson({ error: 'This item changed. Refresh before saving.' }, 409)
      if (error) return unavailable()

      return privateJson(data ? normalizeSnapshot(data) : { ok: true })
    }

    const { data, error } = await context.db.rpc('mc_library_apply', { p_command: command.data })

    if (error?.code === 'P0002') return privateJson({ error: 'Item, version, or engagement was not found.' }, 404)
    if (error?.code === 'MC409') return privateJson({ error: 'This item changed. Refresh before saving.' }, 409)

    return error || !data ? unavailable() : privateJson(normalizeSnapshot(data))
  } catch {
    return unavailable()
  }
}
