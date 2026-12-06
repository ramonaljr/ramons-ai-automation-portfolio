import { getIdeasOwner, privateJson } from '@/lib/ideas/owner'

export async function GET(request: Request) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response

  const { data, error } = await auth.db
    .from('engagements')
    .select('id, client, project, opps, updated_at')
    .order('updated_at', { ascending: false })
    .limit(50)

  if (error) return privateJson({ error: 'Could not load client engagements.' }, 500)

  return privateJson({ engagements: data ?? [] })
}

export async function POST(request: Request) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response

  let body: Record<string, unknown>

  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return privateJson({ error: 'Invalid JSON body.' }, 400)
  }

  const engagementId = typeof body.engagementId === 'string' ? body.engagementId.trim() : ''
  const opportunity = body.opportunity

  if (!engagementId || !opportunity || typeof opportunity !== 'object') {
    return privateJson({ error: 'Engagement ID and opportunity payload are required.' }, 400)
  }

  const { data: engagement, error: fetchError } = await auth.db
    .from('engagements')
    .select('id, client, project, opps')
    .eq('id', engagementId)
    .eq('owner', auth.owner)
    .maybeSingle()

  if (fetchError) return privateJson({ error: 'Could not load engagement.' }, 500)
  if (!engagement) return privateJson({ error: 'Engagement not found.' }, 404)

  const currentOpps = Array.isArray(engagement.opps) ? engagement.opps : []
  const nextOpps = [...currentOpps, opportunity]

  const { data, error } = await auth.db
    .from('engagements')
    .update({
      opps: nextOpps,
      updated_at: new Date().toISOString()
    })
    .eq('id', engagementId)
    .eq('owner', auth.owner)
    .select('id, client, project, opps, updated_at')
    .single()

  if (error || !data) return privateJson({ error: 'Could not add opportunity to engagement.' }, 500)

  return privateJson({ engagement: data }, 201)
}
