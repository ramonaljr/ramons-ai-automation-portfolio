import { hubCommandSchema } from '@/lib/mission-control/always-on'
import { HUB_PROMPT_MAX } from '@/lib/mission-control/engine'
import {
  EngineError,
  engineUsage,
  ensureHermesAskEnabled,
  hubSettings,
  readInboxRun,
  recentRuns,
  startRun,
  stopRun,
  submitHub
} from '@/lib/mission-control/hermes-engine'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = HUB_PROMPT_MAX * 4 + 512
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function failure(error: unknown) {
  if (error instanceof EngineError) return privateJson({ error: error.message }, error.status)

  return privateJson({ error: 'The Hub is unavailable.' }, 503)
}

// Without a query: engine state, today's usage and recent runs. With `?inbox=<id>`: a question that went
// through the always-on inbox, and its run once the worker has made the mission.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const inboxId = new URL(request.url).searchParams.get('inbox')

  try {
    if (inboxId !== null) {
      if (!uuid.test(inboxId)) return privateJson({ error: 'A queued question id is required.' }, 400)

      return privateJson(await readInboxRun(access.db, inboxId))
    }

    const [engine, runs] = await Promise.all([engineUsage(access.db), recentRuns(access.db)])

    return privateJson({ engine: engine.state, usage: engine.usage, runs })
  } catch (error) {
    return failure(error)
  }
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return privateJson({ error: 'That question is too long.' }, 413)
  }

  let body: unknown

  try {
    const text = await request.text()

    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES)
      return privateJson({ error: 'That question is too long.' }, 413)
    body = JSON.parse(text)
  } catch {
    return privateJson({ error: 'A JSON request is required.' }, 400)
  }

  const parsed = hubCommandSchema.safeParse(body)

  if (!parsed.success) return privateJson({ error: 'Ask a question of up to 3,000 characters.' }, 400)

  try {
    if (parsed.data.action === 'ask') {
      await ensureHermesAskEnabled(access.db)

      const { prompt } = parsed.data
      const settings = await hubSettings(access.db)

      // Before the always-on update is applied there is no direct_answer template, so every question
      // keeps today's custom mission.
      const mode = settings.available ? (parsed.data.mode ?? 'answer') : 'plan'

      // Inbox on: the worker picks the question up (batched with any sent just before it). If the
      // database turns it away because the switch went off meanwhile, the run starts directly.
      if (settings.inboxEnabled) {
        const queued = await submitHub(access.db, prompt, mode)

        if (queued) return privateJson({ queued }, 202)
      }

      return privateJson({ run: await startRun(access.db, prompt, mode) }, 201)
    }

    return privateJson({ run: await stopRun(access.db, parsed.data.runId) })
  } catch (error) {
    return failure(error)
  }
}
