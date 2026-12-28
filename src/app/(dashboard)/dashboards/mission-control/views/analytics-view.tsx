'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { ArrowRight, RefreshCw } from 'lucide-react'

import { CompareBars } from '@/components/ui/compare-bars'
import { DonutChart, type DonutSlice } from '@/components/ui/donut-chart'
import { RingStats } from '@/components/ui/ring-stats'
import { StatusIcon, type WorkflowStatus } from '@/components/ui/status-icon'
import {
  manilaToday,
  pipelineCounts,
  scorecardTotals
} from '@/lib/client-desk/pipeline'
import { computeAgentOsSummary, formatCompactNumber } from '@/lib/mission-control/agentos-metrics'
import { isOpenMission, type Mission } from '@/lib/mission-control/missions'
import { parseRuns, runDurationSeconds, runTotals, type RunRow, type RunTotals } from '@/lib/mission-control/runs'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { SubscriptionsPanel } from '../components/subscriptions-panel'
import { McPillTabs, McSearchField } from '../components/tokari-ui'
import { usePipelineSnapshot } from '../components/use-pipeline'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'

import './track-system.css'

type AnalyticsTab = 'overview' | 'runs' | 'spend'

const ANALYTICS_TABS: readonly AnalyticsTab[] = ['overview', 'runs', 'spend']

function isAnalyticsTab(value: string): value is AnalyticsTab {
  return (ANALYTICS_TABS as readonly string[]).includes(value)
}

type WindowDays = 7 | 14
type RunStatusFilter = 'all' | 'active' | 'submitted' | 'blocked' | 'expired' | 'superseded'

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
const noSubscribe = () => () => {}

function shiftDateKey(dayKey: string, offsetDays: number): string {
  return new Date(Date.parse(`${dayKey}T00:00:00Z`) + offsetDays * MS_PER_DAY).toISOString().slice(0, 10)
}

function shortDayLabel(dayKey: string, days: WindowDays): string {
  const date = new Date(Date.parse(`${dayKey}T00:00:00Z`))

  if (days === 7) {
    return date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
  }

  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`
}

function longDayLabel(dayKey: string): string {
  const date = new Date(Date.parse(`${dayKey}T00:00:00Z`))

  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—'
  if (seconds < 60) return `${seconds}s`
  const mins = Math.floor(seconds / 60)
  const rem = seconds % 60

  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`
}

function runStatusIcon(status: RunRow['status']): WorkflowStatus {
  switch (status) {
    case 'submitted':
      return 'done'
    case 'running':
      return 'in-progress'
    case 'leased':
      return 'ready'
    case 'blocked':
      return 'blocked'
    case 'expired':
    case 'superseded':
      return 'canceled'
    default:
      return 'todo'
  }
}

function runStatusTone(status: RunRow['status']): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  switch (status) {
    case 'submitted':
      return 'good'
    case 'running':
    case 'leased':
      return 'accent'
    case 'blocked':
      return 'bad'
    case 'expired':
      return 'wait'
    default:
      return undefined
  }
}

function buildComparisonSeries(missions: Mission[], nowMs: number, windowDays: WindowDays) {
  const todayKey = new Date(nowMs).toISOString().slice(0, 10)
  const currentKeys: string[] = []
  const previousKeys: string[] = []

  for (let offset = windowDays - 1; offset >= 0; offset--) {
    currentKeys.push(shiftDateKey(todayKey, -offset))
    previousKeys.push(shiftDateKey(todayKey, -(offset + windowDays)))
  }

  const curIndex = new Map(currentKeys.map((key, idx) => [key, idx]))
  const prevIndex = new Map(previousKeys.map((key, idx) => [key, idx]))
  const curCounts = currentKeys.map(() => 0)
  const prevCounts = previousKeys.map(() => 0)

  for (const mission of missions) {
    for (const event of mission.audit) {
      const ms = Date.parse(event.createdAt)

      if (!Number.isFinite(ms)) continue
      const key = new Date(ms).toISOString().slice(0, 10)
      const ci = curIndex.get(key)

      if (ci !== undefined) curCounts[ci] += 1
      const pi = prevIndex.get(key)

      if (pi !== undefined) prevCounts[pi] += 1
    }
  }

  return {
    labels: currentKeys.map(key => shortDayLabel(key, windowDays)),
    currentDays: currentKeys.map(longDayLabel),
    previousDays: previousKeys.map(longDayLabel),
    currentValues: curCounts,
    previousValues: prevCounts,
    currentRange: `${longDayLabel(currentKeys[0])} – ${longDayLabel(currentKeys[currentKeys.length - 1])}`,
    previousRange: `${longDayLabel(previousKeys[0])} – ${longDayLabel(previousKeys[previousKeys.length - 1])}`
  }
}

