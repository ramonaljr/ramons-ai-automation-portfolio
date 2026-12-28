import type { SupabaseClient } from '@supabase/supabase-js'

import {
  ACTION_REGISTRY,
  actionConfiguration,
  actionFields,
  applyN8nActivity,
  buildOutboundActionBody,
  getConnectorStatuses,
  isActionType,
  isPlainRecord,
  legacyActionFields,
  parseExecutionId,
  uuid,
  verifiedConnectorReceipt,
  verifiedTask,
  type MissionAction
} from '@/lib/mission-control/actions'
import { checkConfirmCode, issueConfirmCode } from '@/lib/mission-control/confirm-code'
import { activeN8nWebhookPaths } from '@/lib/mission-control/n8n-activity'
import {
  checkEmailDraft,
  emailDraftPayload,
  emailDraftProblemText,
  parseEmailDraftEdit
} from '@/lib/mission-control/email-draft'
import type { MissionsResponse } from '@/lib/mission-control/missions'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { findTool, isToolEnabled, needsConfirmCode, parseSwitches } from '@/lib/mission-control/tool-registry'
import { callN8n } from '@/lib/n8n'

export const dynamic = 'force-dynamic'

/** What each mission was opened with. Signed-in reads of missions only go through this function. */
async function missionSources(db: SupabaseClient): Promise<Map<string, string | null> | null> {
  const { data, error } = await db.rpc('mc_missions_snapshot')

  if (error || !Array.isArray(data?.missions)) return null

  return new Map((data as MissionsResponse).missions.map(mission => [mission.id, mission.sourceContext]))
}

export async function GET(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response
  const missionId = new URL(request.url).searchParams.get('missionId')

  if (missionId && !uuid.test(missionId)) return privateJson({ error: 'Invalid mission ID.' }, 400)

  const runSelect = (fields: string) => {
    let query = ctx.db
      .from('mc_actions')
      .select(fields)
      .eq('owner', ctx.owner)
      .order('updated_at', { ascending: false })

    if (missionId) query = query.eq('mission_id', missionId)

    return query
  }

  let { data, error } = await runSelect(actionFields)

  if (error?.code === '42703') {
    const fallback = await runSelect(legacyActionFields)

    data = fallback.data
    error = fallback.error
  }

  const config = actionConfiguration()

  if (error) return privateJson({ error: 'The mission action store is unavailable.' }, 503)

  const actions = (data ?? []) as unknown as MissionAction[]
  const drafts = actions.filter(action => action.action_type === 'email_draft' && action.status === 'pending')

  // Without the lead records the check would be wrong, so it is left out. Approving still runs its own check.
  const sources = drafts.length ? await missionSources(ctx.db) : null

  return privateJson({
    actions: actions.map(action =>
      sources && drafts.includes(action)
        ? { ...action, emailCheck: checkEmailDraft(action, sources.get(action.mission_id)) }
        : action
    ),
    enabled: Boolean(config?.enabled),
    destination: config?.list ?? null,
    connectors: applyN8nActivity(getConnectorStatuses(), await activeN8nWebhookPaths())
  })
}

const validCommands = ['propose', 'approve', 'edit', 'reject', 'revise', 'expire', 'reconcile'] as const

type ActionCommand = (typeof validCommands)[number]

const isActionCommand = (value: unknown): value is ActionCommand =>
  typeof value === 'string' && (validCommands as readonly string[]).includes(value)

const isAllowedOwnerHost = (hostname: string) => {
  const host = hostname.toLowerCase()

  return (
    host === 'ramonvallejera.com' ||
    host.endsWith('.ramonvallejera.com') ||
    host === 'localhost' ||
    host === '127.0.0.1'
  )
}

function resolveOwnerBaseUrl(request: Request): string | null {
  const isProd = process.env.NODE_ENV === 'production'
  const configured = process.env.MISSION_CONTROL_BASE_URL?.trim()
  const candidate = configured || new URL(request.url).origin

  try {
    const parsed = new URL(candidate)
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'

    if (parsed.username || parsed.password) return null
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) return null
    if (isProd && !isAllowedOwnerHost(parsed.hostname)) return null

    return parsed.origin.replace(/\/+$/, '')
  } catch {
    return null
  }
}

