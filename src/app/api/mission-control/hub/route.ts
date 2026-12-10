import { z } from 'zod'

import { HUB_PROMPT_MAX } from '@/lib/mission-control/engine'
import { EngineError, engineUsage, recentRuns, startRun, stopRun } from '@/lib/mission-control/hermes-engine'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = HUB_PROMPT_MAX * 4 + 512

const hubCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ask'), prompt: z.string().trim().min(1).max(HUB_PROMPT_MAX) }).strict(),
  z.object({ action: z.literal('stop'), runId: z.uuid() }).strict()
])

function failure(error: unknown) {
  if (error instanceof EngineError) return privateJson({ error: error.message }, error.status)

  return privateJson({ error: 'The Hub is unavailable.' }, 503)
}

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  try {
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
      return privateJson({ run: await startRun(access.db, parsed.data.prompt) }, 201)
    }

    return privateJson({ run: await stopRun(access.db, parsed.data.runId) })
  } catch (error) {
    return failure(error)
  }
}
