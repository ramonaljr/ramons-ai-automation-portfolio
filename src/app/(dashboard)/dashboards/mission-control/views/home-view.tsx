'use client'

import { useEffect, useMemo, useState } from 'react'

import {
  Activity,
  ArrowRight,
  Bot,
  BriefcaseBusiness,
  GitBranch,
  Inbox,
  Plus
} from 'lucide-react'

import { pipelineCounts } from '@/lib/client-desk/pipeline'
import { computeAgentOsSummary, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { boardOnlyDown } from '@/lib/mission-control/connection'
import { isOpenMission, type Mission } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

import { postWithConfirm } from '../components/confirm-code'
import { usePipelineSnapshot } from '../components/use-pipeline'
import { useMergedWaitingItems, useWaitingOnYou, WaitingOnYouPanel } from '../components/waiting-on-you'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'

import './home.css'

const MS_PER_DAY = 86_400_000
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

function manilaGreeting(now: Date): string {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    hour: '2-digit',
    hour12: false
  }).format(now)

  const hour = Number.parseInt(hourStr, 10)

  if (!Number.isFinite(hour)) return 'Welcome back, Ramon'
  if (hour < 12) return 'Good morning, Ramon'
  if (hour < 18) return 'Good afternoon, Ramon'

  return 'Good evening, Ramon'
}

function missionTone(mission: Mission): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (mission.status === 'completed') return 'good'
  if (mission.status === 'blocked') return 'bad'
  if (mission.status === 'needs_review') return 'wait'
  if (mission.status === 'in_progress') return 'accent'

  return undefined
}

function missionRank(mission: Mission): number {
  if (mission.status === 'blocked') return 0
  if (mission.status === 'needs_review') return 1
  if (mission.status === 'in_progress') return 2
  if (mission.status === 'planned') return 3

  return 4
}

type ActivityBar = { key: string; label: string; count: number }

function buildActivityBars(missions: Mission[], nowMs: number): ActivityBar[] {
  if (nowMs <= 0) {
    return Array.from({ length: 7 }, (_, i) => ({
      key: `slot-${i}`,
      label: DAY_LABELS[i],
      count: 0
    }))
  }

  const todayMidnight = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  )

  const bars: ActivityBar[] = []
  const indexByKey = new Map<string, number>()

  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayMs = todayMidnight - offset * MS_PER_DAY
    const date = new Date(dayMs)
    const key = date.toISOString().slice(0, 10)

    indexByKey.set(key, bars.length)
    bars.push({ key, label: DAY_LABELS[date.getUTCDay()], count: 0 })
  }

  for (const mission of missions) {
    for (const event of mission.audit) {
      const ms = Date.parse(event.createdAt)

      if (Number.isNaN(ms)) continue
      const idx = indexByKey.get(new Date(ms).toISOString().slice(0, 10))

      if (idx !== undefined) bars[idx].count += 1
    }
  }

  return bars
}

