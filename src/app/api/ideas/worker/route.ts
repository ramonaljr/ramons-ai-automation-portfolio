import { getIdeasOwner, privateJson } from '@/lib/ideas/owner'
import type { IdeaWorkerStatus } from '@/lib/ideas/types'

function mapWorker(row: { seen_at?: string; version?: string | null; paused?: boolean } | null): IdeaWorkerStatus {
  const seenAt = row?.seen_at ?? null
  const online = seenAt ? Date.now() - Date.parse(seenAt) < 90_000 : false

  return {
    online,
    seenAt,
    version: row?.version ?? null,
    paused: Boolean(row?.paused),
    canPause: Boolean(row)
  }
}

export async function GET(request: Request) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response

  const { data, error } = await auth.db
    .from('idea_worker')
    .select('owner, seen_at, version, paused')
    .eq('owner', auth.owner)
    .maybeSingle()

  if (error) return privateJson({ error: 'Could not read worker status.' }, 500)

  return privateJson({ worker: mapWorker(data) })
}

export async function PATCH(request: Request) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response

  let body: Record<string, unknown>

  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return privateJson({ error: 'Invalid JSON body.' }, 400)
  }

  const paused = Boolean(body.paused)
  const rpcResult = await auth.db.rpc('set_idea_worker_paused', { p_paused: paused })

  if (rpcResult.error) {
    return privateJson({ error: 'Could not update worker state.' }, 500)
  }

  const { data } = await auth.db
    .from('idea_worker')
    .select('owner, seen_at, version, paused')
    .eq('owner', auth.owner)
    .maybeSingle()

  return privateJson({ worker: mapWorker(data ?? { paused }) })
}