export async function POST(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response
  const config = actionConfiguration()

  if (!config) return privateJson({ error: 'Configure the control key first.' }, 503)

  if (Number(request.headers.get('content-length') ?? 0) > 16384) {
    return privateJson({ error: 'Request too large.' }, 413)
  }

  let input: Record<string, unknown>

  try {
    const raw = await request.text()

    if (Buffer.byteLength(raw, 'utf8') > 16384) return privateJson({ error: 'Request too large.' }, 413)
    const parsed = JSON.parse(raw)

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return privateJson({ error: 'Invalid action request.' }, 400)
    }

    input = parsed as Record<string, unknown>
  } catch {
    return privateJson({ error: 'Invalid action request.' }, 400)
  }

  const { command, missionId, actionId, reason } = input

  if (
    typeof missionId !== 'string' ||
    !uuid.test(missionId) ||
    !isActionCommand(command) ||
    (command !== 'propose' && (typeof actionId !== 'string' || !uuid.test(actionId)))
  )
    return privateJson({ error: 'Invalid action request.' }, 400)
  if (
    (command === 'reject' || command === 'revise') &&
    (typeof reason !== 'string' || !reason.trim() || reason.length > 1000)
  )
    return privateJson({ error: 'Give a short reason for this decision.' }, 400)

  // A tool switched off in the Tools registry can't be proposed or approved. Without the switch table every tool is on.
  // Tools are on when the switch table hasn't been added yet. Any other read error refuses the step,
  // so a tool switched off can't slip through on a timeout.
  const toolState = async (actionType: string): Promise<'on' | 'off' | 'unknown'> => {
    const { data, error } = await ctx.db.rpc('mc_tool_switches_get')

    if (error) return ['42883', '42P01', 'PGRST202'].includes(error.code ?? '') ? 'on' : 'unknown'

    return isToolEnabled(actionType, parseSwitches(data)) ? 'on' : 'off'
  }

  const blockedTool = async (actionType: string) => {
    const state = await toolState(actionType)

    if (state === 'off') return offMessage(actionType)
    if (state === 'unknown') return privateJson({ error: 'Tool switches could not be read. Try again.' }, 503)

    return null
  }

  const offMessage = (actionType: string) =>
    privateJson({ error: `${findTool(actionType)?.label ?? actionType} is switched off in Tools.` }, 409)

  const decide = (operation: string, extra: Record<string, unknown> = {}) =>
    ctx.db.rpc('mc_action_decide', {
      p_key: config.key,
      p_mission: missionId,
      p_action: actionId ?? null,
      p_command: operation,
      ...extra
    })

  const dbError = (code: string, message: string) => {
    if (code === '23505') {
      return privateJson(
        { error: 'This mission already has an active or verified proposal for this action type and destination.' },
        409
      )
    }

    if (code === 'P0002') return privateJson({ error: 'The requested record is unavailable.' }, 404)
    if (code === '22023') return privateJson({ error: 'Invalid action parameters.' }, 400)
    if (code === 'P0001') return privateJson({ error: message }, 409)

    return privateJson({ error: 'The action store could not record this decision.' }, 503)
  }

  if (command === 'propose') {
    const { title, checklist, actionType, payload, destination, executionId } = input
    const resolvedActionType = actionType ?? 'clickup_kickoff'

    if (!isActionType(resolvedActionType)) {
      return privateJson({ error: 'Invalid action type.' }, 400)
    }

    const toolBlock = await blockedTool(resolvedActionType)

    if (toolBlock) return toolBlock

    if (resolvedActionType === 'clickup_kickoff' && !config.list) {
      return privateJson({ error: 'Configure the ClickUp destination first.' }, 503)
    }

    const checklistItems =
      resolvedActionType !== 'clickup_kickoff' && (checklist === undefined || checklist === null) ? [] : checklist

    if (
      typeof title !== 'string' ||
      !title.trim() ||
      title.length > 180 ||
      !Array.isArray(checklistItems) ||
      (resolvedActionType === 'clickup_kickoff' && !checklistItems.length) ||
      checklistItems.length > 40 ||
      checklistItems.some(x => typeof x !== 'string' || !x.trim() || x.length > 300)
    )
      return privateJson({ error: 'Supply a task title and 1–40 checklist items.' }, 400)

    if (payload !== undefined && payload !== null && !isPlainRecord(payload)) {
      return privateJson({ error: 'Action payload must be a JSON object.' }, 400)
    }

    if (
      destination !== undefined &&
      destination !== null &&
      (typeof destination !== 'string' || !destination.trim() || destination.trim().length > 300)
    ) {
      return privateJson({ error: 'Action destination must be a non-empty string up to 300 characters.' }, 400)
    }

    const parsedExecutionId = executionId === undefined || executionId === null ? null : parseExecutionId(executionId)

    if (executionId !== undefined && executionId !== null && !parsedExecutionId) {
      return privateJson({ error: 'Action executionId must be a non-empty string up to 128 characters.' }, 400)
    }

    const { data, error } = await decide('propose', {
      p_title: title.trim(),
      p_items: checklistItems.length ? checklistItems.map(x => x.trim()) : null,
      p_list: resolvedActionType === 'clickup_kickoff' ? config.list : config.list || 'external',
      ...(actionType !== undefined ? { p_action_type: resolvedActionType } : {}),
      ...(payload !== undefined ? { p_payload: payload } : {}),
      ...(destination !== undefined
        ? { p_destination: typeof destination === 'string' ? destination.trim() : null }
        : {}),
      ...(executionId !== undefined ? { p_execution_id: parsedExecutionId } : {})
    })

    return error ? dbError(error.code, error.message) : privateJson({ actionId: data.id }, 201)
  }

  if (command === 'reject' || command === 'revise' || command === 'expire') {
    const { error } = await decide(command, { p_note: reason ?? null })

    return error ? dbError(error.code, error.message) : privateJson({ saved: true })
  }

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
  const actionType = action.action_type ?? 'clickup_kickoff'

  // Ramon's own changes to a draft. The old version closes and a new one opens in its place, so the
  // mission history keeps both. A draft he saved himself may go to an address that isn't in the lead record.
  if (command === 'edit') {
    if (actionType !== 'email_draft' || action.status !== 'pending') {
      return privateJson({ error: 'Only an email draft that is waiting for approval can be edited.' }, 409)
    }

    const parsed = parseEmailDraftEdit(input.draft)

    if ('error' in parsed) return privateJson({ error: parsed.error }, 400)
    const edited = checkEmailDraft({ payload: { ...parsed.edit, ownerConfirmed: true } })
    const payload = { ...emailDraftPayload(edited, action.payload), ownerConfirmed: true }

    // The action store holds 8 KB. Refuse before the old draft closes, so nothing is lost.
    if (Buffer.byteLength(JSON.stringify(payload), 'utf8') > 7_800) {
      return privateJson({ error: 'This message is too long to save. Shorten it and try again.' }, 400)
    }

    if (Date.parse(action.expires_at) <= Date.now()) {
      const { error: closeError } = await decide('expire')

      if (closeError) return dbError(closeError.code, closeError.message)
    } else {
      const { error: closeError } = await decide('reject', { p_note: 'Replaced by an edited draft.' })

      if (closeError) return dbError(closeError.code, closeError.message)
    }

    const { data: saved, error: saveError } = await ctx.db.rpc('mc_action_decide', {
      p_key: config.key,
      p_mission: missionId,
      p_action: null,
      p_command: 'propose',
      p_title: action.title,
      p_items: action.checklist.length ? action.checklist : null,
      p_list: action.list_id || 'external',
      p_action_type: 'email_draft',
      p_payload: payload,
      p_destination: parsed.edit.recipient
    })

    return saveError ? dbError(saveError.code, saveError.message) : privateJson({ actionId: saved.id }, 201)
  }

  const appLabel = ACTION_REGISTRY[actionType].app
  const connector = getConnectorStatuses().find(c => c.actionType === actionType)

  if (actionType === 'clickup_kickoff' && !config.list) {
    return privateJson({ error: 'Configure the ClickUp destination first.' }, 503)
  }

  if (!connector || !connector.enabled) {
    return privateJson({ error: `External dispatch for ${actionType} is not enabled.` }, 501)
  }

  const write = command === 'approve'
  let claimToken: string | undefined

  const toolBlock = write ? await blockedTool(actionType) : null

  if (toolBlock) return toolBlock

  // An email draft is checked before the claim: after it, a refusal by n8n could only end in "needs review".
  let dispatched = action

  if (write && actionType === 'email_draft') {
    const sources = await missionSources(ctx.db)

    if (!sources) return privateJson({ error: 'The lead record could not be read. Try again.' }, 503)
    const check = checkEmailDraft(action, sources.get(missionId))

    if (!check.ready) {
      return privateJson({ error: check.problems.map(problem => emailDraftProblemText[problem]).join(' ') }, 422)
    }

    dispatched = { ...action, payload: emailDraftPayload(check, action.payload) }
  }

  // Big approvals, such as an invoice or a contract, need the confirm code the server handed out in
  // the last two minutes for this exact approval. Without one, the reply carries a fresh code to type.
  if (write && needsConfirmCode(actionType) && action.status === 'pending') {
    const parts = { owner: ctx.owner, actionId: action.id, revision: action.revision }

    if (!checkConfirmCode(config.key, parts, input.confirmCode, input.confirmExpiresAt)) {
      return privateJson(
        {
          error: 'Type the confirm code to approve this.',
          confirm: { ...issueConfirmCode(config.key, parts), label: findTool(actionType)?.label ?? appLabel }
        },
        428
      )
    }
  }

  const ownerBaseUrl = resolveOwnerBaseUrl(request)

  if (!ownerBaseUrl) {
    return privateJson({ error: 'Configure a valid MISSION_CONTROL_BASE_URL first.' }, 503)
  }

  if (write) {
    if (actionType === 'clickup_kickoff' && action.list_id !== config.list)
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
  let executionId: string | null = null
  let receiptPayload: Record<string, unknown> | undefined

  try {
    const reply = await callN8n(connector.webhook, {
      method: 'POST',
      redirect: 'error',
      timeoutMs: 30_000,
      body: buildOutboundActionBody(dispatched, {
        mode: write ? 'dispatch' : 'reconcile',
        claimToken,
        ownerBaseUrl
      })
    })

    if (reply.status >= 200 && reply.status < 300) {
      if (actionType === 'clickup_kickoff') {
        receipt = verifiedTask(reply.body, action)
        partial = verifiedTask(reply.body, action, 'partial')
      } else {
        receipt = verifiedConnectorReceipt(reply.body, action)
      }

      const body = reply.body as Record<string, unknown> | null

      executionId = parseExecutionId(body?.executionId)
      if (isPlainRecord(body?.receipt)) receiptPayload = body.receipt

      if (
        write &&
        body?.status === 'refused' &&
        body.operationId === action.id &&
        (actionType !== 'clickup_kickoff' || body.listId === action.list_id) &&
        typeof body.httpStatus === 'number' &&
        [400, 401, 403, 404, 422].includes(body.httpStatus)
      )
        refusal = body.httpStatus

      absent =
        body?.status === 'absent' &&
        body.operationId === action.id &&
        (actionType !== 'clickup_kickoff' || body.listId === action.list_id)
    }
  } catch {
    /* A timed-out write might have succeeded. Reconciliation is read-only. */
  }

  const executionMeta = {
    ...(executionId ? { p_execution_id: executionId } : {}),
    ...(receiptPayload ? { p_receipt: receiptPayload } : {})
  }

  if (refusal) {
    const result = await decide('refused', {
      p_note: `${appLabel} declined the action with HTTP ${refusal}. A revised proposal can now be submitted.`,
      ...executionMeta
    })

    return result.error ? dbError(result.error.code, result.error.message) : privateJson({ status: 'failed' })
  }

  if (partial) {
    const result = await decide('partial', {
      p_task: partial,
      p_note:
        'ClickUp task found. Complete or correct the native Kickoff checklist on the original task, then verify again.',
      ...executionMeta
    })

    return result.error
      ? dbError(result.error.code, result.error.message)
      : privateJson({ status: 'needs_review' }, 202)
  }

  if (receipt) {
    const result = await decide('verify', { p_task: receipt, ...executionMeta })

    return result.error ? dbError(result.error.code, result.error.message) : privateJson({ status: 'verified' })
  }

  if (write) {
    const result = await decide('uncertain', { p_note: 'Awaiting a verified external receipt.', ...executionMeta })

    return result.error
      ? dbError(result.error.code, result.error.message)
      : privateJson({ status: 'needs_review' }, 202)
  }

  if (absent) {
    const result = await decide('absent', {
      p_note: `${appLabel} lookup found no record and the unused dispatch authorization expired.`,
      ...executionMeta
    })

    if (!result.error) return privateJson({ status: 'failed' })
    if (result.error.code !== 'P0001') return dbError(result.error.code, result.error.message)
  }

  return privateJson(
    {
      error: absent
        ? `No ${appLabel} record was found. The write may still be in flight. The original action is held for verification.`
        : `${appLabel} inspection was inconclusive. The saved action is still under review.`
    },
    409
  )
}
