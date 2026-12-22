'use client'

import { useEffect, useMemo, useState } from 'react'

import { ArrowRight, ChevronDown, Loader2 } from 'lucide-react'

import { Accordion, AccordionItem, AccordionPanel, AccordionTrigger } from '@/components/ui/accordion'
import { AlertBanner } from '@/components/ui/alert-banner'
import { CompareBars } from '@/components/ui/compare-bars'
import { RingStats } from '@/components/ui/ring-stats'
import {
  computeAgentOsSummary,
  formatCompactNumber,
  relativeTimeShort
} from '@/lib/mission-control/agentos-metrics'
import { missionAssignees } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { AgentRadar } from '../components/agent-radar'
import { InboxPanel } from '../components/inbox-panel'
import { MissionGoalRunCard } from '../components/mission-goal-run-card'
import { MoneyStrip } from '../components/money-strip'
import { OutboxPanel } from '../components/outbox-panel'
import { postWithConfirm } from '../components/confirm-code'
import { useWaitingOnYou, WaitingOnYouPanel } from '../components/waiting-on-you'
import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import { boardOnlyDown } from '@/lib/mission-control/connection'
import '../agentos-uistacks.css'

const MS_PER_DAY = 86_400_000
const OPEN_SECTIONS_KEY = 'mc-overview-open'

