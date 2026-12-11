import { z } from 'zod'

import { actionFields, legacyActionFields, type MissionAction } from '@/lib/mission-control/actions'
import {
  missionAssignees,
  missionCommandSchema,
  type Mission,
  type MissionsResponse,
  type MissionTemplate
} from '@/lib/mission-control/missions'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 4096

const assigneeIds = missionAssignees.map(a => a.id)
const assigneeSet = new Set<string>(assigneeIds)

type AssigneeId = (typeof missionAssignees)[number]['id']

const consoleInputSchema = z
  .object({
    command: z.string().trim().min(1).max(3000),
    target: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(value => value === 'all' || assigneeSet.has(value))
      .optional()
  })
  .strict()

const DIRECTIVE_COMMANDS: { cmd: string; template: MissionTemplate; label: string }[] = [
  { cmd: '/outbound', template: 'outbound_prospecting', label: 'Outbound prospecting' },
  { cmd: '/precall', template: 'pre_call_brief', label: 'Pre-call brief' },
  { cmd: '/brief', template: 'founder_brief', label: 'Founder brief' },
  { cmd: '/kickoff', template: 'client_kickoff', label: 'Client kickoff' },
  { cmd: '/lead', template: 'lead_review', label: 'Lead review' },
  { cmd: '/proposal', template: 'post_call_proposal', label: 'Post-call proposal' },
  { cmd: '/billing', template: 'milestone_billing', label: 'Milestone billing' },
  { cmd: '/support', template: 'support_triage', label: 'Support triage' },
  { cmd: '/campaign', template: 'content_campaign', label: 'Content campaign' },
  { cmd: '/audit', template: 'ops_audit', label: 'Ops audit' },
  { cmd: '/recovery', template: 'automation_recovery', label: 'Automation recovery' }
]

type ConsoleStats = {
  activeMissions: number
  awaitingReview: number
  blocked: number
  pendingApprovals: number
}

function computeStats(snapshot: MissionsResponse, actions: MissionAction[]): ConsoleStats {
  const now = Date.now()
  const missions = snapshot.missions ?? []

  return {
    activeMissions: missions.filter(m => !['completed', 'canceled'].includes(m.status)).length,
    awaitingReview: missions.filter(m => m.status === 'needs_review').length,
    blocked: missions.filter(m => m.status === 'blocked').length,
    pendingApprovals: actions.filter(a => a.status === 'pending' && Date.parse(a.expires_at) > now).length
  }
}

type MissionOwnerDb = Extract<Awaited<ReturnType<typeof getMissionOwner>>, { db: unknown }>['db']

async function loadActions(ctx: {
  db: MissionOwnerDb
  owner: string
}): Promise<{ actions: MissionAction[] | null; error: boolean }> {
  const runSelect = (fields: string) =>
    ctx.db.from('mc_actions').select(fields).eq('owner', ctx.owner).order('updated_at', { ascending: false })

  let { data, error } = await runSelect(actionFields)

  if (error?.code === '42703') {
    const fallback = await runSelect(legacyActionFields)

    data = fallback.data
    error = fallback.error
  }

  if (error) return { actions: null, error: true }

  return { actions: (data ?? []) as unknown as MissionAction[], error: false }
}

function formatStatusReply(snapshot: MissionsResponse, stats: ConsoleStats): string {
  const active = snapshot.missions.filter(m => !['completed', 'canceled'].includes(m.status))
  const header = `Status: ${stats.activeMissions} active missions (${stats.awaitingReview} awaiting review, ${stats.blocked} blocked), ${stats.pendingApprovals} pending action approvals.`

  if (!active.length) return header

  const lines = active.slice(0, 5).map(m => `- [${m.status}] ${m.title} (${m.template})`)

  return `${header}\n${lines.join('\n')}`
}

function formatBlockersReply(snapshot: MissionsResponse): string {
  const blockedMissions: { mission: Mission; steps: string[] }[] = []

  for (const mission of snapshot.missions) {
    if (['completed', 'canceled'].includes(mission.status)) continue
    const blockedSteps = mission.assignments.filter(a => a.status === 'blocked')

    if (mission.status === 'blocked' || blockedSteps.length > 0) {
      const steps = blockedSteps.map(step => {
        const lastBlockNote = [...mission.audit]
          .reverse()
          .find(e => e.assignmentId === step.id && ['block', 'hermes_blocked', 'hermes_expired'].includes(e.action) && e.note)?.note

        return lastBlockNote ? `${step.title} (${step.assignee}: ${lastBlockNote})` : `${step.title} (${step.assignee})`
      })

      blockedMissions.push({ mission, steps })
    }
  }

  if (!blockedMissions.length) return 'No blocked missions or assignments right now.'

  const lines = blockedMissions.slice(0, 8).map(({ mission, steps }) =>
    steps.length ? `- ${mission.title}: ${steps.join('; ')}` : `- ${mission.title} (${mission.status})`
  )

  return `Blocked work (${blockedMissions.length} missions):\n${lines.join('\n')}`
}

function formatApprovalsReply(actions: MissionAction[]): string {
  const now = Date.now()

  const actionable = actions.filter(
    a => (a.status === 'pending' && Date.parse(a.expires_at) > now) || a.status === 'needs_review'
  )

  if (!actionable.length) return 'No pending external action approvals.'

  const lines = actionable.slice(0, 8).map(a => {
    const type = a.action_type ?? 'clickup_kickoff'
    const dest = a.destination ? ` -> ${a.destination}` : ''

    return `- [${type}] ${a.title}${dest} (${a.status})`
  })

  return `Pending & reviewable actions (${actionable.length}):\n${lines.join('\n')}`
}

