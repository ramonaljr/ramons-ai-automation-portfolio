import { agentPosition, defaultAgentName } from './agent-identity'
import { visibleRoster, type AgentRosterEntry } from './agents'
import { isOpenMission, missionAssignees } from './missions'
import type { Mission, MissionAssignment, MissionsResponse } from './missions'
import type { HermesAssignmentAttempt, HermesBoardAgent, HermesWorkerDiagnostics, MissionControlOverview } from './types'

export type AgentCollectiveStat = {
  id: string
  name: string
  department: string
  role: string
  status: 'active' | 'idle' | 'dormant'
  daily7: number[]
  totalRuns: number
  successPct: number

  /** Finished runs behind successPct. With none, the dashboard shows a dash instead of a made-up 100%. */
  resolvedRuns: number
  modelServed: string | null
  latestAction: string | null
  latestAt: string | null
  kind?: AgentRosterEntry['kind']
  rosterStatus?: AgentRosterEntry['status']
}

export type AgentOsThroughput = {
  dayLabels: string[]
  counts: number[]
  mostActiveDay: string
  mostActiveCount: number
}

export type AgentOsDistributionItem = {
  id: string
  label: string
  count: number
  pct: number
}

export type AgentOsActivityItem = {
  id: string
  agentId: string
  agentLabel: string
  summary: string
  status: string
  at: string
}

export type AgentOsSummary = {
  activeAgents: number
  idleAgents: number
  dormantAgents: number
  integrityPct: number
  totalRuns: number
  totalEvents: number
  tokensIn: number
  cacheHits: number
  queueCount: number
  activeRunsCount: number
  errorCount: number
  todayCount: number
  uptimeLabel: string
  throughput: AgentOsThroughput
  collectives: AgentCollectiveStat[]
  distribution: AgentOsDistributionItem[]
  recentActivity: AgentOsActivityItem[]
}

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MS_PER_DAY = 86_400_000

function formatAgentDepartment(id: string): string {
  return agentPosition(id) || formatAgentName(id)
}

function formatAgentName(id: string): string {
  const known = defaultAgentName(id)

  if (known) return known

  return id
    .split(/[-_]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

function buildSevenDayWindow(nowMs: number): { dayKeys: string[]; dayLabels: string[]; indexByKey: Map<string, number> } {
  const todayMidnightUtc = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  )

  const dayKeys: string[] = []
  const dayLabels: string[] = []
  const indexByKey = new Map<string, number>()

  for (let offset = 6; offset >= 0; offset--) {
    const dayMs = todayMidnightUtc - offset * MS_PER_DAY
    const date = new Date(dayMs)
    const key = utcDayKey(dayMs)

    indexByKey.set(key, dayKeys.length)
    dayKeys.push(key)
    dayLabels.push(WEEKDAY_NAMES[date.getUTCDay()])
  }

  return { dayKeys, dayLabels, indexByKey }
}

function dayIndexForIso(iso: string | null | undefined, indexByKey: Map<string, number>): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)

  if (Number.isNaN(ms)) return null
  const idx = indexByKey.get(utcDayKey(ms))

  return idx === undefined ? null : idx
}

/**
 * Formats large integer/float counts into compact strings (e.g. 2.29K, 2.93M).
 */
export function formatCompactNumber(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)

  if (abs < 1_000) return `${sign}${Math.round(abs)}`
  if (abs < 1_000_000) return `${sign}${Number((abs / 1_000).toFixed(2))}K`
  if (abs < 1_000_000_000) return `${sign}${Number((abs / 1_000_000).toFixed(2))}M`

  return `${sign}${Number((abs / 1_000_000_000).toFixed(2))}B`
}

/**
 * Formats a future ISO timestamp into a short countdown string (e.g. "in 12m", "due now").
 */