export function AnalyticsView({ overview, onNavigate, onOpenWorkflow }: McViewProps) {
  const { missionsData, runtime, roster, liveTick, refreshAll } = useMissionControl()
  const pipeline = usePipelineSnapshot()
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false)

  const [activeTab, setActiveTab] = useState<AnalyticsTab>('overview')

  useEffect(() => {
    try {
      const requested = sessionStorage.getItem('mc-analytics-tab')

      if (requested) {
        sessionStorage.removeItem('mc-analytics-tab')
        // eslint-disable-next-line react-hooks/set-state-in-effect -- consume one-shot navigation intent on mount
        if (isAnalyticsTab(requested)) setActiveTab(requested)
      }
    } catch {
      // Ignore storage errors.
    }

    const onOpenAnalyticsTab = (event: Event) => {
      const next = String((event as CustomEvent<unknown>).detail ?? '')

      if (!isAnalyticsTab(next)) return

      try {
        sessionStorage.removeItem('mc-analytics-tab')
      } catch {
        // Ignore storage errors.
      }

      setActiveTab(next)
    }

    window.addEventListener('mc-open-analytics-tab', onOpenAnalyticsTab)

    return () => window.removeEventListener('mc-open-analytics-tab', onOpenAnalyticsTab)
  }, [])
  const [windowDays, setWindowDays] = useState<WindowDays>(7)
  const [perf, setPerf] = useState<PerformanceData | null>(null)
  const [perfLoading, setPerfLoading] = useState(true)
  const [perfError, setPerfError] = useState('')
  const [nowMs, setNowMs] = useState<number>(() => Date.now())

  // Runs state
  const [runs, setRuns] = useState<RunRow[]>([])
  const [runsTotals, setRunsTotals] = useState<RunTotals>({ runs: 0, tokens: 0, costUsd: 0, costMissing: 0, running: 0 })
  const [runsAvailable, setRunsAvailable] = useState(true)
  const [runsLoading, setRunsLoading] = useState(true)
  const [runsError, setRunsError] = useState('')
  const [runsQuery, setRunsQuery] = useState('')
  const [runsStatus, setRunsStatus] = useState<RunStatusFilter>('all')

  const perfCtrlRef = useRef<AbortController | null>(null)
  const perfSeqRef = useRef(0)
  const runsCtrlRef = useRef<AbortController | null>(null)
  const runsSeqRef = useRef(0)

  const loadPerformance = useCallback(async () => {
    perfCtrlRef.current?.abort()
    const controller = new AbortController()

    perfCtrlRef.current = controller
    const seq = ++perfSeqRef.current

    setPerfLoading(true)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) throw new Error('Sign in to view performance metrics.')

      const response = await fetch('/api/mission-control/performance', {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token },
        signal: controller.signal
      })

      const data = await response.json().catch(() => null)

      if (seq !== perfSeqRef.current) return

      if (!response.ok || !data) {
        throw new Error(data?.error || 'Operating metrics are unavailable.')
      }

      setPerf(data as PerformanceData)
      setPerfError('')
    } catch (cause) {
      if (controller.signal.aborted || seq !== perfSeqRef.current) return
      setPerfError(cause instanceof Error ? cause.message : 'Operating metrics are unavailable.')
    } finally {
      if (seq === perfSeqRef.current) setPerfLoading(false)
    }
  }, [])

  const loadRuns = useCallback(async () => {
    runsCtrlRef.current?.abort()
    const controller = new AbortController()

    runsCtrlRef.current = controller
    const seq = ++runsSeqRef.current

    setRunsLoading(true)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) {
        if (seq === runsSeqRef.current) {
          setRuns([])
          setRunsTotals(runTotals([]))
          setRunsError('Sign in to view Hermes run logs.')
        }

        return
      }

      const response = await fetch('/api/mission-control/runs?limit=100', {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + token },
        signal: controller.signal
      })

      const data = (await response.json().catch(() => null)) as {
        runs?: unknown
        totals?: RunTotals
        available?: boolean
        error?: string
      } | null

      if (seq !== runsSeqRef.current) return

      if (!response.ok || !data) {
        throw new Error(data?.error || 'Runs are unavailable.')
      }

      const parsed = parseRuns(data.runs)

      setRuns(parsed)
      setRunsTotals(data.totals ?? runTotals(parsed))
      setRunsAvailable(data.available !== false)
      setRunsError('')
    } catch (cause) {
      if (controller.signal.aborted || seq !== runsSeqRef.current) return
      setRunsError(cause instanceof Error ? cause.message : 'Runs are unavailable.')
    } finally {
      if (seq === runsSeqRef.current) setRunsLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount and liveTick changes
    void loadPerformance()
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)

    return () => {
      window.clearInterval(timer)
      perfCtrlRef.current?.abort()
    }
  }, [loadPerformance, liveTick])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads runs when Runs tab mounts or liveTick updates
    void loadRuns()

    return () => {
      runsCtrlRef.current?.abort()
    }
  }, [loadRuns, liveTick])

  const agentSummary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster, now: nowMs }),
    [missionsData, runtime, overview, roster, nowMs]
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

  const comparison = useMemo(
    () => buildComparisonSeries(missions, nowMs, windowDays),
    [missions, nowMs, windowDays]
  )

  const workloadSlices = useMemo<DonutSlice[]>(() => {
    const ranked = [...agentSummary.collectives]
      .filter(agent => agent.totalRuns > 0)
      .sort((a, b) => b.totalRuns - a.totalRuns)

    if (ranked.length === 0) return []

    const head = ranked.slice(0, 5).map(agent => ({ label: agent.name, value: agent.totalRuns }))
    const tail = ranked.slice(5).reduce((sum, agent) => sum + agent.totalRuns, 0)

    if (tail > 0) head.push({ label: 'Other agents', value: tail })

    return head
  }, [agentSummary.collectives])

  const stages = useMemo(() => pipelineCounts(pipeline.snapshot?.outreach ?? []), [pipeline.snapshot])
  const maxStageCount = useMemo(() => Math.max(1, ...stages.map(s => s.count)), [stages])

  const windowScorecard = useMemo(() => {
    const today = manilaToday()
    const startKey = shiftDateKey(today, -(windowDays - 1))
    const rows = (pipeline.snapshot?.scorecard ?? []).filter(day => day.day >= startKey && day.day <= today)

    return scorecardTotals(rows)
  }, [pipeline.snapshot, windowDays])

  const filteredRuns = useMemo(() => {
    const q = runsQuery.trim().toLowerCase()

    return runs.filter(run => {
      if (runsStatus === 'active' && run.status !== 'leased' && run.status !== 'running') return false
      if (runsStatus !== 'all' && runsStatus !== 'active' && run.status !== runsStatus) return false
      if (!q) return true

      return (
        run.missionTitle.toLowerCase().includes(q) ||
        run.stepTitle.toLowerCase().includes(q) ||
        run.profile.toLowerCase().includes(q) ||
        (run.model ?? '').toLowerCase().includes(q) ||
        (run.billingSource ?? '').toLowerCase().includes(q)
      )
    })
  }, [runs, runsQuery, runsStatus])

  const handleRefresh = useCallback(() => {
    void Promise.allSettled([loadPerformance(), loadRuns(), pipeline.refresh(), refreshAll()])
  }, [loadPerformance, loadRuns, pipeline, refreshAll])

  const meanCycle = perf && perf.meanHours !== null && perf.meanHours !== undefined ? `${perf.meanHours}h` : '—'

  const costLabel =
    perf && perf.cost !== null && perf.cost !== undefined ? `$${Number(perf.cost).toFixed(4)}` : '—'

  const tokensLabel =
    perf && perf.tokens !== null && perf.tokens !== undefined ? formatCompactNumber(Number(perf.tokens)) : '—'

  const allTimeCompleted = perf ? perf.completed : missionCounts.done
  const allTimeTotal = Math.max(1, missions.length)
  const pricedGoal = Math.max(1, perf?.attempts ?? 0)

  const runsCostSummary =
    runsTotals.runs > 0 && runsTotals.costMissing === runsTotals.runs
      ? '—'
      : `$${runsTotals.costUsd.toFixed(4)}`

  return (
    <section className='mc-v2-page' aria-label='Analytics'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Track</span>
          <h1>Analytics, Runs &amp; Spend</h1>
          <p>Live mission velocity, Hermes execution telemetry, and recurring tool spend.</p>
        </div>

        <div className='mc-ts-actions'>
          <McPillTabs<AnalyticsTab>
            layoutId='mc-analytics-tab'
            ariaLabel='Analytics section'
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { id: 'overview', label: 'Overview' },
              { id: 'runs', label: 'Runs', count: runs.length },
              { id: 'spend', label: 'Spend & Subscriptions' }
            ]}
          />
          {activeTab !== 'spend' && (
            <button
              type='button'
              className='mc-v2-btn'
              disabled={activeTab === 'runs' ? runsLoading : perfLoading}
              onClick={handleRefresh}
            >
              <RefreshCw
                size={14}
                className={(activeTab === 'runs' ? runsLoading : perfLoading) ? 'mc-v2-spin' : undefined}
                aria-hidden='true'
              />
              Refresh
            </button>
          )}
        </div>
      </header>

      {activeTab === 'overview' && (
        <>
          {perfError && (
            <div className='mc-ts-banner is-warn' role='status'>
              <span>{perfError}</span>
              <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadPerformance()}>
                Retry
              </button>
            </div>
          )}

          <div className='mc-ts-section-head'>
            <div>
              <h2>All-time totals</h2>
              <p className='mc-v2-note'>Cumulative performance metrics across all recorded missions.</p>
            </div>
            <div className='mc-v2-tabs' role='tablist' aria-label='Chart reporting window'>
              <button
                type='button'
                role='tab'
                className='mc-v2-tab'
                aria-selected={windowDays === 7}
                onClick={() => setWindowDays(7)}
              >
                7d charts
              </button>
              <button
                type='button'
                role='tab'
                className='mc-v2-tab'
                aria-selected={windowDays === 14}
                onClick={() => setWindowDays(14)}
              >
                14d charts
              </button>
            </div>
          </div>

          <div className='mc-v2-kpi-grid'>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Completed (all-time)</span>
              <strong className='mc-v2-kpi-value'>{allTimeCompleted}</strong>
              <span className='mc-v2-kpi-meta'>
                {missionCounts.open} open · {perf?.overdue ?? 0} overdue
              </span>
            </div>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Returned / blocked (all-time)</span>
              <strong className='mc-v2-kpi-value'>{missionCounts.returned + missionCounts.blocked}</strong>
              <span className='mc-v2-kpi-meta'>
                {missionCounts.returned} returned · {missionCounts.blocked} blocked
              </span>
            </div>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Mean cycle time (all-time)</span>
              <strong className='mc-v2-kpi-value'>{meanCycle}</strong>
              <span className='mc-v2-kpi-meta'>{perf?.missed ?? 0} missed deadline</span>
            </div>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Reported spend (all-time)</span>
              <strong className='mc-v2-kpi-value'>{costLabel}</strong>
              <span className='mc-v2-kpi-meta'>
                {tokensLabel} tokens · {perf?.priced ?? 0} priced runs
              </span>
            </div>
          </div>

          <CompareBars
            key={`cmp-${windowDays}`}
            title={`Mission audit activity (${windowDays}d vs prior ${windowDays}d)`}
            labels={comparison.labels}
            compare
            height={136}
            format={value => `${Math.round(value)}`}
            statLabels={['Peak day', 'Daily average']}
            describe={({ length }) => `audit events · ${length} days`}
            periods={[
              {
                id: 'current',
                label: `Last ${windowDays}d`,
                range: comparison.currentRange,
                values: comparison.currentValues,
                days: comparison.currentDays
              },
              {
                id: 'previous',
                label: `Prior ${windowDays}d`,
                range: comparison.previousRange,
                values: comparison.previousValues,
                days: comparison.previousDays
              }
            ]}
          />

          <div className='mc-v2-grid-2'>
            {workloadSlices.length > 0 ? (
              <DonutChart
                title='Workload share by agent'
                description={`${agentSummary.totalRuns} total attributed runs across active collectives`}
                totalLabel='Runs'
                slices={workloadSlices}
                format={v => `${Math.round(v)}`}
              />
            ) : (
              <article className='mc-v2-card'>
                <div className='mc-v2-card-head'>
                  <div>
                    <h2>Workload share by agent</h2>
                    <p className='mc-v2-note'>No agent runs recorded yet.</p>
                  </div>
                  <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('agents')}>
                    Agents
                  </button>
                </div>
              </article>
            )}

            <RingStats
              title='Completion & integrity'
              description={`${agentSummary.activeAgents} active · ${agentSummary.idleAgents} idle · ${agentSummary.dormantAgents} dormant`}
              size={148}
              thickness={12}
              rings={[
                { label: 'Integrity', value: agentSummary.integrityPct, goal: 100, format: v => `${Math.round(v)}%` },
                { label: 'Completion', value: allTimeCompleted, goal: allTimeTotal },
                { label: 'Priced runs', value: perf?.priced ?? 0, goal: pricedGoal }
              ]}
            />
          </div>

          <article className='mc-v2-card'>
            <div className='mc-v2-card-head'>
              <div>
                <h2>Pipeline funnel &amp; {windowDays}d scorecard</h2>
                <p className='mc-v2-note'>Live outreach stages and {windowDays}-day scorecard totals synced from Client Desk.</p>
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
                            <StatusIcon
                              status={risk.status === 'blocked' ? 'blocked' : risk.status === 'returned' ? 'in-review' : 'todo'}
                              size={14}
                              label={null}
                            />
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
        </>
      )}

      {activeTab === 'runs' && (
        <div className='mc-ts-runs-stack'>
          {runsError && (
            <div className='mc-ts-banner is-warn' role='status'>
              <span>{runsError}</span>
              <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadRuns()}>
                Retry
              </button>
            </div>
          )}

          {!runsAvailable && !runsLoading && (
            <div className='mc-ts-banner is-warn' role='status'>
              <span>Run telemetry RPC is not yet available in this database.</span>
            </div>
          )}

          <div className='mc-v2-kpi-grid'>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Recent runs</span>
              <strong className='mc-v2-kpi-value'>{runsTotals.runs}</strong>
              <span className='mc-v2-kpi-meta'>{runsTotals.running} active now</span>
            </div>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Tokens reported</span>
              <strong className='mc-v2-kpi-value'>{formatCompactNumber(runsTotals.tokens)}</strong>
              <span className='mc-v2-kpi-meta'>Across latest {runsTotals.runs} attempts</span>
            </div>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>USD cost</span>
              <strong className='mc-v2-kpi-value'>{runsCostSummary}</strong>
              <span className='mc-v2-kpi-meta'>
                {runsTotals.costMissing > 0 ? `${runsTotals.costMissing} unpriced (subscription/login)` : 'All runs priced'}
              </span>
            </div>
            <div className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Active attempts</span>
              <strong className='mc-v2-kpi-value'>{runsTotals.running}</strong>
              <span className='mc-v2-kpi-meta'>Leased or running</span>
            </div>
          </div>

          <article className='mc-v2-card'>
            <div className='mc-ts-toolbar'>
              <div className='mc-ts-chips' role='group' aria-label='Filter runs by status'>
                {(
                  [
                    ['all', 'All'],
                    ['active', 'Active'],
                    ['submitted', 'Submitted'],
                    ['blocked', 'Blocked'],
                    ['expired', 'Expired'],
                    ['superseded', 'Superseded']
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type='button'
                    className='mc-ts-chip'
                    aria-pressed={runsStatus === id}
                    onClick={() => setRunsStatus(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <McSearchField
                value={runsQuery}
                onChange={setRunsQuery}
                placeholder='Search mission, agent, model, billing…'
                ariaLabel='Search Hermes runs'
              />
            </div>

            {runsLoading && runs.length === 0 ? (
              <p className='mc-v2-note'>Loading recent Hermes runs…</p>
            ) : filteredRuns.length === 0 ? (
              <div className='mc-v2-empty'>
                <strong>{runsAvailable ? 'No matching runs' : 'Runs feed unavailable'}</strong>
                <p className='mc-v2-note'>
                  {runsQuery.trim()
                    ? 'Try clearing the search query or switching status filter.'
                    : 'Agent attempts appear here with token counts, duration, and billing source.'}
                </p>
              </div>
            ) : (
              <div className='mc-v2-table-wrap'>
                <table className='mc-v2-table'>
                  <thead>
                    <tr>
                      <th>Mission / Step</th>
                      <th>Agent / Model</th>
                      <th>Tokens (in / out)</th>
                      <th>Cost (USD)</th>
                      <th>Duration</th>
                      <th>Billing</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRuns.map(run => {
                      const duration = runDurationSeconds(run)

                      return (
                        <tr key={run.id}>
                          <td>
                            <div className='mc-ts-sub-name'>
                              {run.missionId ? (
                                <button
                                  type='button'
                                  className='mc-ts-link-btn'
                                  onClick={() => onOpenWorkflow(run.missionId)}
                                >
                                  {run.missionTitle}
                                </button>
                              ) : (
                                <strong>{run.missionTitle}</strong>
                              )}
                              <small className='mc-v2-note'>
                                {run.stepTitle} · {hydrated ? formatStamp(run.startedAt, true) : run.startedAt.slice(0, 10)}
                              </small>
                            </div>
                          </td>
                          <td>
                            <div className='mc-ts-sub-name'>
                              <span className='mc-ts-mono'>{run.profile || '—'}</span>
                              <small className='mc-v2-note'>{run.model || 'Model unreported'}</small>
                            </div>
                          </td>
                          <td className='mc-ts-mono'>
                            {run.tokensIn === null && run.tokensOut === null
                              ? run.tokensTotal !== null
                                ? formatCompactNumber(run.tokensTotal)
                                : '—'
                              : `${run.tokensIn !== null ? formatCompactNumber(run.tokensIn) : '—'} / ${run.tokensOut !== null ? formatCompactNumber(run.tokensOut) : '—'}`}
                          </td>
                          <td className='mc-ts-mono'>
                            {run.costUsd !== null ? `$${run.costUsd.toFixed(4)}` : '—'}
                          </td>
                          <td className='mc-ts-mono'>{formatDuration(duration)}</td>
                          <td className='mc-ts-mono'>{run.billingSource || '—'}</td>
                          <td>
                            <span className='mc-v2-pill' data-tone={runStatusTone(run.status)}>
                              <StatusIcon status={runStatusIcon(run.status)} size={14} label={null} />
                              {run.status}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </div>
      )}

      {activeTab === 'spend' && <SubscriptionsPanel liveTick={liveTick} />}
    </section>
  )
}
