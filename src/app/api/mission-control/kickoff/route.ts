import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'

import {
  isKickoffClaimToken,
  kickoffConfiguration,
  KICKOFF_OPERATION_ID,
  KICKOFF_WEBHOOK_PATH,
} from '@/lib/mission-control/kickoff'
import { callN8n } from '@/lib/n8n'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TASK_ID_PATTERN = /^[A-Za-z0-9]{1,32}$/

type KickoffStatus = 'pending' | 'dispatching' | 'verified' | 'needs_review' | 'rejected'
type JsonObject = Record<string, unknown>
type KickoffConfiguration = NonNullable<ReturnType<typeof kickoffConfiguration>>
type OwnerContext = { supabase: SupabaseClient; configuration: KickoffConfiguration | null }
type DispatchContext = KickoffConfiguration & { supabase: SupabaseClient }

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

function asObject(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null
}

function validTaskId(value: unknown): value is string {
  return typeof value === 'string' && TASK_ID_PATTERN.test(value)
}

function taskUrl(taskId: string) {
  return `https://app.clickup.com/t/${taskId}`
}

async function ownerContext(request: Request): Promise<OwnerContext | null> {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') ?? '')
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const ownerId = process.env.IDEA_OWNER_ID

  if (!match || !url || !anonKey || !ownerId) return null

  const token = match[1]

  const authClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  try {
    const { data, error } = await authClient.auth.getUser(token)

    if (error || data.user?.id !== ownerId) return null
  } catch {
    return null
  }

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  return { supabase, configuration: kickoffConfiguration() }
}

function rpcError() {
  return json({ error: 'The kickoff approval service is unavailable.' }, 503)
}

export async function GET(request: Request) {
  const context = await ownerContext(request)

  if (!context) return json({ error: 'Unauthorized.' }, 401)
  if (!context.configuration) return json({ enabled: false, status: 'pending' satisfies KickoffStatus })

  try {
    const { data, error } = await context.supabase.rpc('mc_kickoff_status')
    const result = asObject(data)

    if (error || !result || !isStatus(result.status)) return rpcError()

    const response: JsonObject = { enabled: true, status: result.status }

    if (validTaskId(result.taskId)) {
      response.taskId = result.taskId
      response.taskUrl = taskUrl(result.taskId)
    }

    if (typeof result.updatedAt === 'string') response.updatedAt = result.updatedAt

    return json(response)
  } catch {
    return rpcError()
  }
}

function isStatus(value: unknown): value is KickoffStatus {
  return value === 'pending' || value === 'dispatching' || value === 'verified' || value === 'needs_review' || value === 'rejected'
}

function isVerifiedReply(body: unknown, listId: string): body is JsonObject & { taskId: string } {
  const value = asObject(body)

  return Boolean(value && value.status === 'verified' && value.operationId === KICKOFF_OPERATION_ID &&
    value.listId === listId && validTaskId(value.taskId))
}

async function finishClaim(context: DispatchContext, claimToken: string, status: 'verified' | 'needs_review', taskId?: string) {
  try {
    const { data, error } = await context.supabase.rpc('mc_kickoff_finish_v2', {
      p_control_key: context.controlKey,
      p_claim_token: claimToken,
      p_status: status,
      p_task_id: taskId ?? null,
    })

    const outcome = asObject(data)

    return !error && outcome?.status === status && (taskId === undefined || outcome.taskId === taskId)
  } catch {
    return false
  }
}