export function formatCountdown(isoTarget: string | null | undefined, now?: number): string {
  if (!isoTarget) return '—'
  const targetMs = Date.parse(isoTarget)

  if (Number.isNaN(targetMs)) return '—'

  const nowMs = now ?? Date.now()
  const diffMs = targetMs - nowMs

  if (diffMs <= 0) return 'due now'

  const totalSeconds = Math.floor(diffMs / 1000)

  if (totalSeconds < 60) return `in ${totalSeconds}s`

  const totalMinutes = Math.floor(totalSeconds / 60)

  if (totalMinutes < 60) return `in ${totalMinutes}m`

  const totalHours = Math.floor(totalMinutes / 60)

  if (totalHours < 24) return `in ${totalHours}h`

  const totalDays = Math.floor(totalHours / 24)

  return `in ${totalDays}d`
}

/**
 * Formats an ISO timestamp relative to `now` (e.g. "37s ago", "2h ago", "1d ago").
 */
export function relativeTimeShort(iso: string | null | undefined, now?: number): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)

  if (Number.isNaN(ms)) return '—'

  const nowMs = now ?? Date.now()
  const diffSeconds = Math.max(0, Math.floor((nowMs - ms) / 1000))

  if (diffSeconds < 60) return `${diffSeconds}s ago`

  const diffMinutes = Math.floor(diffSeconds / 60)

  if (diffMinutes < 60) return `${diffMinutes}m ago`

  const diffHours = Math.floor(diffMinutes / 60)

  if (diffHours < 24) return `${diffHours}h ago`

  const diffDays = Math.floor(diffHours / 24)

  return `${diffDays}d ago`
}

function deriveUptimeLabel(
  runtime: HermesWorkerDiagnostics | null | undefined,
  overview: MissionControlOverview | null | undefined,
  nowMs: number
): string {
  // The worker's own check-in is the heartbeat. The board view going missing doesn't stop it.
  if (runtime?.status === 'current') {
    return runtime.lastPollAt ? `live · ${relativeTimeShort(runtime.lastPollAt, nowMs)}` : 'live'
  }

  if (overview?.status === 'error' || overview?.status === 'disconnected') return 'offline'
  if (overview?.stale) return 'stale'

  if (runtime?.status === 'stale') return 'stale'
  if (runtime?.status === 'unavailable') return 'degraded'

  if (overview?.status === 'connected') {
    return overview.fetchedAt ? `live · ${relativeTimeShort(overview.fetchedAt, nowMs)}` : 'live'
  }

  if (overview?.status === 'sample') return 'sample'

  return 'standby'
}

function dedupeAttempts(runtime: HermesWorkerDiagnostics | null | undefined): HermesAssignmentAttempt[] {
  if (!runtime) return []
  const seen = new Set<string>()
  const out: HermesAssignmentAttempt[] = []

  for (const profile of runtime.profiles) {
    const candidates = [...profile.active, ...(profile.latest ? [profile.latest] : [])]

    for (const attempt of candidates) {
      const key = attempt.runId ?? `${attempt.assignmentId}:${attempt.startedAt}`

      if (seen.has(key)) continue
      seen.add(key)
      out.push(attempt)
    }
  }

  return out
}

function isErrorAttempt(attempt: HermesAssignmentAttempt): boolean {
  return attempt.status === 'blocked' || attempt.status === 'expired' || Boolean(attempt.errorCode)
}

/** Who did a non-agent mission event: the owner, Mission Control itself, or the app that sent it. */
export function actorLabel(actor: string): string {
  const key = actor.trim().toLowerCase()

  if (key === 'owner') return 'You'
  if (key === 'crm') return 'CRM'
  if (!key) return 'Mission Control'

  return actor.charAt(0).toUpperCase() + actor.slice(1)
}

/**
 * The one agent count every page shows. The registry decides who counts; the runtime only says who is ready.
 * Until the registry loads, the known agents stand in for it.
 */