export async function POST(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response

  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    return privateJson({ error: 'Console command is too large.' }, 413)
  }

  let body: unknown

  try {
    const rawBody = await request.text()

    if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
      return privateJson({ error: 'Console command is too large.' }, 413)
    }

    body = JSON.parse(rawBody)
  } catch {
    return privateJson({ error: 'A JSON console command is required.' }, 400)
  }

  const parsed = consoleInputSchema.safeParse(body)

  if (!parsed.success) {
    return privateJson({ error: 'Supply a valid console command.' }, 400)
  }

  const raw = parsed.data.command
  let effectiveTarget: string = parsed.data.target ?? 'all'
  let cleaned = raw

  const mentionMatch = /@([a-z0-9-]+)/i.exec(raw)

  if (mentionMatch) {
    const mentioned = mentionMatch[1].toLowerCase()

    const found = missionAssignees.find(
      a =>
        a.id.toLowerCase() === mentioned ||
        a.name.toLowerCase() === mentioned ||
        a.department.toLowerCase().startsWith(mentioned)
    )

    if (found) {
      effectiveTarget = found.id
      cleaned = raw.replace(mentionMatch[0], '').trim() || raw
    }
  }

  const lower = cleaned.toLowerCase()
  const isStatusQuery = lower === '/status' || lower.startsWith('/status ')
  const isBlockersQuery = lower === '/blockers' || lower.startsWith('/blockers ')
  const isApprovalsQuery = lower === '/approvals' || lower.startsWith('/approvals ')

  if (isStatusQuery || isBlockersQuery || isApprovalsQuery) {
    const [snapshotResult, actionsResult] = await Promise.all([
      ctx.db.rpc('mc_missions_snapshot'),
      loadActions({ db: ctx.db, owner: ctx.owner })
    ])

    if (snapshotResult.error || !snapshotResult.data || actionsResult.error || !actionsResult.actions) {
      return privateJson({ error: 'Mission Control storage is unavailable.' }, 503)
    }

    const snapshot = snapshotResult.data as MissionsResponse
    const stats = computeStats(snapshot, actionsResult.actions)

    const reply = isStatusQuery
      ? formatStatusReply(snapshot, stats)
      : isBlockersQuery
        ? formatBlockersReply(snapshot)
        : formatApprovalsReply(actionsResult.actions)

    return privateJson({ reply, stats, snapshot })
  }

  const matched = DIRECTIVE_COMMANDS.find(s => lower === s.cmd || lower.startsWith(`${s.cmd} `))
  const template: MissionTemplate = matched ? matched.template : 'custom_mission'
  const rest = matched ? cleaned.slice(matched.cmd.length).trim() : cleaned
  const title = (rest || matched?.label || 'Console Directive').slice(0, 180)
  const objective = rest || `Execute ${matched?.label ?? 'directive'} via AI Console.`

  const targetLabel =
    effectiveTarget === 'all'
      ? 'All Agents'
      : (() => {
          const found = missionAssignees.find(a => a.id === effectiveTarget)

          return found ? `${found.name}, ${found.department}` : effectiveTarget
        })()

  const missionCommand = missionCommandSchema.safeParse({
    action: 'create',
    requestId: crypto.randomUUID(),
    template,
    title,
    objective,
    sourceContext: `AI Console · Target: ${targetLabel}`,
    ...(effectiveTarget !== 'all'
      ? {
          swarmConfig: {
            topology: 'pipeline' as const,
            team: [effectiveTarget as AssigneeId]
          }
        }
      : {})
  })

  if (!missionCommand.success) {
    return privateJson({ error: 'Supply a valid console directive.' }, 400)
  }

  const { data: snapshotData, error: missionError } = await ctx.db.rpc('mc_mission_apply', {
    p_command: missionCommand.data
  })

  if (missionError?.code === 'P0002') {
    return privateJson({ error: 'Mission, assignment, or engagement was not found.' }, 404)
  }

  if (missionError?.code === 'MC409') {
    return privateJson({ error: 'The current mission state or version does not allow that change.' }, 409)
  }

  if (missionError?.code === '22023') {
    return privateJson({ error: 'That command is invalid for this mission.' }, 400)
  }

  if (missionError || !snapshotData) {
    return privateJson({ error: 'Mission storage is unavailable.' }, 503)
  }

  const snapshot = snapshotData as MissionsResponse
  const actionsResult = await loadActions({ db: ctx.db, owner: ctx.owner })

  if (actionsResult.error || !actionsResult.actions) {
    return privateJson({ error: 'The mission action store is unavailable.' }, 503)
  }

  const stats = computeStats(snapshot, actionsResult.actions)

  const createdMission =
    snapshot.missions.find(m => m.template === template && m.title === title) ?? snapshot.missions[0]

  const reply = `Mission launched [${template}] "${createdMission?.title ?? title}"${
    effectiveTarget !== 'all' ? ` · routed to @${effectiveTarget}` : ''
  }.`

  return privateJson(
    {
      reply,
      missionId: createdMission?.id,
      template,
      stats,
      snapshot
    },
    201
  )
}
