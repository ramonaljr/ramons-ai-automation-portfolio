import { getIdeasOwner, privateJson } from '@/lib/ideas/owner'

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response
  const { id } = await context.params

  const url = new URL(request.url)
  const since = url.searchParams.get('since')

  let query = auth.db
    .from('idea_messages')
    .select('*')
    .eq('run_id', id)
    .order('at', { ascending: true })

  if (since) {
    query = query.gte('at', since)
  }

  const { data, error } = await query

  if (error) return privateJson({ error: 'Could not load messages.' }, 500)

  return privateJson({ messages: data ?? [] })
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response
  const { id } = await context.params

  let body: Record<string, unknown>

  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return privateJson({ error: 'Invalid JSON body.' }, 400)
  }

  const text = typeof body.body === 'string' ? body.body.trim() : ''

  if (!text) return privateJson({ error: 'Message cannot be empty.' }, 400)

  const kind = body.kind === 'note' ? 'note' : 'text'

  const { data, error } = await auth.db
    .from('idea_messages')
    .insert({
      run_id: id,
      owner: auth.owner,
      role: 'user',
      kind,
      body: text.slice(0, 4000)
    })
    .select('*')
    .single()

  if (error || !data) return privateJson({ error: 'Could not send message.' }, 500)

  return privateJson({ message: data }, 201)
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response
  const { id } = await context.params

  let body: Record<string, unknown>

  try {
    body = (await request.json()) as Record<string, unknown>
  } catch {
    return privateJson({ error: 'Invalid JSON body.' }, 400)
  }

  const messageId = typeof body.messageId === 'string' ? body.messageId : ''
  const answer = body.answer

  if (!messageId || answer === undefined || answer === null) {
    return privateJson({ error: 'Message ID and answer are required.' }, 400)
  }

  const normalizedAnswer =
    typeof answer === 'string' ? { text: answer.trim() } : (answer as Record<string, unknown>)

  const { data: msg, error: msgError } = await auth.db
    .from('idea_messages')
    .update({ answer: normalizedAnswer, answered_at: new Date().toISOString() })
    .eq('id', messageId)
    .eq('run_id', id)
    .select('*')
    .maybeSingle()

  if (msgError) return privateJson({ error: 'Could not save answer.' }, 500)
  if (!msg) return privateJson({ error: 'Question not found.' }, 404)

  await auth.db
    .from('idea_runs')
    .update({ status: 'answered' })
    .eq('id', id)
    .eq('owner', auth.owner)
    .eq('status', 'waiting_reply')

  return privateJson({ message: msg })
}
