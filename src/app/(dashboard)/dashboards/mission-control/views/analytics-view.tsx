'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ArrowRight, RefreshCw } from 'lucide-react'

import {
  manilaToday,
  pipelineCounts,
  scorecardTotals
} from '@/lib/client-desk/pipeline'
import { computeAgentOsSummary, formatCompactNumber } from '@/lib/mission-control/agentos-metrics'
import { isOpenMission } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { usePipelineSnapshot } from '../components/use-pipeline'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'

import './track-system.css'

type WindowDays = 7 | 14

type PerformanceRisk = {
  id: string
  title: string
  assignment: string
  task: string
  assignee: string
  status: string
  due_at: string | null
  deadline: string | null
}

type PerformanceData = {
  completed: number
  overdue: number
  missed: number
  meanHours: number | null
  manual: number
  rework: number
  attempts: number
  priced: number
  cost: number | null
  tokens: number | null
  risks: PerformanceRisk[]
}

const MS_PER_DAY = 86_400_000

function shiftDateKey(dayKey: string, offsetDays: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) + offsetDays * MS_PER_DAY).toISOString().slice(0, 10)
}

function shortDayLabel(dayKey: string, days: WindowDays): string {
  const date = new Date(Date.parse(`${dayKey}T00:00:00Z`))

  if (days === 7) {
    return date.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })
  }

  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`
}

export function AnalyticsView({ overview, onNavigate, onOpenWorkflow }: McViewProps) {
  const { missionsData, runtime, roster, refreshAll } = useMissionControl()
  const pipeline = usePipelineSnapshot()
  const [windowDays, setWindowDays] = useState<WindowDays>(7)
  const [perf, setPerf] = useState<PerformanceData | null>(null)
  const [perfLoading, setPerfLoading] = useState(true)
  const [perfError, setPerfError] = useState('')
  const [nowMs, setNowMs] = useState(0)

  const loadPerformance = useCallback(async () => {
    setPerfLoading(true)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) throw new Error('Sign in to view performance metrics.')

      const response = await fetch('/api/mission-control/performance', {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token }
      })

      const data = await response.json().catch(() => null)

      if (!response.ok || !data) {
        throw new Error(data?.error || 'Operating metrics are unavailable.')
      }

      setPerf(data as PerformanceData)
      setPerfError('')
    } catch (cause) {
      setPerfError(cause instanceof Error ? cause.message : 'Operating metrics are unavailable.')
    } finally {
      setPerfLoading(false)
    }
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)

    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state updates after fetch resolves
    void loadPerformance()

    return () => window.clearTimeout(initial)
  }, [loadPerformance])

  const agentSummary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const missionCounts = useMemo(() => {
    let open = 0
    let done = 0
    let returned = 0
    let blocked = 0

    for (const mission of missions) {
      if (isOpenMission(mission)) open += 1
      if (mission.status === 'completed') done += 1

      for (const assignment of mission.assignments) {
        if (assignment.status === 'returned') returned += 1
        if (assignment.status === 'blocked') blocked += 1
      }
    }

    return { open, done, returned, blocked }
  }, [missions])

  const activitySeries = useMemo(() => {
    const baseMs = nowMs > 0 ? nowMs : 0

    if (baseMs === 0) return { days: [] as { key: string; label: string; count: number }[], total: 0, max: 1 }

    const todayKey = new Date(baseMs).toISOString().slice(0, 10)
    const keys: string[] = []

    for (let offset = windowDays - 1; offset >= 0; offset--) {
      keys.push(shiftDateKey(todayKey, -offset))
    }

    const indexByKey = new Map(keys.map((key, idx) => [key, idx]))
    const counts = keys.map(() => 0)

    for (const mission of missions) {
      for (const event of mission.audit) {
        const ms = Date.parse(event.createdAt)

        if (!Number.isFinite(ms)) continue
        const key = new Date(ms).toISOString().slice(0, 10)
        const idx = indexByKey.get(key)

        if (idx !== undefined) counts[idx] += 1
      }
    }

    const max = Math.max(1, ...counts)
    const total = counts.reduce((sum, n) => sum + n, 0)

    return {
      days: keys.map((key, idx) => ({ key, label: shortDayLabel(key, windowDays), count: counts[idx] })),
      total,
      max
    }
  }, [missions, nowMs, windowDays])

  const stages = useMemo(() => pipelineCounts(pipeline.snapshot?.outreach ?? []), [pipeline.snapshot])

  const maxStageCount = useMemo(() => Math.max(1, ...stages.map(s => s.count)), [stages])

  const windowScorecard = useMemo(() => {
    const today = manilaToday()
    const startKey = shiftDateKey(today, -(windowDays - 1))
    const rows = (pipeline.snapshot?.scorecard ?? []).filter(day => day.day >= startKey && day.day <= today)

    return scorecardTotals(rows)
  }, [pipeline.snapshot, windowDays])

  const maxAgentRuns = useMemo(
    () => Math.max(1, ...agentSummary.collectives.map(agent => agent.totalRuns)),
    [agentSummary.collectives]
  )

  const handleRefresh = useCallback(() => {
    void Promise.allSettled([loadPerformance(), pipeline.refresh(), refreshAll()])
  }, [loadPerformance, pipeline, refreshAll])

  const meanCycle = perf && perf.meanHours !== null && perf.meanHours !== undefined ? `${perf.meanHours}h` : 'N/A'
  const costLabel = perf && perf.cost !== null && perf.cost !== undefined ? `$${Number(perf.cost).toFixed(4)}` : '$0'

  return (
    <section className='mc-v2-page' aria-label='Analytics'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Track</span>
          <h1>Analytics</h1>
          <p>Live mission velocity, agent performance, and sales pipeline metrics.</p>
        </div>

        <div className='mc-ts-actions'>
          <div className='mc-v2-tabs' role='tablist' aria-label='Reporting window'>
            <button
              type='button'
              role='tab'
              className='mc-v2-tab'
              aria-selected={windowDays === 7}
              onClick={() => setWindowDays(7)}
            >
              7d
            </button>
            <button
              type='button'
              role='tab'
              className='mc-v2-tab'
              aria-selected={windowDays === 14}
              onClick={() => setWindowDays(14)}
            >
              14d
            </button>
          </div>
          <button type='button' className='mc-v2-btn' disabled={perfLoading} onClick={handleRefresh}>
            <RefreshCw size={14} className={perfLoading ? 'mc-v2-spin' : undefined} aria-hidden='true' />
            Refresh
          </button>
        </div>
      </header>

      {perfError && (
        <div className='mc-ts-banner is-warn' role='status'>
          <span>{perfError}</span>
        </div>
      )}

      <div className='mc-v2-kpi-grid'>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Open missions</span>
          <strong className='mc-v2-kpi-value'>{missionCounts.open}</strong>
          <span className='mc-v2-kpi-meta'>{perf?.overdue ?? 0} overdue</span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Completed missions</span>
          <strong className='mc-v2-kpi-value'>{perf ? perf.completed : missionCounts.done}</strong>
          <span className='mc-v2-kpi-meta'>{perf?.missed ?? 0} missed deadline</span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Returned / blocked</span>
          <strong className='mc-v2-kpi-value'>{missionCounts.returned + missionCounts.blocked}</strong>
          <span className='mc-v2-kpi-meta'>
            {missionCounts.returned} returned · {missionCounts.blocked} blocked
          </span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Mean cycle time</span>
          <strong className='mc-v2-kpi-value'>{meanCycle}</strong>
          <span className='mc-v2-kpi-meta'>
            {perf?.tokens ? `${formatCompactNumber(Number(perf.tokens))} tokens` : '0 tokens'} · {costLabel}
          </span>
        </div>
      </div>

      <div className='mc-v2-grid-2'>
        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Mission audit activity ({windowDays}d)</h2>
              <p className='mc-v2-note'>
                {activitySeries.total} recorded mission events across the last {windowDays} days.
              </p>
            </div>
            <span className='mc-v2-pill'>{agentSummary.integrityPct}% integrity</span>
          </div>

          {activitySeries.days.length === 0 ? (
            <p className='mc-v2-note'>Loading activity window...</p>
          ) : (
            <div
              className='mc-ts-bar-chart'
              style={{ gridTemplateColumns: `repeat(${windowDays}, minmax(0, 1fr))` }}
              role='img'
              aria-label={`Mission events over the last ${windowDays} days`}
            >
              {activitySeries.days.map(day => {
                const heightPct = day.count > 0 ? Math.max(8, Math.round((day.count / activitySeries.max) * 100)) : 4

                return (
                  <div key={day.key} className='mc-ts-bar-col' title={`${day.key}: ${day.count} events`}>
                    <span className='mc-ts-bar-val'>{day.count > 0 ? day.count : ''}</span>
                    <div className='mc-ts-bar-track'>
                      <div
                        className='mc-ts-bar-fill'
                        style={{
                          height: `${heightPct}%`,
                          opacity: day.count > 0 ? 1 : 0.25
                        }}
                      />
                    </div>
                    <span className='mc-ts-bar-lbl'>{day.label}</span>
                  </div>
                )
              })}
            </div>
          )}

          <div className='mc-ts-stat-strip'>
            <div className='mc-ts-score-cell'>
              <span>Attempts</span>
              <strong>{perf?.attempts ?? agentSummary.totalRuns}</strong>
            </div>
            <div className='mc-ts-score-cell'>
              <span>Manual steps</span>
              <strong>{perf?.manual ?? 0}</strong>
            </div>
            <div className='mc-ts-score-cell'>
              <span>Rework</span>
              <strong>{perf?.rework ?? 0}</strong>
            </div>
            <div className='mc-ts-score-cell'>
              <span>Priced runs</span>
              <strong>{perf?.priced ?? 0}</strong>
            </div>
          </div>
        </article>

        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Agent breakdown</h2>
              <p className='mc-v2-note'>
                {agentSummary.activeAgents} active · {agentSummary.idleAgents} idle · {agentSummary.dormantAgents}{' '}
                dormant
              </p>
            </div>
            <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('agents')}>
              Agents
            </button>
          </div>

          {agentSummary.collectives.length === 0 ? (
            <p className='mc-v2-note'>No agent activity reported yet.</p>
          ) : (
            <div className='mc-ts-meter-list'>
              {agentSummary.collectives.map(agent => {
                const widthPct = agent.totalRuns > 0 ? Math.max(6, Math.round((agent.totalRuns / maxAgentRuns) * 100)) : 2
                const successLabel = agent.resolvedRuns > 0 ? `${agent.successPct}% ok` : 'No finished'

                return (
                  <div key={agent.id} className='mc-ts-meter-row'>
                    <div className='mc-ts-meter-head'>
                      <strong>
                        {agent.name}{' '}
                        <span className='mc-v2-note'>({agent.department})</span>
                      </strong>
                      <span className='mc-ts-meter-meta'>
                        <span>{agent.totalRuns} runs</span>
                        <span>{successLabel}</span>
                      </span>
                    </div>
                    <div className='mc-ts-meter-track'>
                      <div
                        className='mc-ts-meter-fill'
                        data-tone={agent.status === 'active' ? 'ok' : agent.status === 'idle' ? undefined : 'warn'}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </article>
      </div>

      <article className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>Pipeline funnel &amp; {windowDays}d scorecard</h2>
            <p className='mc-v2-note'>Live outreach stages and scorecard totals synced from Client Desk.</p>
          </div>
          <button
            type='button'
            className='mc-v2-btn is-primary is-sm'
            onClick={() => onNavigate('pipeline', { pipelineTab: 'pipeline' })}
          >
            Open Pipeline
            <ArrowRight size={14} aria-hidden='true' />
          </button>
        </div>

        {pipeline.error ? (
          <p className='mc-v2-note'>{pipeline.error}</p>
        ) : (
          <>
            <div className='mc-ts-score-grid'>
              <div className='mc-ts-score-cell'>
                <span>Outreach sent ({windowDays}d)</span>
                <strong>{windowScorecard.outreachSent}</strong>
              </div>
              <div className='mc-ts-score-cell'>
                <span>Replies ({windowDays}d)</span>
                <strong>{windowScorecard.replies}</strong>
              </div>
              <div className='mc-ts-score-cell'>
                <span>Calls booked ({windowDays}d)</span>
                <strong>{windowScorecard.callsBooked}</strong>
              </div>
              <div className='mc-ts-score-cell'>
                <span>Proposals ({windowDays}d)</span>
                <strong>{windowScorecard.proposalsSent}</strong>
              </div>
              <div className='mc-ts-score-cell'>
                <span>Upwork bids ({windowDays}d)</span>
                <strong>{windowScorecard.upworkProposals}</strong>
              </div>
            </div>

            <div className='mc-ts-meter-list'>
              {stages.map(stage => {
                const widthPct = stage.count > 0 ? Math.max(6, Math.round((stage.count / maxStageCount) * 100)) : 2

                return (
                  <button
                    key={stage.stage}
                    type='button'
                    className='mc-ts-meter-row'
                    onClick={() => onNavigate('pipeline', { pipelineTab: 'pipeline' })}
                  >
                    <div className='mc-ts-meter-head'>
                      <strong>{stage.label}</strong>
                      <span className='mc-ts-meter-meta'>{stage.count}</span>
                    </div>
                    <div className='mc-ts-meter-track'>
                      <div
                        className='mc-ts-meter-fill'
                        data-tone={stage.stage === 'won' ? 'ok' : undefined}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </button>
                )
              })}
            </div>
          </>
        )}
      </article>

      {perf && perf.risks.length > 0 && (
        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>At-risk steps</h2>
              <p className='mc-v2-note'>Overdue, blocked, or returned assignments requiring attention.</p>
            </div>
            <span className='mc-v2-pill' data-tone='wait'>
              {perf.risks.length}
            </span>
          </div>

          <div className='mc-v2-table-wrap'>
            <table className='mc-v2-table'>
              <thead>
                <tr>
                  <th>Mission</th>
                  <th>Step</th>
                  <th>Assignee</th>
                  <th>Status</th>
                  <th>Deadline</th>
                </tr>
              </thead>
              <tbody>
                {perf.risks.map(risk => (
                  <tr key={risk.assignment}>
                    <td>
                      <button
                        type='button'
                        className='mc-ts-link-btn'
                        onClick={() => onOpenWorkflow(risk.id)}
                      >
                        {risk.title}
                      </button>
                    </td>
                    <td>{risk.task}</td>
                    <td className='mc-ts-mono'>{risk.assignee}</td>
                    <td>
                      <span
                        className='mc-v2-pill'
                        data-tone={risk.status === 'blocked' ? 'bad' : risk.status === 'returned' ? 'wait' : undefined}
                      >
                        {risk.status}
                      </span>
                    </td>
                    <td>{risk.deadline ? formatStamp(risk.deadline) : 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </section>
  )
}
