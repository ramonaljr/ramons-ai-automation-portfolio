import { getIdeasOwner, privateJson } from '@/lib/ideas/owner'
import { slugRunName, summarizeRun, validateRunJson } from '@/lib/ideas/pure'
import type { IdeaRunRow, IdeaWorkerStatus } from '@/lib/ideas/types'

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

  const [runsResult, workerResult] = await Promise.all([
    auth.db
      .from('idea_runs')
      .select('id, run, input, status, stage, gate, answer, log, error, retry_after, data, created_at, updated_at')
      .order('created_at', { ascending: false })
      .limit(100),
    auth.db
      .from('idea_worker')
      .select('owner, seen_at, version, paused')
      .eq('owner', auth.owner)
      .maybeSingle()
  ])

  if (runsResult.error) return privateJson({ error: 'Could not load runs.' }, 500)

  const runs = ((runsResult.data ?? []) as IdeaRunRow[]).map((row) => summarizeRun(row))

  return privateJson({
    runs,
    worker: mapWorker(workerResult.data)
  })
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

  if (body.action === 'import') {
    const validationErr = validateRunJson(body.run)

    if (validationErr) {
      return privateJson({ error: validationErr }, 400)
    }

    const runData = body.run as Record<string, unknown>

    const input =
      runData.input && typeof runData.input === 'object' ? (runData.input as Record<string, unknown>) : {}

    const customName = typeof body.title === 'string' ? body.title.trim() : ''
    const rawRun = typeof runData.run === 'string' ? runData.run : 'imported-run'
    const runName = (customName || slugRunName(rawRun)).slice(0, 120)

    const { data, error } = await auth.db
      .from('idea_runs')
      .insert({
        owner: auth.owner,
        run: runName,
        status: 'done',
        stage: 'done',
        input,
        data: runData
      })
      .select('*')
      .single()

    if (error || !data) return privateJson({ error: 'Could not import run.' }, 500)

    return privateJson({ run: data }, 201)
  }

  const kind = body.kind === 'auto@2' ? 'auto@2' : 'business'
  const topic = typeof body.topic === 'string' ? body.topic.trim() : ''
  const client = typeof body.client === 'string' ? body.client.trim() : ''
  const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
  const engagementId = typeof body.engagement_id === 'string' ? body.engagement_id.trim() : ''

  if (kind === 'business') {
    if (!topic) return privateJson({ error: 'Enter an industry or idea to test.' }, 400)
    const mode = body.mode === 'idea' ? 'idea' : 'industry'
    const runName = slugRunName(topic).slice(0, 120)

    const input: Record<string, unknown> = {
      pipeline: 'business',
      mode,
      text: topic
    }

    const { data, error } = await auth.db
      .from('idea_runs')
      .insert({
        owner: auth.owner,
        run: runName,
        status: 'queued',
        stage: 'check',
        input
      })
      .select('*')
      .single()

    if (error || !data) return privateJson({ error: 'Could not start business idea run.' }, 500)

    return privateJson({ run: data }, 201)
  }

  if (!topic) {
    return privateJson({ error: 'Enter a workflow problem or process to automate.' }, 400)
  }

  const runName = slugRunName(client ? `${client}-${topic}` : topic).slice(0, 120)

  const input: Record<string, unknown> = {
    pipeline: 'auto@2',
    text: notes ? `${topic}\n\nNotes: ${notes}` : topic
  }

  if (engagementId) input.engagement_id = engagementId
  if (client) input.engagement = { client }

  const { data, error } = await auth.db
    .from('idea_runs')
    .insert({
      owner: auth.owner,
      run: runName,
      status: 'queued',
      stage: 'intake',
      input
    })
    .select('*')
    .single()

  if (error || !data) return privateJson({ error: 'Could not start automation run.' }, 500)

  return privateJson({ run: data }, 201)
}