/** The sections left open last time, on this device. */
function readOpenSections(): string[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(OPEN_SECTIONS_KEY) ?? '[]')

    return Array.isArray(saved) ? saved.filter(value => typeof value === 'string') : []
  } catch {
    return []
  }
}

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
  onNavigate
}: {
  overview: MissionControlOverview | null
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
  const [openSections, setOpenSections] = useState<string[]>(readOpenSections)
  const [approvingId, setApprovingId] = useState<string | null>(null)

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])
  const { reload: reloadWaiting } = useWaitingOnYou()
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

  const spotlightMission =
    missions.find(m => m.status === 'in_progress') ??
    missions.find(m => !['completed', 'canceled'].includes(m.status)) ??
    missions[0] ??
    null

  const maxConcurrent = Math.max(1, runtime?.maxConcurrent ?? runtime?.settings?.maxConcurrent ?? 2)
  const totalCollectives = Math.max(1, summary.collectives.length)

  const readinessPct = Math.min(
    100,
    Math.round(((summary.activeAgents + summary.idleAgents) / totalCollectives) * 100)
  )

  const openMissionsCount = missions.filter(m => !['completed', 'canceled'].includes(m.status)).length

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

  async function quickApproveAction(action: ExtendedMissionAction): Promise<string | null> {
    if (approvingId) return null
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

      if (!result.ok) {
        return typeof result.data.error === 'string' ? result.data.error : 'The approval did not go through.'
      }

      await refreshAll()
      await reloadWaiting()

      return null
    } catch {
      return 'The approval service did not answer. Check your connection and try again.'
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
        label: 'Everything',
        range: 'Missions and board',
        values: summary.throughput.counts,
        days: summary.throughput.dayLabels
      },
      {
        id: 'missions',
        label: 'Missions',
        range: 'Missions only',
        values: missionAudit7Days,
        days: summary.throughput.dayLabels
      }
    ],
    [missionAudit7Days, summary.throughput.counts, summary.throughput.dayLabels]
  )

  const rings = useMemo(
    () => [
      {
        label: 'Accepted work',
        value: summary.integrityPct,
        goal: 100,
        format: (v: number) => `${Math.round(v)}%`,
        color: 'var(--success)'
      },
      {
        label: 'Agents ready',
        value: readinessPct,
        goal: 100,
        format: (v: number) => `${Math.round(v)}%`,
        color: 'var(--select)'
      },
      {
        label: 'Running now',
        value: summary.activeRunsCount,
        goal: maxConcurrent,
        format: (v: number) => `${Math.round(v)}`
      }
    ],
    [maxConcurrent, readinessPct, summary.activeRunsCount, summary.integrityPct]
  )

  const numbers = [
    { label: 'Open missions', value: openMissionsCount },
    { label: 'In the queue', value: summary.queueCount },
    { label: 'Running now', value: summary.activeRunsCount },
    { label: 'Blocked or failed', value: summary.errorCount },
    { label: 'Events today', value: summary.todayCount },
    { label: 'Last check-in', value: summary.uptimeLabel },
    { label: 'Agent runs', value: formatCompactNumber(summary.totalRuns) },
    { label: 'Logged events', value: formatCompactNumber(summary.totalEvents) },
    { label: 'Tokens read', value: formatCompactNumber(summary.tokensIn) },
    { label: 'Tokens reused', value: formatCompactNumber(summary.cacheHits) }
  ]

  const changeSections = (next: string[]) => {
    setOpenSections(next)

    try {
      window.localStorage.setItem(OPEN_SECTIONS_KEY, JSON.stringify(next))
    } catch {
      // Private browsing: the sections still open and close, they are just not remembered.
    }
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
            title={isHardOffline ? 'Hermes is not answering' : 'These numbers may be out of date'}
            action={{ label: 'Open Hermes', onClick: () => onNavigate('console') }}
          >
            {isHardOffline
              ? 'New work may not start until it is back. Open Hermes to see what is wrong.'
              : 'Showing the last update while Hermes catches up.'}
          </AlertBanner>
        </div>
      )}

      <WaitingOnYouPanel
        onOpenMission={jumpToMission}
        onQuickApproveAction={quickApproveAction}
        approvingActionId={approvingId}
      />

      {liveRuns.length > 0 && (
        <section className='aos-card mc-now' aria-label='Working now'>
          <h2>Working now</h2>
          <ul>
            {liveRuns.map(run => (
              <li key={run.key}>
                <button type='button' onClick={() => jumpToMission(run.missionId)}>
                  <Loader2 size={15} className='mc-spin' aria-hidden='true' />
                  <span>
                    <strong>{run.title}</strong> · {run.missionTitle} · {run.department}
                  </span>
                  <time title={`Started ${relativeTimeShort(run.startedAt, nowMs)}`}>
                    {formatElapsed(run.startedAt, nowMs)}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Accordion
        multiple
        className='aos-card mc-more'
        value={openSections}
        onValueChange={value => changeSections(value as string[])}
      >
        {spotlightMission && (
          <AccordionItem value='mission'>
            <AccordionTrigger>
              <span className='mc-more-title'>Current mission</span>
              <span className='mc-more-note'>{spotlightMission.title}</span>
              <ChevronDown size={16} aria-hidden='true' className='mc-more-chev' />
            </AccordionTrigger>
            <AccordionPanel>
              <MissionGoalRunCard
                mission={spotlightMission}
                onSelectAssignment={() => jumpToMission(spotlightMission.id)}
              />
              <button type='button' className='mc-btn-ghost' onClick={() => jumpToMission(spotlightMission.id)}>
                Open mission <ArrowRight size={14} aria-hidden='true' />
              </button>
            </AccordionPanel>
          </AccordionItem>
        )}

        <AccordionItem value='messages'>
          <AccordionTrigger>
            <span className='mc-more-title'>Inbox and notifications</span>
            <span className='mc-more-note'>What came in, and what was sent to you</span>
            <ChevronDown size={16} aria-hidden='true' className='mc-more-chev' />
          </AccordionTrigger>
          <AccordionPanel>
            <div className='mc-ao-strip'>
              <InboxPanel refreshKey={alwaysOnRefreshKey} onOpenMission={missionId => jumpToMission(missionId)} />
              <OutboxPanel refreshKey={alwaysOnRefreshKey} />
            </div>
          </AccordionPanel>
        </AccordionItem>

        <AccordionItem value='money'>
          <AccordionTrigger>
            <span className='mc-more-title'>Spending and products</span>
            <span className='mc-more-note'>Subscriptions and your product suite</span>
            <ChevronDown size={16} aria-hidden='true' className='mc-more-chev' />
          </AccordionTrigger>
          <AccordionPanel>
            <MoneyStrip onNavigate={onNavigate} />
          </AccordionPanel>
        </AccordionItem>

        <AccordionItem value='numbers'>
          <AccordionTrigger>
            <span className='mc-more-title'>Health and numbers</span>
            <span className='mc-more-note'>
              {summary.activeAgents + summary.idleAgents} of {summary.collectives.length} agents online ·{' '}
              {openMissionsCount} open missions
            </span>
            <ChevronDown size={16} aria-hidden='true' className='mc-more-chev' />
          </AccordionTrigger>
          <AccordionPanel>
            <div className='mc-numbers'>
              <AgentRadar
                collectives={summary.collectives}
                activeCount={summary.activeAgents}
                onlineCount={summary.activeAgents + summary.idleAgents}
                totalCount={summary.collectives.length}
              />
              <dl>
                {numbers.map(item => (
                  <div key={item.label}>
                    <dt>{item.label}</dt>
                    <dd>{item.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className='aos-telemetry-grid'>
              <RingStats
                title='Health'
                description={`${summary.activeAgents} working · ${summary.idleAgents} idle · ${maxConcurrent} at a time`}
                rings={rings}
                className='aos-uistacks-card'
              />
              <CompareBars
                title='Last 7 days'
                labels={summary.throughput.dayLabels}
                periods={comparePeriods}
                format={v => Math.round(v).toLocaleString('en-US')}
                describe={({ count, length }) =>
                  summary.throughput.mostActiveCount > 0
                    ? `${count} of ${length} days · busiest ${summary.throughput.mostActiveDay} (${summary.throughput.mostActiveCount})`
                    : `${count} of ${length} days · no activity yet`
                }
                statLabels={['Busiest day', 'Daily average']}
              />
            </div>
          </AccordionPanel>
        </AccordionItem>

        <AccordionItem value='activity'>
          <AccordionTrigger>
            <span className='mc-more-title'>Recent activity</span>
            <span className='mc-more-note'>
              {summary.recentActivity[0]
                ? `${summary.recentActivity[0].agentLabel}, ${relativeTimeShort(summary.recentActivity[0].at)}`
                : 'Nothing yet'}
            </span>
            <ChevronDown size={16} aria-hidden='true' className='mc-more-chev' />
          </AccordionTrigger>
          <AccordionPanel>
            <ul className='mc-feed' aria-label='Recent agent activity'>
              {summary.recentActivity.map(item => (
                <li key={item.id}>
                  <strong>{item.agentLabel}</strong>
                  <span>{item.summary.replace(/^[a-z]+(?:_[a-z]+)+: /, '')}</span>
                  <time dateTime={item.at}>{relativeTimeShort(item.at)}</time>
                </li>
              ))}
            </ul>
            <button type='button' className='mc-btn-ghost' onClick={() => onNavigate('tasks')}>
              Open the task board <ArrowRight size={14} aria-hidden='true' />
            </button>
          </AccordionPanel>
        </AccordionItem>
      </Accordion>
    </div>
  )
}
