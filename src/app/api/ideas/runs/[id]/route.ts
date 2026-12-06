import { getIdeasOwner, privateJson } from '@/lib/ideas/owner'
import type { IdeaRunRow, PilotCheckin } from '@/lib/ideas/types'

interface RouteContext {
  params: Promise<{ id: string }>
}

export async function GET(request: Request, context: RouteContext) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response
  const { id } = await context.params

  const [runResult, msgResult] = await Promise.all([
    auth.db.from('idea_runs').select('*').eq('id', id).maybeSingle(),
    auth.db.from('idea_messages').select('*').eq('run_id', id).order('at', { ascending: true })
  ])

  if (runResult.error) return privateJson({ error: 'Could not load run.' }, 500)
  if (!runResult.data) return privateJson({ error: 'Run not found.' }, 404)

  return privateJson({
    run: runResult.data as IdeaRunRow,
    messages: msgResult.data ?? []
  })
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

  const action = body.action

  if (action === 'cancel') {
    const { data, error } = await auth.db
      .from('idea_runs')
      .update({ status: 'cancelled' })
      .eq('id', id)
      .eq('owner', auth.owner)
      .select('*')
      .maybeSingle()

    if (error) return privateJson({ error: 'Could not cancel run.' }, 500)
    if (!data) return privateJson({ error: 'Run not found.' }, 404)

    return privateJson({ run: data })
  }

  if (action === 'retry') {
    const { data, error } = await auth.db
      .from('idea_runs')
      .update({ status: 'queued', error: null, retry_after: null })
      .eq('id', id)
      .eq('owner', auth.owner)
      .select('*')
      .maybeSingle()

    if (error) return privateJson({ error: 'Could not retry run.' }, 500)
    if (!data) return privateJson({ error: 'Run not found.' }, 404)

    return privateJson({ run: data })
  }

  if (action === 'answer_gate') {
    if (body.answer === undefined || body.answer === null) {
      return privateJson({ error: 'Select at least one option before continuing.' }, 400)
    }

    const { data, error } = await auth.db
      .from('idea_runs')
      .update({ status: 'answered', answer: body.answer })
      .eq('id', id)
      .eq('owner', auth.owner)
      .in('status', ['waiting_gate1', 'waiting_gate2'])
      .select('*')
      .maybeSingle()

    if (error) return privateJson({ error: 'Could not save gate answer.' }, 500)
    if (!data) return privateJson({ error: 'Run is not waiting on a gate.' }, 409)

    return privateJson({ run: data })
  }

  if (action === 'save_pilot') {
    const { data: existing, error: fetchError } = await auth.db
      .from('idea_runs')
      .select('id, input')
      .eq('id', id)
      .eq('owner', auth.owner)
      .maybeSingle()

    if (fetchError) return privateJson({ error: 'Could not load run.' }, 500)
    if (!existing) return privateJson({ error: 'Run not found.' }, 404)

    const currentInput = (existing.input ?? {}) as Record<string, unknown>

    const existingCheckins = Array.isArray(currentInput.pilot_checkins)
      ? (currentInput.pilot_checkins as PilotCheckin[])
      : []

    const checkin = body.checkin as PilotCheckin | undefined

    if (!checkin || ![1, 4, 12].includes(Number(checkin.week))) {
      return privateJson({ error: 'Invalid pilot check-in payload.' }, 400)
    }

    const nextCheckins = [
      ...existingCheckins.filter((c) => c.week !== checkin.week),
      {
        week: checkin.week,
        observed_at: checkin.observed_at || new Date().toISOString().slice(0, 10),
        measures: Array.isArray(checkin.measures) ? checkin.measures : []
      }
    ].sort((a, b) => a.week - b.week)

    const { data, error } = await auth.db
      .from('idea_runs')
      .update({
        input: {
          ...currentInput,
          pilot_checkins: nextCheckins
        }
      })
      .eq('id', id)
      .eq('owner', auth.owner)
      .select('*')
      .single()

    if (error || !data) return privateJson({ error: 'Could not save pilot check-in.' }, 500)

    return privateJson({ run: data })
  }

  return privateJson({ error: 'Unsupported action.' }, 400)
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = await getIdeasOwner(request)

  if ('response' in auth) return auth.response
  const { id } = await context.params

  const { error } = await auth.db.from('idea_runs').delete().eq('id', id).eq('owner', auth.owner)

  if (error) return privateJson({ error: 'Could not delete run.' }, 500)

  return privateJson({ ok: true })
}
