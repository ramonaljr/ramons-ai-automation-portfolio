'use client'

import { useEffect, useMemo, useState } from 'react'

import {
  Activity,
  ArrowRight,
  Check,
  Clock,
  Cpu,
  Layers,
  Loader2,
  Radio,
  ShieldCheck,
  Sparkles,
  Zap
} from 'lucide-react'

import { AlertBanner } from '@/components/ui/alert-banner'
import { CompareBars } from '@/components/ui/compare-bars'
import { EmptyState } from '@/components/ui/empty-state'
import { RingStats } from '@/components/ui/ring-stats'
import {
  computeAgentOsSummary,
  formatCompactNumber,
  formatCountdown,
  relativeTimeShort
} from '@/lib/mission-control/agentos-metrics'
import { blockedSteps, missionAssignees } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { AgentRadar } from '../components/agent-radar'
import { InboxPanel } from '../components/inbox-panel'
import { MissionGoalRunCard } from '../components/mission-goal-run-card'
import { MoneyStrip } from '../components/money-strip'
import { OutboxPanel } from '../components/outbox-panel'
import { postWithConfirm } from '../components/confirm-code'
import { sendCapabilityCommand, useCapabilities } from '../components/use-capabilities'
import { useWaitingOnYou, WaitingOnYouPanel } from '../components/waiting-on-you'
import { useMissionControl } from '../mission-control-context'
import { boardOnlyDown } from '@/lib/mission-control/connection'
import { SplineTrendChart } from '../telemetry-charts'
import '../agentos-uistacks.css'

const MS_PER_DAY = 86_400_000

function formatElapsed(startedAt: string, nowMs: number): string {
  if (nowMs <= 0) return '0s'
  const startMs = Date.parse(startedAt)

  if (Number.isNaN(startMs)) return '0s'

  const totalSeconds = Math.max(0, Math.floor((nowMs - startMs) / 1000))

  if (totalSeconds < 60) return `${totalSeconds}s`

  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  if (minutes < 60) return `${minutes}m ${String(seconds).padStart(2, '0')}s`

  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60

  return `${hours}h ${String(remMinutes).padStart(2, '0')}m`
}

function computeMissionAudit7DayCounts(missions: { audit: { createdAt: string }[] }[], nowMs: number): number[] {
  const todayMidnightUtc = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  )

  const indexByKey = new Map<string, number>()

  for (let offset = 6; offset >= 0; offset--) {
    const dayKey = new Date(todayMidnightUtc - offset * MS_PER_DAY).toISOString().slice(0, 10)

    indexByKey.set(dayKey, 6 - offset)
  }

  const counts = [0, 0, 0, 0, 0, 0, 0]

  for (const mission of missions) {
    for (const event of mission.audit) {
      const ms = Date.parse(event.createdAt)

      if (Number.isNaN(ms)) continue

      const idx = indexByKey.get(new Date(ms).toISOString().slice(0, 10))

      if (idx !== undefined) counts[idx] += 1
    }
  }

  return counts
}

