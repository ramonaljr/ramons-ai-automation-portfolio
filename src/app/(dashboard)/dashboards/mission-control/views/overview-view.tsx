'use client'

import { useEffect, useMemo, useState } from 'react'

import {
  Activity,
  ArrowRight,
  Clock,
  Cpu,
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
import { blockedOpenMissions, missionAssignees } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { AgentRadar } from '../components/agent-radar'
import { InboxPanel } from '../components/inbox-panel'
import { MissionGoalRunCard } from '../components/mission-goal-run-card'
import { MoneyStrip } from '../components/money-strip'
import { OutboxPanel } from '../components/outbox-panel'
import { postWithConfirm } from '../components/confirm-code'
import { useMergedWaitingItems, WaitingOnYouPanel } from '../components/waiting-on-you'
import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import { boardOnlyDown } from '@/lib/mission-control/connection'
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
    roster,
    selectMission,
    refreshAll
  } = useMissionControl()

  const [nowMs, setNowMs] = useState<number>(0)
  const [liveFilter, setLiveFilter] = useState<'all' | 'running' | 'needs_you'>('all')
  const [approvingId, setApprovingId] = useState<string | null>(null)

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])
  const { items: waitingItems, reload: reloadWaiting } = useMergedWaitingItems(nowMs)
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
  const nonCanceledMissionsCount = missions.filter(m => m.status !== 'canceled' && m.lifecycle !== 'canceled').length

  const activeMissionsPct =
    nonCanceledMissionsCount > 0 ? Math.min(100, Math.round((openMissionsCount / nonCanceledMissionsCount) * 100)) : 0

  const blockedCount = blockedOpenMissions(missions).length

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

  async function quickApproveAction(action: ExtendedMissionAction) {
    if (approvingId) return
    setApprovingId(action.id)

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
            missionId: action.mission_id,
            actionId: action.id,
            title: action.title,
            checklist: action.checklist ?? [],
            ...extra
          })
        })
      )

      if (result.ok) {
        await refreshAll()
        await reloadWaiting()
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

  const focusWaitingPanel = () => {
    const el = document.getElementById('mc-waiting')

    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.focus({ preventScroll: true })
  }

  const jumpToMission = (missionId: string, tab: 'missions' | 'approvals' = 'missions') => {
    if (missionId) selectMission(missionId)
    onNavigate('tasks')
    window.setTimeout(
      () => window.dispatchEvent(new Event(tab === 'approvals' ? 'mc-open-approvals-tab' : 'mc-open-missions-tab')),
      40
    )
  }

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
            <div
              className='aos-hero-status-pill'
              data-state={isDegraded ? 'degraded' : blockedCount > 0 ? 'attention' : 'live'}
            >
              <Radio size={13} aria-hidden='true' />
              <span>
                {runtimeUnavailable
                  ? 'Runtime Degraded'
                  : isDegraded
                    ? connection
                    : blockedCount > 0
                      ? `${blockedCount} mission${blockedCount === 1 ? '' : 's'} blocked · ${connection}`
                      : connection}
              </span>
            </div>
          </div>

          <button
            type='button'
            className='aos-directive-banner'
            onClick={() => {
              if (activeDirective) jumpToMission(activeDirective.id, 'missions')
              else onNavigate('tasks')
            }}
            title={activeDirective ? `Open ${activeDirective.title} in Missions & DAG` : 'Open Execution Task Board'}
          >
            <div className='aos-directive-copy'>
              <span className='aos-directive-tag'>CURRENT DIRECTIVE</span>
              <strong>
                {activeDirective ? activeDirective.title : 'No active directive — Launch or review tasks'}
              </strong>
              {activeDirective?.objective && <p>{activeDirective.objective}</p>}
            </div>
            <span className='aos-directive-cta'>
              {activeDirective ? 'Open mission' : 'Tasks'} <ArrowRight size={15} aria-hidden='true' />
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
                <dd>
                  {item.label === 'Errors' ? (
                    <button
                      type='button'
                      className='aos-inline-counter-btn'
                      onClick={focusWaitingPanel}
                      title='Jump to Waiting on you'
                    >
                      {item.value}
                    </button>
                  ) : (
                    item.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 2-Column Operational Strip: Unified Waiting on you + Live runs */}
      <section className='aos-ops-strip' aria-label='Operational queue and live runs'>
        <WaitingOnYouPanel
          onOpenMission={jumpToMission}
          onQuickApproveAction={quickApproveAction}
          approvingActionId={approvingId}
        />

        <article className='aos-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>Hermes workers</span>
              <h2>Live runs</h2>
            </div>
            <div className='mc-live-filter-pills' role='group' aria-label='Filter live runs'>
              <button type='button' aria-pressed={liveFilter === 'all'} onClick={() => setLiveFilter('all')}>
                All {liveRuns.length + waitingItems.length}
              </button>
              <button type='button' aria-pressed={liveFilter === 'running'} onClick={() => setLiveFilter('running')}>
                Running {liveRuns.length}
              </button>
              <button type='button' aria-pressed={liveFilter === 'needs_you'} onClick={() => setLiveFilter('needs_you')}>
                Needs you {waitingItems.length}
              </button>
            </div>
          </header>

          {(() => {
            const showRunning = liveFilter === 'all' || liveFilter === 'running'
            const showNeedsYou = liveFilter === 'all' || liveFilter === 'needs_you'
            const visibleRunning = showRunning ? liveRuns : []
            const visibleNeedsYou = showNeedsYou ? waitingItems : []

            if (visibleRunning.length === 0 && visibleNeedsYou.length === 0) {
              return (
                <div className='aos-ops-empty'>
                  <EmptyState
                    size='sm'
                    variant='first-use'
                    title={liveFilter === 'needs_you' ? 'No runs waiting on you' : 'No live worker runs'}
                    description={
                      liveFilter === 'needs_you'
                        ? 'All approvals, reviews, questions and blockers are clear.'
                        : 'Active Hermes runtime attempts will display here with a live elapsed timer.'
                    }
                    primaryAction={
                      liveFilter === 'needs_you'
                        ? undefined
                        : { label: 'Open Tasks', onClick: () => onNavigate('tasks') }
                    }
                  />
                </div>
              )
            }

            return (
              <div className='aos-ops-list'>
                {visibleRunning.map(run => (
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
                {visibleNeedsYou.map(item => {
                  const kindAttr =
                    item.kind === 'action' ? 'approval' : item.kind === 'spawn' ? 'task_agent' : item.kind

                  const kindLabel =
                    item.kind === 'blocked' && item.isReturned
                      ? 'Returned'
                      : item.kind === 'action'
                        ? 'Approval'
                        : item.kind === 'spawn'
                          ? 'Task agent'
                          : item.kind === 'question'
                            ? 'Question'
                            : item.kind === 'blocked'
                              ? 'Blocked'
                              : 'Review'

                  return (
                    <button
                      key={item.key}
                      type='button'
                      className='aos-ops-item'
                      onClick={() => {
                        if (item.kind === 'question' || !item.missionId) {
                          focusWaitingPanel()
                        } else {
                          jumpToMission(item.missionId, item.kind === 'action' ? 'approvals' : 'missions')
                        }
                      }}
                    >
                      <span className='aos-ops-kind' data-kind={kindAttr}>
                        {kindLabel}
                      </span>
                      <div className='aos-ops-body'>
                        <strong>{item.title || item.question || 'Needs you'}</strong>
                        <span>
                          {[item.missionTitle, item.assignee ? `@${item.assignee}` : null]
                            .filter(Boolean)
                            .join(' · ') || item.context || ''}
                        </span>
                      </div>
                      <div className='aos-ops-right'>
                        <span className='aos-ops-due'>
                          {item.expiresAt && nowMs > 0 ? formatCountdown(item.expiresAt, nowMs) : 'Needs you'}
                        </span>
                        <ArrowRight size={14} aria-hidden='true' />
                      </div>
                    </button>
                  )
                })}
              </div>
            )
          })()}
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

      {/* Live Activity Feed */}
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
    </div>
  )
}