export function HomeView({ onNavigate, onOpenWorkflow, onOpenNewMission, overview, connection }: McViewProps) {
  const { missionsData, runtime, runtimeUnavailable, roster, liveUpdates, pulse, refreshAll } = useMissionControl()
  const waitingQueue = useMergedWaitingItems()
  const { reload: reloadWaiting } = useWaitingOnYou()
  const pipeline = usePipelineSnapshot()

  const [greeting, setGreeting] = useState('Welcome back, Ramon')
  const [nowMs, setNowMs] = useState(0)
  const [approvingId, setApprovingId] = useState<string | null>(null)

  useEffect(() => {
    const update = () => {
      const now = new Date()

      setGreeting(manilaGreeting(now))
      setNowMs(now.getTime())
    }

    update()
    const timer = window.setInterval(update, 60_000)

    return () => window.clearInterval(timer)
  }, [])

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const agentSummary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const openMissions = useMemo(
    () =>
      missions
        .filter(isOpenMission)
        .sort((a, b) => {
          const rankDiff = missionRank(a) - missionRank(b)

          if (rankDiff !== 0) return rankDiff

          return Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
        }),
    [missions]
  )

  const completedCount = useMemo(
    () => missions.filter(mission => mission.status === 'completed').length,
    [missions]
  )

  const activityBars = useMemo(() => buildActivityBars(missions, nowMs), [missions, nowMs])
  const peakActivity = useMemo(() => Math.max(1, ...activityBars.map(bar => bar.count)), [activityBars])
  const totalActivity = useMemo(() => activityBars.reduce((sum, bar) => sum + bar.count, 0), [activityBars])

  const stagePulse = useMemo(
    () => pipelineCounts(pipeline.snapshot?.outreach ?? []),
    [pipeline.snapshot]
  )

  const maxStageCount = useMemo(() => Math.max(1, ...stagePulse.map(item => item.count)), [stagePulse])

  const isChecking = !overview && connection === 'Checking connection'

  const isDegraded =
    !isChecking &&
    !(!runtimeUnavailable && boardOnlyDown(overview, runtime)) &&
    (runtimeUnavailable ||
      Boolean(overview?.stale) ||
      overview?.status === 'error' ||
      overview?.status === 'disconnected')

  const statusState = isChecking ? 'checking' : isDegraded ? 'down' : 'ok'
  const statusHeadline = isChecking ? 'Checking Hermes' : isDegraded ? 'Hermes needs attention' : 'Hermes connected'
  const onlineAgents = agentSummary.activeAgents + agentSummary.idleAgents
  const totalAgents = agentSummary.collectives.length
  const pipelineFollowUps = pipeline.summary ? pipeline.summary.dueToday + pipeline.summary.needsNudge : null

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

  return (
    <section className='mc-v2-page' aria-label='Mission Control Home'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Work</span>
          <h1>{greeting}</h1>
          <p className='mc-home-status-line'>
            <span className='mc-home-dot' data-state={statusState} aria-hidden='true' />
            <strong>{statusHeadline}</strong>
            <span>·</span>
            <span>
              {agentSummary.activeRunsCount} active {agentSummary.activeRunsCount === 1 ? 'run' : 'runs'}
            </span>
            <span>·</span>
            <span>{liveUpdates ? 'Live updates' : 'Syncing every minute'}</span>
          </p>
        </div>

        <div className='mc-home-cta-row'>
          <button type='button' className='mc-v2-btn' onClick={() => onNavigate('workflows')}>
            <GitBranch size={15} aria-hidden='true' />
            Open Workflows
          </button>
          <button type='button' className='mc-v2-btn' onClick={() => onNavigate('pipeline')}>
            <BriefcaseBusiness size={15} aria-hidden='true' />
            Open Pipeline
          </button>
          <button type='button' className='mc-v2-btn is-primary' onClick={onOpenNewMission}>
            <Plus size={15} aria-hidden='true' />
            New mission
          </button>
        </div>
      </header>

      <div className='mc-v2-kpi-grid'>
        <button
          type='button'
          className='mc-v2-kpi mc-home-kpi-btn'
          onClick={() => document.getElementById('mc-waiting')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        >
          <div className='mc-home-kpi-top'>
            <span className='mc-v2-kpi-label'>Waiting on you</span>
            <span className='mc-home-kpi-icon' aria-hidden='true'>
              <Inbox size={15} />
            </span>
          </div>
          <span className='mc-v2-kpi-value'>{waitingQueue.count}</span>
          <span className='mc-v2-kpi-meta'>
            {waitingQueue.count === 0 ? 'All clear right now' : 'Approvals, reviews, or blocked steps'}
          </span>
        </button>

        <button type='button' className='mc-v2-kpi mc-home-kpi-btn' onClick={() => onNavigate('tasks')}>
          <div className='mc-home-kpi-top'>
            <span className='mc-v2-kpi-label'>Open missions</span>
            <span className='mc-home-kpi-icon' aria-hidden='true'>
              <GitBranch size={15} />
            </span>
          </div>
          <span className='mc-v2-kpi-value'>{pulse.openMissions}</span>
          <span className='mc-v2-kpi-meta'>
            {agentSummary.activeRunsCount} running · {completedCount} completed
          </span>
        </button>

        <button type='button' className='mc-v2-kpi mc-home-kpi-btn' onClick={() => onNavigate('agents')}>
          <div className='mc-home-kpi-top'>
            <span className='mc-v2-kpi-label'>Live agents</span>
            <span className='mc-home-kpi-icon' aria-hidden='true'>
              <Bot size={15} />
            </span>
          </div>
          <span className='mc-v2-kpi-value'>
            {onlineAgents}
            {totalAgents > 0 ? `/${totalAgents}` : ''}
          </span>
          <span className='mc-v2-kpi-meta'>
            {agentSummary.activeAgents} busy · {agentSummary.idleAgents} ready
          </span>
        </button>

        <button
          type='button'
          className='mc-v2-kpi mc-home-kpi-btn'
          onClick={() => onNavigate('pipeline', { pipelineTab: 'outreach' })}
        >
          <div className='mc-home-kpi-top'>
            <span className='mc-v2-kpi-label'>Pipeline follow-ups</span>
            <span className='mc-home-kpi-icon' aria-hidden='true'>
              <BriefcaseBusiness size={15} />
            </span>
          </div>
          <span className='mc-v2-kpi-value'>{pipelineFollowUps === null ? '...' : pipelineFollowUps}</span>
          <span className='mc-v2-kpi-meta'>
            {pipeline.summary
              ? `${pipeline.summary.dueToday} due today · ${pipeline.summary.needsNudge} to nudge`
              : pipeline.loading
                ? 'Loading pipeline summary'
                : 'Pipeline unavailable'}
          </span>
        </button>
      </div>

      <div className='mc-v2-card mc-home-waiting-card'>
        <WaitingOnYouPanel
          onOpenMission={(missionId, tab) => {
            if (tab === 'approvals') {
              onOpenWorkflow(missionId)
            } else {
              onOpenWorkflow(missionId)
            }
          }}
          onQuickApproveAction={quickApproveAction}
          approvingActionId={approvingId}
        />
      </div>

      <div className='mc-v2-grid-2'>
        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>7-day mission activity</h2>
              <p className='mc-v2-note'>Audit events recorded across missions this week.</p>
            </div>
            <span className='mc-v2-pill' data-tone={totalActivity > 0 ? 'accent' : undefined}>
              <Activity size={13} aria-hidden='true' />
              {totalActivity} events
            </span>
          </div>

          <div className='mc-home-bars' role='img' aria-label={`7-day mission activity with ${totalActivity} total events`}>
            {activityBars.map(bar => {
              const heightPct = bar.count > 0 ? Math.max(12, Math.round((bar.count / peakActivity) * 100)) : 4
              const isPeak = bar.count > 0 && bar.count === peakActivity

              return (
                <div key={bar.key} className='mc-home-bar-col'>
                  <span className='mc-home-bar-count'>{bar.count}</span>
                  <div className='mc-home-bar-track'>
                    <div
                      className={`mc-home-bar-fill${isPeak ? ' is-peak' : ''}`}
                      style={{ height: `${heightPct}%` }}
                      title={`${bar.label}: ${bar.count} events`}
                    />
                  </div>
                  <span className='mc-home-bar-day'>{bar.label}</span>
                </div>
              )
            })}
          </div>
        </article>

        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Pipeline stage pulse</h2>
              <p className='mc-v2-note'>Live outreach progression synced from Client Desk.</p>
            </div>
            <button
              type='button'
              className='mc-v2-btn is-sm is-ghost'
              onClick={() => onNavigate('pipeline', { pipelineTab: 'outreach' })}
            >
              Open outreach
              <ArrowRight size={13} aria-hidden='true' />
            </button>
          </div>

          <div className='mc-home-stages'>
            {stagePulse.map(item => {
              const widthPct = item.count > 0 ? Math.max(8, Math.round((item.count / maxStageCount) * 100)) : 0

              return (
                <button
                  key={item.stage}
                  type='button'
                  className='mc-home-stage-btn'
                  onClick={() => onNavigate('pipeline', { pipelineTab: 'outreach' })}
                >
                  <span className='mc-home-stage-label'>{item.label}</span>
                  <span className='mc-home-stage-track'>
                    <span className='mc-home-stage-fill' style={{ width: `${widthPct}%` }} />
                  </span>
                  <span className='mc-home-stage-num'>{item.count}</span>
                </button>
              )
            })}
          </div>

          <div className='mc-home-pipe-chips'>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              onClick={() => onNavigate('pipeline', { pipelineTab: 'leads' })}
            >
              {pipeline.summary ? `${pipeline.summary.newLeads} new leads` : 'Leads inbox'}
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              onClick={() => onNavigate('pipeline', { pipelineTab: 'upwork' })}
            >
              {pipeline.summary ? `${pipeline.summary.openProposals} open Upwork bids` : 'Upwork bids'}
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              onClick={() => onNavigate('pipeline', { pipelineTab: 'scorecard' })}
            >
              {pipeline.summary ? `${pipeline.summary.sentThisWeek} sent this week` : 'Scorecard'}
            </button>
          </div>
        </article>
      </div>

      <article className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>Active missions</h2>
            <p className='mc-v2-note'>Select any mission to open its step-by-step workflow canvas.</p>
          </div>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('workflows')}>
            View all in Workflows
            <ArrowRight size={13} aria-hidden='true' />
          </button>
        </div>

        {openMissions.length === 0 ? (
          <div className='mc-v2-empty'>
            <strong>No open missions right now</strong>
            <p>Launch a new mission to coordinate agents and review staged outputs.</p>
            <button type='button' className='mc-v2-btn is-primary is-sm' onClick={onOpenNewMission}>
              <Plus size={14} aria-hidden='true' />
              New mission
            </button>
          </div>
        ) : (
          <div className='mc-home-missions'>
            {openMissions.slice(0, 8).map(mission => {
              const totalSteps = mission.assignments.length
              const acceptedSteps = mission.assignments.filter(step => step.status === 'accepted').length
              const pct = totalSteps > 0 ? Math.round((acceptedSteps / totalSteps) * 100) : 0

              return (
                <button
                  key={mission.id}
                  type='button'
                  className='mc-home-mission-row'
                  onClick={() => onOpenWorkflow(mission.id)}
                >
                  <div className='mc-home-mission-copy'>
                    <strong>{mission.title}</strong>
                    <small>{mission.objective || mission.template.replaceAll('_', ' ')}</small>
                  </div>

                  <span className='mc-v2-pill' data-tone={missionTone(mission)}>
                    {mission.status.replaceAll('_', ' ')}
                  </span>

                  <div className='mc-home-progress'>
                    <div className='mc-home-progress-track'>
                      <div className='mc-home-progress-fill' style={{ width: `${pct}%` }} />
                    </div>
                    <span>
                      {acceptedSteps}/{totalSteps} steps · {mission.priority}
                    </span>
                  </div>

                  <span className='mc-v2-note'>
                    {nowMs > 0 ? relativeTimeShort(mission.updatedAt, nowMs) : 'Recent'}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </article>
    </section>
  )
}