export function agentHeadcount(
  summary: Pick<AgentOsSummary, 'collectives'>,
  roster?: AgentRosterEntry[] | null
): { total: number; online: number; busy: number } {
  const registry = visibleRoster(roster ?? [])

  if (!registry.length) {
    return {
      total: summary.collectives.length,
      online: summary.collectives.filter(c => c.status !== 'dormant').length,
      busy: summary.collectives.filter(c => c.status === 'active').length
    }
  }

  const statusById = new Map(summary.collectives.map(c => [c.id, c.status]))

  // The runtime may report an agent under its slug or its Hermes profile name.
  const has = (agent: AgentRosterEntry, wanted: (status?: string) => boolean) =>
    wanted(statusById.get(agent.slug)) || wanted(statusById.get(agent.hermesProfile))

  const working = registry.filter(agent => agent.status === 'active')

  return {
    total: registry.length,
    online: working.filter(agent => has(agent, status => status === 'active' || status === 'idle')).length,
    busy: working.filter(agent => has(agent, status => status === 'active')).length
  }
}

/**
 * Computes AgentOS dashboard metrics from missions, runtime diagnostics, and board overview.
 */
export function computeAgentOsSummary({
  missionsData,
  runtime,
  overview,
  roster,
  now
}: {
  missionsData?: MissionsResponse | null
  runtime?: HermesWorkerDiagnostics | null
  overview?: MissionControlOverview | null

  // The registry roster. Empty or missing means the registry is not available yet.
  roster?: AgentRosterEntry[] | null
  now?: number
}): AgentOsSummary {
  const nowMs = now ?? Date.now()
  const missions: Mission[] = missionsData?.missions ?? []
  const tasks = overview?.tasks ?? []
  const overviewEvents = overview?.events ?? []
  const runtimeProfiles = runtime?.profiles ?? []
  const boardAgents = overview?.telemetry?.agents ?? []

  const { dayLabels, indexByKey } = buildSevenDayWindow(nowMs)
  const totalDailyCounts = [0, 0, 0, 0, 0, 0, 0]

  const runtimeByProfile = new Map(runtimeProfiles.map(p => [p.profile, p]))
  const boardAgentByProfile = new Map<string, HermesBoardAgent>(boardAgents.map(a => [a.profile, a]))

  // Build assignment index for audit attribution; exclude canceled and paused missions from active agent metrics.
  const assignmentById = new Map<string, MissionAssignment>()
  const assignmentsByAssignee = new Map<string, MissionAssignment[]>()
  const openAssignmentsByAssignee = new Map<string, MissionAssignment[]>()
  const canceledMissionIds = new Set<string>()
  const pausedMissionIds = new Set<string>()

  for (const mission of missions) {
    const isCanceled = mission.lifecycle === 'canceled' || mission.status === 'canceled'
    const isPaused = mission.lifecycle === 'paused' || mission.status === 'paused'

    if (isCanceled) canceledMissionIds.add(mission.id)
    if (isPaused) pausedMissionIds.add(mission.id)

    const isOpen = isOpenMission(mission)

    for (const assignment of mission.assignments) {
      assignmentById.set(assignment.id, assignment)
      if (isCanceled || isPaused) continue

      const list = assignmentsByAssignee.get(assignment.assignee) ?? []

      list.push(assignment)
      assignmentsByAssignee.set(assignment.assignee, list)

      if (isOpen) {
        const openList = openAssignmentsByAssignee.get(assignment.assignee) ?? []

        openList.push(assignment)
        openAssignmentsByAssignee.set(assignment.assignee, openList)
      }
    }
  }

  // Collect all known agent IDs starting with the canonical missionAssignees order
  const registry = visibleRoster(roster ?? [])
  const rosterById = new Map<string, AgentRosterEntry>(registry.map(agent => [agent.slug, agent]))

  const nameOf = (id: string) => rosterById.get(id)?.displayName ?? formatAgentName(id)

  const base = registry.length
    ? registry.map(agent => ({ id: agent.slug, department: agent.department }))
    : missionAssignees.map(a => ({ id: a.id as string, department: a.department as string }))

  const knownIds: string[] = base.map(a => a.id)
  const departmentById = new Map<string, string>(base.map(a => [a.id, a.department]))

  const addKnownId = (id: string | undefined | null) => {
    if (!id || departmentById.has(id)) return
    departmentById.set(id, formatAgentDepartment(id))
    knownIds.push(id)
  }

  for (const p of runtimeProfiles) addKnownId(p.profile)
  for (const a of boardAgents) addKnownId(a.profile)
  for (const assignee of assignmentsByAssignee.keys()) addKnownId(assignee)

  // Attribute mission audit events to agents and 7-day buckets
  const dailyByAgent = new Map<string, number[]>(knownIds.map(id => [id, [0, 0, 0, 0, 0, 0, 0]]))
  const latestByAgent = new Map<string, { action: string; at: string; ms: number }>()
  const activityFeed: AgentOsActivityItem[] = []
  let totalAuditEvents = 0

  const recordLatest = (agentId: string, action: string, at: string) => {
    const ms = Date.parse(at)

    if (Number.isNaN(ms)) return
    const prev = latestByAgent.get(agentId)

    if (!prev || ms > prev.ms) {
      latestByAgent.set(agentId, { action, at, ms })
    }
  }

  const nonAgentActors = new Set(['owner', 'crm', 'incident', 'timer', 'scheduler', 'system', 'n8n', 'outbox', 'client', 'hub'])

  for (const mission of missions) {
    for (const event of mission.audit) {
      totalAuditEvents += 1
      const linkedAssignment = event.assignmentId ? assignmentById.get(event.assignmentId) : undefined

      // Owner decisions and app events (CRM, incidents) are not an agent's work: label them by who did them
      // BEFORE falling back to linkedAssignment?.assignee.
      const rawActor = (event.actor ?? '').trim()
      const actorLower = rawActor.toLowerCase()

      const agentId =
        !rawActor || nonAgentActors.has(actorLower)
          ? null
          : departmentById.has(rawActor)
            ? rawActor
            : linkedAssignment?.assignee && (rawActor === 'worker' || rawActor === 'agent' || rawActor === linkedAssignment.assignee)
              ? linkedAssignment.assignee
              : null

      const actorId = agentId ?? `actor:${actorLower}`
      const dayIdx = dayIndexForIso(event.createdAt, indexByKey)

      if (dayIdx !== null) {
        totalDailyCounts[dayIdx] += 1
        const agentDays = agentId ? dailyByAgent.get(agentId) : undefined

        if (agentDays) agentDays[dayIdx] += 1
      }

      const summary = event.note ? `${event.action}: ${event.note}` : `${event.action} · ${mission.title}`

      if (agentId) recordLatest(agentId, summary, event.createdAt)

      activityFeed.push({
        id: event.id,
        agentId: actorId,
        agentLabel: agentId ? nameOf(agentId) : actorLabel(event.actor),
        summary,
        status: linkedAssignment?.status ?? mission.status,
        at: event.createdAt
      })
    }
  }

  // Attribute overview tasks & events
  const tasksByAssignee = new Map<string, typeof tasks>()
  const taskById = new Map(tasks.map(t => [t.id, t]))

  for (const task of tasks) {
    if (!task.assignee) continue
    const list = tasksByAssignee.get(task.assignee) ?? []

    list.push(task)
    tasksByAssignee.set(task.assignee, list)
  }

  for (const event of overviewEvents) {
    const task = event.taskId ? taskById.get(event.taskId) : undefined
    const agentId = task?.assignee ?? 'operations'
    const dayIdx = dayIndexForIso(event.at, indexByKey)

    if (dayIdx !== null) {
      totalDailyCounts[dayIdx] += 1
      const agentDays = dailyByAgent.get(agentId)

      if (agentDays) agentDays[dayIdx] += 1
    }

    const summary = event.summary ?? event.kind

    recordLatest(agentId, summary, event.at)

    activityFeed.push({
      id: event.id,
      agentId,
      agentLabel: nameOf(agentId),
      summary,
      status: task?.status ?? event.kind,
      at: event.at
    })
  }

  // Attribute runtime attempts to collectives (ignoring canceled/paused missions)
  const attemptsByAgent = new Map<string, HermesAssignmentAttempt[]>()

  for (const profile of runtimeProfiles) {
    const list = [...profile.active, ...(profile.latest ? [profile.latest] : [])].filter(
      attempt => !canceledMissionIds.has(attempt.missionId) && !pausedMissionIds.has(attempt.missionId)
    )

    attemptsByAgent.set(profile.profile, list)

    for (const attempt of list) {
      if (!latestByAgent.has(profile.profile)) {
        recordLatest(profile.profile, `${attempt.purpose} (${attempt.status})`, attempt.startedAt)
      }
    }
  }

  // Build collectives
  const collectives: AgentCollectiveStat[] = knownIds.map(id => {
    const department = departmentById.get(id) ?? formatAgentDepartment(id)
    const runtimeProfile = runtimeByProfile.get(id)
    const boardAgent = boardAgentByProfile.get(id)
    const agentAssignments = assignmentsByAssignee.get(id) ?? []
    const openAgentAssignments = openAssignmentsByAssignee.get(id) ?? []
    const agentTasks = tasksByAssignee.get(id) ?? []
    const agentAttempts = attemptsByAgent.get(id) ?? []

    const isActive =
      (runtimeProfile?.active.length ?? 0) > 0 ||
      boardAgent?.status === 'working' ||
      openAgentAssignments.some(a => a.status === 'in_progress') ||
      agentTasks.some(t => t.status === 'in_progress' || t.status === 'working')

    const isIdle =
      !isActive &&
      (runtimeProfile?.lastCheck === 'ready' ||
        runtimeProfile?.lastCheck === 'tools_enabled' ||
        boardAgent?.status === 'idle' ||
        agentAttempts.length > 0 ||
        agentAssignments.length > 0 ||
        agentTasks.length > 0)

    const status: AgentCollectiveStat['status'] = isActive ? 'active' : isIdle ? 'idle' : 'dormant'

    const successAssignments = agentAssignments.filter(a => a.status === 'accepted' || a.status === 'submitted').length
    const failedAssignments = agentAssignments.filter(a => a.status === 'blocked' || a.status === 'returned').length
    const resolvedAssignments = successAssignments + failedAssignments

    const startedAssignments = agentAssignments.filter(a => a.status !== 'waiting' && a.status !== 'ready')
    const startedTasks = agentTasks.filter(t => t.status !== 'todo' && t.status !== 'ready' && t.status !== 'queued')
    const uniqueAttemptKeys = new Set(agentAttempts.map(a => a.runId ?? `${a.assignmentId}:${a.startedAt}`))
    const totalRuns = Math.max(startedAssignments.length, uniqueAttemptKeys.size, startedTasks.length)

    let successPct = 100

    if (resolvedAssignments > 0) {
      successPct = Math.round((successAssignments / resolvedAssignments) * 100)
    } else if (agentAttempts.length > 0) {
      const failedAttempts = agentAttempts.filter(isErrorAttempt).length

      successPct = Math.round(((agentAttempts.length - failedAttempts) / agentAttempts.length) * 100)
    }

    const modelServed = runtimeProfile?.active[0]?.modelServed ?? runtimeProfile?.latest?.modelServed ?? null
    const latest = latestByAgent.get(id)

    return {
      id,
      name: nameOf(id),
      department,
      role: department,
      status,
      kind: rosterById.get(id)?.kind,
      rosterStatus: rosterById.get(id)?.status,
      daily7: dailyByAgent.get(id) ?? [0, 0, 0, 0, 0, 0, 0],
      totalRuns,
      successPct,
      resolvedRuns: resolvedAssignments > 0 ? resolvedAssignments : agentAttempts.length,
      modelServed,
      latestAction: latest?.action ?? null,
      latestAt: latest?.at ?? boardAgent?.lastTaskActivityAt ?? null
    }
  })

  // Aggregate top-level metrics
  const activeAgents = collectives.filter(c => c.status === 'active').length
  const idleAgents = collectives.filter(c => c.status === 'idle').length
  const dormantAgents = collectives.filter(c => c.status === 'dormant').length

  const dedupedAttempts = dedupeAttempts(runtime)
  let tokensIn = 0
  let cacheHits = 0

  for (const attempt of dedupedAttempts) {
    tokensIn += attempt.usage?.input_tokens ?? 0
    cacheHits += attempt.usage?.cache_read_tokens ?? 0
  }

  // Live counters only look at open missions; canceled ones keep their history in runs and success rates.
  const allAssignments = missions.filter(isOpenMission).flatMap(m => m.assignments)

  const queueCount =
    allAssignments.filter(a => a.status === 'ready' || a.status === 'waiting').length +
    tasks.filter(t => t.status === 'todo' || t.status === 'ready' || t.status === 'queued').length

  const runtimeActiveCount = runtimeProfiles.reduce((sum, p) => sum + p.active.length, 0)

  const fallbackActiveCount =
    allAssignments.filter(a => a.status === 'in_progress').length +
    tasks.filter(t => t.status === 'in_progress' || t.status === 'working').length

  const activeRunsCount = runtimeProfiles.length > 0 ? runtimeActiveCount : fallbackActiveCount

  const openErrorAssignments = allAssignments.filter(a => a.status === 'blocked' || a.status === 'returned')
  const openErrorAssignmentIds = new Set(openErrorAssignments.map(a => a.id))

  const extraErrorAttempts = dedupedAttempts.filter(
    attempt =>
      isErrorAttempt(attempt) &&
      !canceledMissionIds.has(attempt.missionId) &&
      !pausedMissionIds.has(attempt.missionId) &&
      !openErrorAssignmentIds.has(attempt.assignmentId)
  )

  const errorCount =
    openErrorAssignments.length +
    extraErrorAttempts.length +
    tasks.filter(t => t.status === 'blocked' || t.status === 'error').length

  const totalRuns = collectives.reduce((sum, c) => sum + c.totalRuns, 0)
  const totalEvents = totalAuditEvents + overviewEvents.length

  const integrityPct =
    totalRuns > 0 ? Math.max(0, Math.min(100, Math.round(((totalRuns - errorCount) / totalRuns) * 100))) : 100

  let mostActiveIdx = 6
  let mostActiveCount = totalDailyCounts[6]

  for (let i = 0; i < totalDailyCounts.length; i++) {
    if (totalDailyCounts[i] > mostActiveCount) {
      mostActiveCount = totalDailyCounts[i]
      mostActiveIdx = i
    }
  }

  const distributionBase = collectives
    .filter(c => c.totalRuns > 0)
    .sort((a, b) => b.totalRuns - a.totalRuns)

  const distributionTotal = distributionBase.reduce((sum, c) => sum + c.totalRuns, 0)

  const distribution: AgentOsDistributionItem[] = distributionBase.map(c => ({
    id: c.id,
    label: c.name,
    count: c.totalRuns,
    pct: distributionTotal > 0 ? Math.round((c.totalRuns / distributionTotal) * 100) : 0
  }))

  activityFeed.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  return {
    activeAgents,
    idleAgents,
    dormantAgents,
    integrityPct,
    totalRuns,
    totalEvents,
    tokensIn,
    cacheHits,
    queueCount,
    activeRunsCount,
    errorCount,
    todayCount: totalDailyCounts[6],
    uptimeLabel: deriveUptimeLabel(runtime, overview, nowMs),
    throughput: {
      dayLabels,
      counts: totalDailyCounts,
      mostActiveDay: dayLabels[mostActiveIdx],
      mostActiveCount
    },
    collectives,
    distribution,
    recentActivity: activityFeed.slice(0, 20)
  }
}
