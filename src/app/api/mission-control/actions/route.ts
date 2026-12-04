import {
  actionConfiguration,
  actionFields,
  actionWebhook,
  uuid,
  verifiedTask,
  type MissionAction
} from '@/lib/mission-control/actions'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { callN8n } from '@/lib/n8n'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response
  const missionId = new URL(request.url).searchParams.get('missionId')

  if (missionId && !uuid.test(missionId)) return privateJson({ error: 'Invalid mission ID.' }, 400)
  let query = ctx.db
    .from('mc_actions')
    .select(actionFields)
    .eq('owner', ctx.owner)
    .order('updated_at', { ascending: false })

  if (missionId) query = query.eq('mission_id', missionId)
  const { data, error } = await query
  const config = actionConfiguration()

  if (error) return privateJson({ error: 'The mission action store is unavailable.' }, 503)

  return privateJson({ actions: data, enabled: Boolean(config?.enabled), destination: config?.list ?? null })
}

export async function POST(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response
  const config = actionConfiguration()

  if (!config) return privateJson({ error: 'Configure the control key and ClickUp destination first.' }, 503)
  const input = await request.json().catch(() => null)
  const { command, missionId, actionId, reason } = input ?? {}

  if (
    typeof missionId !== 'string' ||
    !uuid.test(missionId) ||
    !['propose', 'approve', 'reject', 'revise', 'expire', 'reconcile'].includes(command) ||
    (command !== 'propose' && (typeof actionId !== 'string' || !uuid.test(actionId)))
  )
    return privateJson({ error: 'Invalid action request.' }, 400)
  if (['reject', 'revise'].includes(command) && (typeof reason !== 'string' || !reason.trim() || reason.length > 1000))
    return privateJson({ error: 'Give a short reason for this decision.' }, 400)

  const decide = (operation: string, extra: Record<string, unknown> = {}) =>
    ctx.db.rpc('mc_action_decide', {
      p_key: config.key,
      p_mission: missionId,
      p_action: actionId ?? null,
      p_command: operation,
      ...extra
    })

  const dbError = (code: string, message: string) => {
    if (code === '23505') return privateJson({ error: 'This mission already has an active or verified proposal.' }, 409)
    if (code === 'P0002') return privateJson({ error: 'The requested record is unavailable.' }, 404)
    if (code === 'P0001' || code === '22023') return privateJson({ error: message }, 409)

    return privateJson({ error: 'The action store could not record this decision.' }, 503)
  }

  if (command === 'propose') {
    const { title, checklist } = input

    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 180 ||
      !Array.isArray(checklist) ||
      !checklist.length ||
      checklist.length > 40 ||
      checklist.some(x => typeof x !== 'string' || !x.trim() || x.length > 300)
    )
      return privateJson({ error: 'Supply a task title and 1–40 checklist items.' }, 400)

    const { data, error } = await decide('propose', {
      p_title: title.trim(),
      p_items: checklist.map(x => x.trim()),
      p_list: config.list
    })

    return error ? dbError(error.code, error.message) : privateJson({ actionId: data.id }, 201)
  }

  if (['reject', 'revise', 'expire'].includes(command)) {
    const { error } = await decide(command, { p_note: reason ?? null })

    return error ? dbError(error.code, error.message) : privateJson({ saved: true })
  }

  if ((command === 'approve' && !config.enabled) || !process.env.N8N_WEBHOOK_KEY)
    return privateJson({ error: 'Mission ClickUp dispatch is disabled.' }, 503)

  const { data, error } = await ctx.db
    .from('mc_actions')
    .select(actionFields)
    .eq('id', actionId)
    .eq('mission_id', missionId)
    .eq('owner', ctx.owner)
    .maybeSingle()

  if (error) return dbError(error.code, error.message)
  if (!data) return privateJson({ error: 'Action unavailable.' }, 404)
  const action: MissionAction = data
  const write = command === 'approve'
  let claimToken: string | undefined

  if (write) {
    if (action.list_id !== config.list)
      return privateJson({ error: 'The configured destination changed. Request a revised proposal.' }, 409)
    const claim = await decide('approve')

    if (claim.error) return dbError(claim.error.code, claim.error.message)
    claimToken = claim.data.claimToken
  } else if (!['dispatching', 'needs_review'].includes(action.status)) {
    return privateJson({ error: 'Only uncertain actions can be reconciled.' }, 409)
  }

  let receipt: string | null = null
  let partial: string | null = null
  let absent = false
  let refusal: number | undefined

  try {
    const reply = await callN8n(actionWebhook, {
      method: 'POST',
      redirect: 'error',
      timeoutMs: 30_000,
      body: {
        mode: write ? 'dispatch' : 'reconcile',
        operationId: action.id,
        listId: action.list_id,
        title: action.title,
        checklist: action.checklist,
        ...(claimToken ? { claimToken } : {})
      }
    })

    if (reply.status >= 200 && reply.status < 300) {
      receipt = verifiedTask(reply.body, action)
      partial = verifiedTask(reply.body, action, 'partial')
      const body = reply.body as Record<string, unknown> | null

      if (
        write &&
        body?.status === 'refused' &&
        body.operationId === action.id &&
        body.listId === action.list_id &&
        typeof body.httpStatus === 'number' &&
        [400, 401, 403, 404, 422].includes(body.httpStatus)
      )
        refusal = body.httpStatus

      absent = body?.status === 'absent' && body.operationId === action.id && body.listId === action.list_id
    }
  } catch {
    /* A timed-out write might have succeeded. Reconciliation is read-only. */
  }

  if (refusal) {
    const result = await decide('refused', {
      p_note: 'ClickUp declined the task with HTTP ' + refusal + '. A revised proposal can now be submitted.'
    })

    return result.error ? dbError(result.error.code, result.error.message) : privateJson({ status: 'failed' })
  }

  if (partial) {
    const result = await decide('partial', {
      p_task: partial,
      p_note:
        'ClickUp task found. Complete or correct the native Kickoff checklist on the original task, then verify again.'
    })

    return result.error
      ? dbError(result.error.code, result.error.message)
      : privateJson({ status: 'needs_review' }, 202)
  }

  if (receipt) {
    const result = await decide('verify', { p_task: receipt })

    return result.error ? dbError(result.error.code, result.error.message) : privateJson({ status: 'verified' })
  }

  if (write) {
    const result = await decide('uncertain', { p_note: 'Awaiting a verified external receipt.' })

    return result.error
      ? dbError(result.error.code, result.error.message)
      : privateJson({ status: 'needs_review' }, 202)
  }

  if (absent) {
    const result = await decide('absent', {
      p_note: 'ClickUp search found no task and the unused dispatch authorization expired.'
    })

    if (!result.error) return privateJson({ status: 'failed' })
    if (result.error.code !== 'P0001') return dbError(result.error.code, result.error.message)
  }

  return privateJson(
    {
      error: absent
        ? 'No task was found. The write may still be in flight. The original action is held for verification.'
        : 'ClickUp inspection was inconclusive. The saved action is still under review.'
    },
    409
  )
}