export function OverviewView({
  overview,
  connection,
  onNavigate
}: {
  overview: MissionControlOverview | null
  connection: string
  onNavigate: (v: View) => void
}) {
  const {
    missionsData,
    runtime,
    runtimeUnavailable,
    actionsInbox,
    selectMission,
    refreshAll,
    busy,
    pendingCommand,
    submitMissionCommand
  } = useMissionControl()

  const [nowMs, setNowMs] = useState<number>(0)
  const [liveFilter, setLiveFilter] = useState<'all' | 'running' | 'needs_you'>('all')
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [settledReceipt, setSettledReceipt] = useState<string | null>(null)

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview }),
    [missionsData, runtime, overview]
  )

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  // The Waiting on you queue (questions, approvals, reviews) answers from the always-on API; until it does
  // (503 before the database update), the older card below stays open as it was.
  const waitingQueue = useWaitingOnYou()
  const queueLive = waitingQueue.status === 'ready'
  const alwaysOnRefreshKey = useMemo(() => missions.map(m => `${m.id}:${m.version}`).join(','), [missions])

  const liveRuns = useMemo(() => {
    const runs: {
      key: string
      missionId: string
      assignmentId: string
      title: string
      department: string
      missionTitle: string
      purpose: string
      modelServed: string | null
      startedAt: string
    }[] = []

    const seen = new Set<string>()
    const missionMap = new Map(missions.map(m => [m.id, m]))

    for (const profile of runtime?.profiles ?? []) {
      const dept = missionAssignees.find(a => a.id === profile.profile)?.department ?? profile.profile

      for (const attempt of profile.active) {
        const key = attempt.runId ?? `${attempt.assignmentId}:${attempt.startedAt}`

        if (seen.has(key)) continue
        seen.add(key)

        const mission = missionMap.get(attempt.missionId)
        const assignment = mission?.assignments.find(a => a.id === attempt.assignmentId)

        runs.push({
          key,
          missionId: attempt.missionId,
          assignmentId: attempt.assignmentId,
          title: assignment?.title ?? `Assignment ${attempt.assignmentId.slice(0, 8)}`,
          department: assignment?.department ?? dept,
          missionTitle: mission?.title ?? 'Active mission',
          purpose: attempt.purpose,
          modelServed: attempt.modelServed ?? null,
          startedAt: attempt.startedAt
        })
      }
    }

    return runs
  }, [missions, runtime])

  const hasLiveRuns = liveRuns.length > 0

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), hasLiveRuns ? 1000 : 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [hasLiveRuns])

  const activeDirective =
    missions.find(m => m.status === 'in_progress') ??
    missions.find(m => !['completed', 'canceled'].includes(m.status)) ??
    null

  const spotlightMission =
    missions.find(m => !['completed', 'canceled'].includes(m.status)) ?? missions[0] ?? null

  const maxConcurrent = Math.max(1, runtime?.maxConcurrent ?? runtime?.settings?.maxConcurrent ?? 2)
  const concurrencyPct = Math.min(100, Math.round((summary.activeRunsCount / maxConcurrent) * 100))
  const totalCollectives = Math.max(1, summary.collectives.length)

  const readinessPct = Math.min(
    100,
    Math.round(((summary.activeAgents + summary.idleAgents) / totalCollectives) * 100)
  )

  const openMissionsCount = missions.filter(m => !['completed', 'canceled'].includes(m.status)).length
  const activeMissionsPct = missions.length > 0 ? Math.min(100, Math.round((openMissionsCount / missions.length) * 100)) : 0

  // A missing Kanban board view is not an outage while the worker is checking in.
  const boardOnly = !runtimeUnavailable && boardOnlyDown(overview, runtime)

  const isDegraded =
    runtimeUnavailable ||
    runtime?.status === 'unavailable' ||
    runtime?.status === 'stale' ||
    (!boardOnly && (Boolean(overview?.stale) || overview?.status === 'error' || overview?.status === 'disconnected'))

  const isHardOffline =
    runtimeUnavailable ||
    runtime?.status === 'unavailable' ||
    (!boardOnly && (overview?.status === 'error' || overview?.status === 'disconnected'))

  // Task-agent requests share the one inbox with approvals, reviews and blocked steps.
  const latestMissionUpdate = missions.reduce((latest, m) => (m.updatedAt > latest ? m.updatedAt : latest), '')
  const { overview: capabilities, reload: reloadCapabilities } = useCapabilities(latestMissionUpdate)
  const [decidingId, setDecidingId] = useState<string | null>(null)

  async function decideTaskAgent(runId: string, approve: boolean) {
    setDecidingId(runId)

    try {
      await sendCapabilityCommand({ action: 'decide', runId, approve })
    } finally {
      setDecidingId(null)
      reloadCapabilities()
    }
  }

  const waitingItems = useMemo(() => {
    const items: {
      id: string
      actionId?: string
      assignmentId?: string
      assignmentVersion?: number
      checklist?: string[]
      canQuickApprove: boolean
      canRetry?: boolean
      runId?: string
      reason?: string | null
      kind: 'approval' | 'review' | 'blocked' | 'task_agent'
      kindLabel: string
      title: string
      subtitle: string
      missionId: string
      meta: string
    }[] = []

    const pendingActions = (actionsInbox?.actions ?? []).filter(
      a => a.status === 'pending' && (nowMs === 0 || new Date(a.expires_at).getTime() > nowMs)
    )

    for (const action of pendingActions) {
      const actionType = action.action_type || 'clickup_kickoff'
      const connector = actionsInbox?.connectors?.find(c => c.actionType === actionType)
      const connectorEnabled = connector?.enabled ?? Boolean(actionsInbox?.enabled)
      const isHighRisk = actionType === 'invoice_draft' || actionType === 'contract_send'

      items.push({
        id: `action-${action.id}`,
        actionId: action.id,
        checklist: action.checklist,
        canQuickApprove: connectorEnabled && !isHighRisk,
        kind: 'approval',
        kindLabel: 'Approval',
        title: action.title,
        subtitle: action.destination || actionType.replaceAll('_', ' ') || 'External connector',
        missionId: action.mission_id,
        meta: nowMs > 0 ? formatCountdown(action.expires_at, nowMs) : 'Pending'
      })
    }

    for (const mission of missions) {
      if (mission.lifecycle !== 'active') continue

      for (const assignment of mission.assignments) {
        if (assignment.status !== 'submitted') continue

        items.push({
          id: `assign-${assignment.id}`,
          assignmentId: assignment.id,
          assignmentVersion: assignment.version,
          canQuickApprove: false,
          kind: 'review',
          kindLabel: 'Review',
          title: assignment.title,
          subtitle: `${mission.title} · ${assignment.department}`,
          missionId: mission.id,
          meta: 'Submitted'
        })
      }
    }

    for (const { mission, assignment, reason } of blockedSteps(missions)) {
      items.push({
        id: `blocked-${assignment.id}`,
        assignmentId: assignment.id,
        assignmentVersion: assignment.version,
        canQuickApprove: false,
        canRetry: assignment.status === 'blocked' && assignment.executionMode === 'worker',
        reason,
        kind: 'blocked',
        kindLabel: assignment.status === 'returned' ? 'Returned' : 'Blocked',
        title: assignment.title,
        subtitle: `${mission.title} · ${assignment.department}`,
        missionId: mission.id,
        meta: 'Needs a decision'
      })
    }

    for (const request of capabilities?.requests ?? []) {
      items.push({
        id: `task-agent-${request.id}`,
        runId: request.id,
        canQuickApprove: false,
        reason: request.instruction,
        kind: 'task_agent',
        kindLabel: 'Task agent',
        title: request.capabilityTitle,
        subtitle: request.missionTitle,
        missionId: request.missionId,
        meta: 'Asks to start'
      })
    }

    return items
  }, [actionsInbox, missions, nowMs, capabilities])

  async function quickApproveAction(item: (typeof waitingItems)[number]) {
    if (!item.actionId || approvingId) return
    setApprovingId(item.actionId)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      const result = await postWithConfirm(extra =>
        fetch('/api/mission-control/actions', {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            command: 'approve',
            missionId: item.missionId,
            actionId: item.actionId,
            title: item.title,
            checklist: item.checklist ?? [],
            ...extra
          })
        })
      )

      if (result.ok) {
        setSettledReceipt(`Approved · ${item.title}`)
        await refreshAll()
      }
    } finally {
      setApprovingId(null)
    }
  }

  const missionAudit7Days = useMemo(
    () => (nowMs > 0 ? computeMissionAudit7DayCounts(missions, nowMs) : [0, 0, 0, 0, 0, 0, 0]),
    [missions, nowMs]
  )

  const comparePeriods = useMemo(
    () => [
      {
        id: 'events',
        label: 'All Events',
        range: 'Last 7 days · Audit & board',
        values: summary.throughput.counts,
        days: summary.throughput.dayLabels
      },
      {
        id: 'missions',
        label: 'Missions',
        range: 'Last 7 days · Mission audit',
        values: missionAudit7Days,
        days: summary.throughput.dayLabels
      }
    ],
    [missionAudit7Days, summary.throughput.counts, summary.throughput.dayLabels]
  )

  const rings = useMemo(
    () => [
      {
        label: 'Integrity',
        value: summary.integrityPct,
        goal: 100,
        format: (v: number) => `${Math.round(v)}%`,
        color: 'var(--success)'
      },
      {
        label: 'Readiness',
        value: readinessPct,
        goal: 100,
        format: (v: number) => `${Math.round(v)}%`,
        color: 'var(--select)'
      },
      {
        label: 'Concurrency',
        value: summary.activeRunsCount,
        goal: maxConcurrent,
        format: (v: number) => `${Math.round(v)}`
      }
    ],
    [maxConcurrent, readinessPct, summary.activeRunsCount, summary.integrityPct]
  )

  const healthBars = [
    {
      label: 'Concurrency',
      valueLabel: `${summary.activeRunsCount}/${maxConcurrent} slots`,
      pct: concurrencyPct,
      tone: 'ok' as const
    },
    {
      label: 'Readiness',
      valueLabel: `${readinessPct}% collective`,
      pct: readinessPct,
      tone: 'accent' as const
    },
    {
      label: 'Active Missions',
      valueLabel: `${openMissionsCount} open`,
      pct: activeMissionsPct,
      tone: 'warn' as const
    }
  ]

  const inlineCounters = [
    { label: 'Queue', value: summary.queueCount },
    { label: 'Active Runs', value: summary.activeRunsCount },
    { label: 'Errors', value: summary.errorCount, warn: summary.errorCount > 0 },
    { label: 'Today', value: summary.todayCount },
    { label: 'Heartbeat', value: summary.uptimeLabel }
  ]

  const kpis = [
    {
      id: 'integrity',
      label: 'Integrity',
      value: `${summary.integrityPct}%`,
      sub: 'Accepted vs blocked',
      tone: 'ok',
      icon: ShieldCheck
    },
    {
      id: 'runs',
      label: 'Agent Runs',
      value: formatCompactNumber(summary.totalRuns),
      sub: 'Total collective runs',
      tone: 'accent',
      icon: Cpu
    },
    {
      id: 'events',
      label: 'Audit Events',
      value: formatCompactNumber(summary.totalEvents),
      sub: 'Mission trail entries',
      tone: 'info',
      icon: Activity
    },
    {
      id: 'tokens',
      label: 'Tokens In',
      value: formatCompactNumber(summary.tokensIn),
      sub: 'Prompt volume served',
      tone: 'warn',
      icon: Sparkles
    },
    {
      id: 'cache',
      label: 'Cache Hits',
      value: formatCompactNumber(summary.cacheHits),
      sub: 'Context tokens reused',
      tone: 'purple',
      icon: Zap
    }
  ]

  const jumpToMission = (missionId: string, tab: 'missions' | 'approvals' = 'missions') => {
    if (missionId) selectMission(missionId)
    onNavigate('tasks')
    window.setTimeout(
      () => window.dispatchEvent(new Event(tab === 'approvals' ? 'mc-open-approvals-tab' : 'mc-open-missions-tab')),
      40
    )
  }

  // The older queue: approvals with quick approve, reviews, blocked steps and task-agent requests. Blocked
  // steps and task agents are only listed here, so it stays; once the new Waiting on you queue answers, it
  // folds away under it.
  const legacyList =
    waitingItems.length === 0 ? (
      <div className='aos-ops-empty'>
        <EmptyState
          size='sm'
          variant='first-use'
          title='Nothing waiting on you'
          description='Approvals, results to review, blocked steps and task-agent requests all land here.'
        />
      </div>
    ) : (
      <div className='aos-ops-list'>
        {waitingItems.map(item => (
          <div key={item.id} className='aos-ops-item' style={{ cursor: 'default' }}>
            <span className='aos-ops-kind' data-kind={item.kind}>
              {item.kindLabel}
            </span>
            <div className='aos-ops-body'>
              <strong>{item.title}</strong>
              <span>{item.subtitle} · {item.meta}</span>
              {item.kind === 'blocked' && (
                <span className='aos-ops-reason'>{item.reason || 'No reason recorded. Open the mission to see the run.'}</span>
              )}
              {item.kind === 'task_agent' && item.reason && <span className='aos-ops-reason'>{item.reason}</span>}
            </div>
            <div className='aos-ops-right'>
              {item.kind === 'blocked' && item.canRetry && item.assignmentId && item.assignmentVersion && (
                <button
                  type='button'
                  className='mc-inline-approve-btn'
                  disabled={busy}
                  onClick={() =>
                    void submitMissionCommand({
                      action: 'retry',
                      missionId: item.missionId,
                      assignmentId: item.assignmentId,
                      expectedVersion: item.assignmentVersion,
                      note: item.reason
                        ? `Retried from Waiting on you after: ${item.reason}`.slice(0, 3000)
                        : 'Retried from Waiting on you.'
                    })
                  }
                >
                  {pendingCommand?.action === 'retry' && pendingCommand.assignmentId === item.assignmentId
                    ? 'Retrying…'
                    : 'Retry'}
                </button>
              )}
              {item.kind === 'task_agent' && item.runId && (
                <>
                  <button
                    type='button'
                    className='mc-inline-approve-btn'
                    disabled={decidingId === item.runId}
                    onClick={() => void decideTaskAgent(item.runId as string, true)}
                  >
                    Approve
                  </button>
                  <button
                    type='button'
                    className='mc-inline-open-btn'
                    disabled={decidingId === item.runId}
                    onClick={() => void decideTaskAgent(item.runId as string, false)}
                  >
                    Decline
                  </button>
                </>
              )}
              {item.canQuickApprove && (
                <button
                  type='button'
                  className='mc-inline-approve-btn'
                  disabled={approvingId === item.actionId}
                  onClick={() => void quickApproveAction(item)}
                >
                  {approvingId === item.actionId ? 'Approving…' : 'Approve'}
                </button>
              )}
              {item.kind === 'review' && item.assignmentId && item.assignmentVersion && (
                <button
                  type='button'
                  className='mc-inline-approve-btn'
                  disabled={busy}
                  onClick={() =>
                    void submitMissionCommand({
                      action: 'accept',
                      missionId: item.missionId,
                      assignmentId: item.assignmentId,
                      expectedVersion: item.assignmentVersion
                    })
                  }
                >
                  {pendingCommand?.action === 'accept' && pendingCommand.assignmentId === item.assignmentId
                    ? 'Accepting…'
                    : 'Accept'}
                </button>
              )}
              <button
                type='button'
                className='mc-inline-open-btn'
                onClick={() => jumpToMission(item.missionId, item.kind === 'approval' ? 'approvals' : 'missions')}
              >
                {item.kind === 'review' ? 'Review / return' : item.kind === 'blocked' ? 'Open / cancel' : 'Open'}
              </button>
            </div>
          </div>
        ))}
      </div>
    )

  return (
    <div className='aos-overview'>
      {isDegraded && (
        <div className='aos-alert-slot'>
          <AlertBanner
            variant={isHardOffline ? 'danger' : 'warning'}
            title={isHardOffline ? 'Hermes runtime or telemetry unavailable' : 'Hermes telemetry snapshot is stale'}
            action={{ label: 'Open Console', onClick: () => onNavigate('console') }}
          >
            {isHardOffline
              ? 'Live worker execution or board synchronization is currently degraded. Check runtime diagnostics or retry.'
              : 'Showing the most recent telemetry snapshot while the Hermes runtime sync catches up.'}
          </AlertBanner>
        </div>
      )}

      {/* Top Telemetry Hero */}
      <section className='aos-hero' aria-label='Hermes Orchestrator Telemetry'>
        <div className='aos-hero-radar'>
          <AgentRadar
            collectives={summary.collectives}
            activeCount={summary.activeAgents}
            onlineCount={summary.activeAgents + summary.idleAgents}
            totalCount={summary.collectives.length}
          />
        </div>

        <div className='aos-hero-main'>
          <div className='aos-hero-top'>
            <div>
              <h1 className='aos-hero-title'>Hermes Orchestrator</h1>
            </div>
            <div className='aos-hero-status-pill' data-state={isDegraded ? 'degraded' : 'live'}>
              <Radio size={13} aria-hidden='true' />
              <span>{runtimeUnavailable ? 'Runtime Degraded' : connection}</span>
            </div>
          </div>

          <button
            type='button'
            className='aos-directive-banner'
            onClick={() => onNavigate('tasks')}
            title='Open Execution Task Board'
          >
            <div className='aos-directive-copy'>
              <span className='aos-directive-tag'>CURRENT DIRECTIVE</span>
              <strong>
                {activeDirective ? activeDirective.title : 'No active directive — Launch or review tasks'}
              </strong>
              {activeDirective?.objective && <p>{activeDirective.objective}</p>}
            </div>
            <span className='aos-directive-cta'>
              Tasks <ArrowRight size={15} aria-hidden='true' />
            </span>
          </button>

          <div className='aos-health-bars'>
            {healthBars.map(bar => (
              <div key={bar.label} className='aos-health-bar'>
                <div className='aos-health-bar-head'>
                  <span>{bar.label}</span>
                  <strong>{bar.valueLabel}</strong>
                </div>
                <div
                  className='aos-health-track'
                  role='progressbar'
                  aria-valuenow={bar.pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={bar.label}
                >
                  <div className='aos-health-fill' data-tone={bar.tone} style={{ width: `${bar.pct}%` }} />
                </div>
              </div>
            ))}
          </div>

          <dl className='aos-inline-counters'>
            {inlineCounters.map(item => (
              <div key={item.label} className='aos-inline-counter' data-warn={item.warn ? 'true' : undefined}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <WaitingOnYouPanel onOpenMission={jumpToMission} />

      {/* 2-Column Operational Strip: Waiting on you + Live runs */}
      <section className='aos-ops-strip' aria-label='Operational queue and live runs'>
        <article className='aos-card' id='mc-inbox'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>{queueLive ? 'Also needs you' : 'Needs you'}</span>
              <h2>{queueLive ? 'Approvals and blocked steps' : 'Waiting on you'}</h2>
            </div>
            <button type='button' className='aos-link-btn' onClick={() => onNavigate('tasks')}>
              {waitingItems.length} pending <ArrowRight size={13} aria-hidden='true' />
            </button>
          </header>

          {queueLive ? (
            <details className='mc-ao-legacy'>
              <summary>Show approvals, reviews, blocked steps and task-agent requests ({waitingItems.length})</summary>
              {legacyList}
            </details>
          ) : (
            legacyList
          )}
          {settledReceipt && (
            <div className='mc-settled-receipt' role='status'>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Check size={14} aria-hidden='true' />
                {settledReceipt}
              </span>
              <button
                type='button'
                className='mc-inline-open-btn'
                onClick={() => setSettledReceipt(null)}
              >
                Dismiss
              </button>
            </div>
          )}
        </article>

        <article className='aos-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>Hermes workers</span>
              <h2>Live runs</h2>
            </div>
            <div className='mc-live-filter-pills' role='group' aria-label='Filter live runs'>
              <button type='button' aria-pressed={liveFilter === 'all'} onClick={() => setLiveFilter('all')}>
                All {liveRuns.length}
              </button>
              <button type='button' aria-pressed={liveFilter === 'running'} onClick={() => setLiveFilter('running')}>
                Running {liveRuns.length}
              </button>
              <button type='button' aria-pressed={liveFilter === 'needs_you'} onClick={() => setLiveFilter('needs_you')}>
                Needs you {waitingItems.length}
              </button>
            </div>
          </header>

          {liveFilter === 'needs_you' ? (
            waitingItems.length === 0 ? (
              <div className='aos-ops-empty'>
                <EmptyState size='sm' variant='first-use' title='No runs waiting on you' description='All approvals and reviews are clear.' />
              </div>
            ) : (
              <div className='aos-ops-list'>
                {waitingItems.map(item => (
                  <button
                    key={item.id}
                    type='button'
                    className='aos-ops-item'
                    onClick={() => jumpToMission(item.missionId, item.kind === 'approval' ? 'approvals' : 'missions')}
                  >
                    <span className='aos-ops-kind' data-kind={item.kind}>{item.kindLabel}</span>
                    <div className='aos-ops-body'>
                      <strong>{item.title}</strong>
                      <span>{item.subtitle}</span>
                    </div>
                    <div className='aos-ops-right'>
                      <span className='aos-ops-due'>{item.meta}</span>
                      <ArrowRight size={14} aria-hidden='true' />
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : liveRuns.length === 0 ? (
            <div className='aos-ops-empty'>
              <EmptyState
                size='sm'
                variant='first-use'
                title='No live worker runs'
                description='Active Hermes runtime attempts will display here with a live elapsed timer.'
                primaryAction={{ label: 'Open Tasks', onClick: () => onNavigate('tasks') }}
              />
            </div>
          ) : (
            <div className='aos-ops-list'>
              {liveRuns.map(run => (
                <button
                  key={run.key}
                  type='button'
                  className='aos-ops-item'
                  onClick={() => jumpToMission(run.missionId, 'missions')}
                >
                  <span className='aos-ops-kind' data-kind='running'>
                    <Loader2 size={11} className='mc-spin' aria-hidden='true' />
                    {run.purpose}
                  </span>
                  <div className='aos-ops-body'>
                    <strong>{run.title}</strong>
                    <span>
                      {run.department} · {run.missionTitle}
                      {run.modelServed ? ` · ${run.modelServed}` : ''}
                    </span>
                  </div>
                  <div className='aos-ops-right'>
                    <span className='aos-ops-timer' title={`Started ${relativeTimeShort(run.startedAt, nowMs)}`}>
                      <Clock size={11} aria-hidden='true' />
                      {formatElapsed(run.startedAt, nowMs)}
                    </span>
                    <ArrowRight size={14} aria-hidden='true' />
                  </div>
                </button>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className='mc-ao-strip' aria-label='Event inbox and outbox'>
        <InboxPanel refreshKey={alwaysOnRefreshKey} onOpenMission={missionId => jumpToMission(missionId)} />
        <OutboxPanel refreshKey={alwaysOnRefreshKey} />
      </section>

      <MoneyStrip onNavigate={onNavigate} />

      {spotlightMission && (
        <section className='mc-overview-spotlight' aria-label='Active Mission Spotlight'>
          <header className='aos-card-head'>
            <div>
              <h2>Active Mission Spotlight</h2>
            </div>
            <button
              type='button'
              className='aos-link-btn'
              onClick={() => {
                selectMission(spotlightMission.id)
                onNavigate('tasks')
                window.setTimeout(() => window.dispatchEvent(new Event('mc-open-missions-tab')), 40)
              }}
            >
              Open mission <ArrowRight size={13} aria-hidden='true' />
            </button>
          </header>
          <MissionGoalRunCard
            mission={spotlightMission}
            onSelectAssignment={() => {
              selectMission(spotlightMission.id)
              onNavigate('tasks')
              window.setTimeout(() => window.dispatchEvent(new Event('mc-open-missions-tab')), 40)
            }}
          />
        </section>
      )}

      {/* UI Stacks Telemetry Grid: RingStats + CompareBars */}
      <section className='aos-telemetry-grid' aria-label='System health and throughput telemetry'>
        <div className='aos-telemetry-slot'>
          <RingStats
            title='Orchestrator Health'
            description={`${summary.activeAgents} active · ${summary.idleAgents} idle · ${maxConcurrent} max slots`}
            rings={rings}
            className='aos-uistacks-card'
          />
        </div>

        <div className='aos-telemetry-slot'>
          <CompareBars
            title='7-Day Throughput'
            labels={summary.throughput.dayLabels}
            periods={comparePeriods}
            format={v => Math.round(v).toLocaleString('en-US')}
            describe={({ count, length }) =>
              summary.throughput.mostActiveCount > 0
                ? `${count} of ${length} days · Peak ${summary.throughput.mostActiveDay} (${summary.throughput.mostActiveCount})`
                : `${count} of ${length} days · No activity yet`
            }
            statLabels={['Biggest day', 'Daily average']}
          />
        </div>
      </section>

      {/* 5 Luminous Semantic Top-Border KPI Cards */}
      <section className='aos-kpi-grid' aria-label='System KPIs'>
        {kpis.map(kpi => {
          const Icon = kpi.icon

          return (
            <article key={kpi.id} className='aos-kpi-card' data-tone={kpi.tone}>
              <div className='aos-kpi-head'>
                <span>{kpi.label}</span>
                <Icon size={15} aria-hidden='true' />
              </div>
              <strong className='aos-kpi-value'>{kpi.value}</strong>
              <small className='aos-kpi-sub'>{kpi.sub}</small>
            </article>
          )
        })}
      </section>

      {/* Bottom 2-Column Split: Throughput & Live Activity */}
      <section className='aos-split-grid'>
        <article className='aos-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>Throughput</span>
              <h2>7-Day Execution Curve</h2>
            </div>
            <div className='aos-peak-pill'>
              <Layers size={13} aria-hidden='true' />
              <span>
                {summary.throughput.mostActiveCount > 0 ? (
                  <>
                    Peak: <b>{summary.throughput.mostActiveDay}</b> ({summary.throughput.mostActiveCount})
                  </>
                ) : (
                  'No activity yet'
                )}
              </span>
            </div>
          </header>
          <div className='aos-chart-box'>
            <SplineTrendChart series={summary.throughput.counts} labels={summary.throughput.dayLabels} />
          </div>
        </article>

        <article className='aos-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>Activity</span>
              <h2>Live Execution Feed</h2>
            </div>
            <button type='button' className='aos-link-btn' onClick={() => onNavigate('tasks')}>
              Open Board <ArrowRight size={13} aria-hidden='true' />
            </button>
          </header>

          <div className='aos-feed-list' role='log' aria-label='Recent agent activity'>
            {summary.recentActivity.length === 0 ? (
              <div className='aos-empty-state'>No recent execution events recorded.</div>
            ) : (
              summary.recentActivity.map(item => (
                <div key={item.id} className='aos-feed-item'>
                  <span className='aos-agent-badge'>{item.agentLabel.slice(0, 2).toUpperCase()}</span>
                  <div className='aos-feed-body'>
                    <div className='aos-feed-top'>
                      <strong>{item.agentLabel}</strong>
                      <span className='aos-status-pill' data-status={item.status}>
                        {item.status}
                      </span>
                    </div>
                    <p>{item.summary}</p>
                  </div>
                  <time className='aos-feed-time' dateTime={item.at}>
                    {relativeTimeShort(item.at)}
                  </time>
                </div>
              ))
            )}
          </div>
        </article>
      </section>
    </div>
  )
}