async function dispatch(context: DispatchContext) {
  let claimToken: string | null = null

  try {
    const { data, error } = await context.supabase.rpc('mc_kickoff_approve_v2', { p_control_key: context.controlKey })
    const claim = asObject(data)

    if (error || !claim) return rpcError()
    if (claim.claimed !== true) return json({ error: 'This kickoff is not available for approval.' }, 409)
    if (!isKickoffClaimToken(claim.claimToken)) return json({ error: 'The kickoff could not be claimed.' }, 503)
    claimToken = claim.claimToken
  } catch {
    return rpcError()
  }

  let verifiedTaskId: string | undefined

  try {
    const result = await callN8n(KICKOFF_WEBHOOK_PATH, {
      method: 'POST',
      redirect: 'error',
      body: { mode: 'dispatch', operationId: KICKOFF_OPERATION_ID, claimToken },
    })

    if (result.status >= 200 && result.status < 300 && isVerifiedReply(result.body, context.listId)) {
      verifiedTaskId = result.body.taskId
    }
  } catch {
    // The webhook may have run even if the response was lost. Keep this claim
    // in review so another approval can never issue the dispatch again.
  }

  const finished = await finishClaim(context, claimToken, verifiedTaskId ? 'verified' : 'needs_review', verifiedTaskId)

  if (!finished) return json({ error: 'The kickoff result needs review.' }, 503)
  if (!verifiedTaskId) return json({ enabled: true, status: 'needs_review' satisfies KickoffStatus }, 202)

  return json({ enabled: true, status: 'verified' satisfies KickoffStatus, taskId: verifiedTaskId, taskUrl: taskUrl(verifiedTaskId) })
}

async function reconcile(context: DispatchContext) {
  let status: unknown

  try {
    const { data, error } = await context.supabase.rpc('mc_kickoff_status')
    const current = asObject(data)

    if (error || !current) return rpcError()
    status = current.status
  } catch {
    return rpcError()
  }

  if (status !== 'needs_review' && status !== 'dispatching') {
    return json({ error: 'Only a kickoff needing review can be reconciled.' }, 409)
  }

  let taskId: string | undefined

  try {
    const result = await callN8n(KICKOFF_WEBHOOK_PATH, {
      method: 'POST',
      redirect: 'error',
      body: { mode: 'reconcile', operationId: KICKOFF_OPERATION_ID },
    })

    if (result.status >= 200 && result.status < 300 && isVerifiedReply(result.body, context.listId)) taskId = result.body.taskId
  } catch {
    // Reconciliation is read-only. Leave the existing state untouched on failure.
  }

  if (!taskId) return json({ error: 'No verified ClickUp task was found. The kickoff remains under review.' }, 409)

  try {
    const { data, error } = await context.supabase.rpc('mc_kickoff_reconcile_v2', {
      p_control_key: context.controlKey,
      p_task_id: taskId,
    })

    const outcome = asObject(data)

    if (error || !outcome || outcome.status !== 'verified' || (outcome.taskId !== undefined && outcome.taskId !== taskId)) return rpcError()
  } catch {
    return rpcError()
  }

  return json({ enabled: true, status: 'verified' satisfies KickoffStatus, taskId, taskUrl: taskUrl(taskId) })
}

export async function POST(request: Request) {
  const context = await ownerContext(request)

  if (!context) return json({ error: 'Unauthorized.' }, 401)
  const { configuration, supabase } = context

  if (!configuration) return json({ error: 'ClickUp kickoff is disabled.' }, 404)

  let body: unknown

  try {
    body = await request.json()
  } catch {
    return json({ error: 'A valid decision is required.' }, 400)
  }

  const decision = asObject(body)?.decision

  if (decision !== 'approve' && decision !== 'reject' && decision !== 'reconcile') {
    return json({ error: 'A valid decision is required.' }, 400)
  }

  if (decision === 'approve') return dispatch({ supabase, ...configuration })
  if (decision === 'reconcile') return reconcile({ supabase, ...configuration })

  try {
    const { data, error } = await supabase.rpc('mc_kickoff_reject_v2', { p_control_key: configuration.controlKey })
    const outcome = asObject(data)

    if (error || !outcome) return rpcError()
    if (outcome.status !== 'rejected') return json({ error: 'This kickoff is not available for rejection.' }, 409)

    return json({ enabled: true, status: 'rejected' satisfies KickoffStatus })
  } catch {
    return rpcError()
  }
}
