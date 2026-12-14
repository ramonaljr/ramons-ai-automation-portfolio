import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { cleanMemoryText, isUuid, memoryKinds, parseMemories, type Memory } from '@/lib/mission-control/memories'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Agent memories, newest first. Owner only. Without a status this returns the proposed and active
// ones (archived memories stay out of the way); pass engagementId to limit to one engagement plus
// the general memories.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const params = new URL(request.url).searchParams
  const engagementId = params.get('engagementId')
  const status = params.get('status')

  if (engagementId !== null && !isUuid(engagementId)) return privateJson({ error: 'Choose an engagement.' }, 400)

  if (status !== null && !['proposed', 'active', 'archived'].includes(status)) {
    return privateJson({ error: 'Choose a valid status.' }, 400)
  }

  const memories: Memory[] = []

  for (const wanted of status ? [status] : ['proposed', 'active']) {
    const { data, error } = await access.db.rpc('mc_memories_list', { p_engagement: engagementId, p_status: wanted })

    // The migration may not be applied yet; show an empty list rather than an error.
    if (error) return privateJson({ memories: [], available: false })
    memories.push(...parseMemories(data))
  }

  memories.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  return privateJson({ memories, available: true })
}

// The owner adds, edits or archives a memory. Everything agents propose still waits for step acceptance.
export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  let input: unknown

  try {
    const text = await request.text()

    if (Buffer.byteLength(text) > 4096) return privateJson({ error: 'The request is too large.' }, 413)
    input = JSON.parse(text)
  } catch {
    return privateJson({ error: 'The request could not be read.' }, 400)
  }

  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : null
  const keys = body ? Object.keys(body).sort().join(',') : ''
  const invalid = privateJson({ error: 'Send a valid memory command.' }, 400)

  let result

  if (body?.action === 'add') {
    const content = cleanMemoryText(body.content)

    if (
      keys !== 'action,content,engagementId,kind' ||
      !content ||
      !memoryKinds.includes(body.kind as never) ||
      !(body.engagementId === null || isUuid(body.engagementId))
    ) {
      return invalid
    }

    result = await access.db.rpc('mc_memory_add', {
      p_engagement: body.engagementId,
      p_kind: body.kind,
      p_content: content
    })
  } else if (body?.action === 'update') {
    const content = cleanMemoryText(body.content)

    if (keys !== 'action,content,id' || !content || !isUuid(body.id)) return invalid
    result = await access.db.rpc('mc_memory_update', { p_id: body.id, p_content: content })
  } else if (body?.action === 'accept') {
    const hasContent = body.content !== undefined && body.content !== null
    const content = hasContent ? cleanMemoryText(body.content) : null

    if ((keys !== 'action,id' && keys !== 'action,content,id') || !isUuid(body.id) || (hasContent && !content)) {
      return invalid
    }

    result = await access.db.rpc('mc_memory_accept_proposal', { p_id: body.id, p_content: content })
  } else if (body?.action === 'archive') {
    if (keys !== 'action,id' || !isUuid(body.id)) return invalid
    result = await access.db.rpc('mc_memory_archive', { p_id: body.id })
  } else {
    return invalid
  }

  const { data, error } = result

  if (error?.code === 'P0002') return privateJson({ error: 'That memory or engagement was not found.' }, 404)
  if (error?.code === 'MC409') return privateJson({ error: 'That memory already exists or is archived.' }, 409)
  if (error?.code === '22023') return privateJson({ error: 'That memory is not valid.' }, 400)
  if (error) return privateJson({ error: 'The memory could not be saved.' }, 503)

  return privateJson(body.action === 'accept' ? { ok: true, memory: data ?? null } : { ok: true })
}
