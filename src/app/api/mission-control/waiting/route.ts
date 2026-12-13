import { waitingCommandSchema } from '@/lib/mission-control/always-on'
import { ownerFailure, readOwnerBody } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Waiting on you: open questions from agents, pending actions and steps waiting for review, oldest
// first. Answering a question writes it to the inbox; the worker then resumes the paused step with it.

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  try {
    const { data, error } = await access.db.rpc('mc_waiting_on_you')

    if (error || !data) return ownerFailure(error, { unavailable: 'Waiting on you is unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'Waiting on you is unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const body = await readOwnerBody(request, 8192)

  if (body.response) return body.response

  const parsed = waitingCommandSchema.safeParse(body.value)

  if (!parsed.success) return privateJson({ error: 'Write an answer of up to 1,000 characters.' }, 400)

  try {
    const { data, error } = await access.db.rpc('mc_owner_answer', {
      p_request: parsed.data.requestId,
      p_answer: parsed.data.answer
    })

    if (error) {
      return ownerFailure(error, {
        unavailable: 'The answer could not be saved.',
        invalid: 'That answer is not valid.',
        notFound: 'That question was not found. Refresh and try again.',
        conflict: 'That question was already answered or has closed.'
      })
    }

    return privateJson(data ?? { ok: true })
  } catch {
    return privateJson({ error: 'The answer could not be saved.' }, 503)
  }
}
