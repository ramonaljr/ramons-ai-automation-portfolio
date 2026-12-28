'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'

import {
  ArrowRight,
  BarChart3,
  BriefcaseBusiness,
  GitBranch,
  MessageSquare,
  Plus,
  ScrollText,
  Send,
  Sparkles
} from 'lucide-react'

import { CompareBars } from '@/components/ui/compare-bars'
import { RingStats } from '@/components/ui/ring-stats'
import { StatCard } from '@/components/ui/stat-card'
import { StatusIcon, type WorkflowStatus } from '@/components/ui/status-icon'
import { pipelineCounts } from '@/lib/client-desk/pipeline'
import { computeAgentOsSummary, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { boardOnlyDown } from '@/lib/mission-control/connection'
import { isOpenMission, type Mission } from '@/lib/mission-control/missions'

import { emitMcToast, McPillTabs } from '../components/tokari-ui'
import { usePipelineSnapshot } from '../components/use-pipeline'
import { useMergedWaitingItems, WaitingOnYouPanel } from '../components/waiting-on-you'
import type { McViewProps } from '../mc-view-types'
import { runActionDecision, useMissionControl, type ExtendedMissionAction } from '../mission-control-context'

import './home.css'

const MS_PER_DAY = 86_400_000
const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const noSubscribe = () => () => {}

type AskMode = 'quick' | 'plan'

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

function missionStatusIcon(mission: Mission): WorkflowStatus {
  if (mission.status === 'completed') return 'done'
  if (mission.status === 'blocked') return 'blocked'
  if (mission.status === 'needs_review') return 'in-review'
  if (mission.status === 'in_progress') return 'in-progress'
  if (mission.status === 'canceled') return 'canceled'

  return 'todo'
}

function missionRank(mission: Mission): number {
  if (mission.status === 'blocked') return 0
  if (mission.status === 'needs_review') return 1
  if (mission.status === 'in_progress') return 2
  if (mission.status === 'planned') return 3

  return 4
}

type ActivityWindow = {
  labels: string[]
  currentValues: number[]
  previousValues: number[]
  currentDays: string[]
  previousDays: string[]
  currentTotal: number
  previousTotal: number
}

function buildWeekComparison(missions: Mission[], nowMs: number): ActivityWindow {
  const todayMidnight = Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate()
  )

  const labels: string[] = []
  const currentDays: string[] = []
  const previousDays: string[] = []
  const currentValues: number[] = []
  const previousValues: number[] = []
  const currentIndex = new Map<string, number>()
  const previousIndex = new Map<string, number>()

  for (let offset = 6; offset >= 0; offset -= 1) {
    const curDate = new Date(todayMidnight - offset * MS_PER_DAY)
    const prevDate = new Date(todayMidnight - (offset + 7) * MS_PER_DAY)
    const curKey = curDate.toISOString().slice(0, 10)
    const prevKey = prevDate.toISOString().slice(0, 10)

    currentIndex.set(curKey, labels.length)
    previousIndex.set(prevKey, labels.length)
    labels.push(DAY_LABELS[curDate.getUTCDay()])
    currentDays.push(curDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }))
    previousDays.push(prevDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }))
    currentValues.push(0)
    previousValues.push(0)
  }

  for (const mission of missions) {
    for (const event of mission.audit) {
      const ms = Date.parse(event.createdAt)

      if (Number.isNaN(ms)) continue
      const key = new Date(ms).toISOString().slice(0, 10)
      const ci = currentIndex.get(key)

      if (ci !== undefined) currentValues[ci] += 1
      const pi = previousIndex.get(key)

      if (pi !== undefined) previousValues[pi] += 1
    }
  }

  return {
    labels,
    currentValues,
    previousValues,
    currentDays,
    previousDays,
    currentTotal: currentValues.reduce((sum, n) => sum + n, 0),
    previousTotal: previousValues.reduce((sum, n) => sum + n, 0)
  }
}

export function HomeView({ onNavigate, onOpenWorkflow, onOpenNewMission, overview, connection }: McViewProps) {
  const {
    missionsData,
    missionsError,
    runtime,
    runtimeState,
    failingProfileCount,
    roster,
    liveUpdates,
    pulse,
    refreshAll
  } = useMissionControl()

  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false)
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const waitingQueue = useMergedWaitingItems(hydrated ? nowMs : 0)
  const pipeline = usePipelineSnapshot()

  const [greeting, setGreeting] = useState('Welcome back, Ramon')
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [askPrompt, setAskPrompt] = useState('')
  const [askMode, setAskMode] = useState<AskMode>('quick')

  useEffect(() => {
    const update = () => {
      const now = new Date()

      setGreeting(manilaGreeting(now))
      setNowMs(now.getTime())
    }

    const timer = window.setInterval(update, 60_000)

    update()

    return () => window.clearInterval(timer)
  }, [])

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const agentSummary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster, now: nowMs }),
    [missionsData, runtime, overview, roster, nowMs]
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

  const weekComparison = useMemo(() => buildWeekComparison(missions, nowMs), [missions, nowMs])

  const activityDeltaPct = useMemo(() => {
    if (weekComparison.previousTotal <= 0) return undefined

    return ((weekComparison.currentTotal - weekComparison.previousTotal) / weekComparison.previousTotal) * 100
  }, [weekComparison])

  const stagePulse = useMemo(
    () => pipelineCounts(pipeline.snapshot?.outreach ?? []),
    [pipeline.snapshot]
  )

  const maxStageCount = useMemo(() => Math.max(1, ...stagePulse.map(item => item.count)), [stagePulse])

  const isChecking = !overview && !runtime && connection === 'Checking connection'
  const boardDown = boardOnlyDown(overview, runtime)

  const statusMeta = useMemo(() => {
    if (isChecking) return { state: 'checking', label: 'Checking Hermes' }
    if (runtimeState === 'paused') return { state: 'warn', label: 'Paused' }
    if (runtimeState === 'stale') return { state: 'warn', label: 'Stale' }
    if (runtimeState === 'not_configured') return { state: 'down', label: 'Offline · Not configured' }
    if (runtimeState === 'unavailable') return { state: 'down', label: 'Offline' }
    if (boardDown) return { state: 'warn', label: 'Board offline · Worker ok' }

    return { state: 'ok', label: 'Connected' }
  }, [boardDown, isChecking, runtimeState])

  const onlineAgents = agentSummary.activeAgents + agentSummary.idleAgents
  const totalAgents = agentSummary.collectives.length
  const pipelineFollowUps = pipeline.summary ? pipeline.summary.dueToday + pipeline.summary.needsNudge : null

  const leaderboardAgents = useMemo(
    () =>
      [...agentSummary.collectives]
        .sort((a, b) => {
          if (a.status !== b.status) {
            const rank = { active: 0, idle: 1, dormant: 2 }

            return rank[a.status] - rank[b.status]
          }

          return b.totalRuns - a.totalRuns
        })
        .slice(0, 6),
    [agentSummary.collectives]
  )

  const totalMissionsCount = Math.max(1, missions.length)

  async function quickApproveAction(action: ExtendedMissionAction): Promise<string | null> {
    if (approvingId) return null
    setApprovingId(action.id)

    try {
      const result = await runActionDecision(
        {
          command: 'approve',
          missionId: action.mission_id,
          actionId: action.id,
          title: action.title,
          checklist: action.checklist ?? []
        },
        {
          refresh: async () => {
            await refreshAll()
            await waitingQueue.reload()
          }
        }
      )

      if (!result.ok) {
        const err = result.error || 'The approval did not go through.'

        emitMcToast(err, 'bad')

        return err
      }

      emitMcToast(`Approved · ${action.title}`, 'ok')

      return null
    } finally {
      setApprovingId(null)
    }
  }

  function handleQuickAskSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = askPrompt.trim()

    if (!trimmed) return

    sessionStorage.setItem('mc-conv-tab', 'ask')
    sessionStorage.setItem('mc-pending-ask', JSON.stringify({ prompt: trimmed, mode: askMode }))
    onNavigate('conversations')
    window.dispatchEvent(new CustomEvent('mc-open-ask-hermes', { detail: { prompt: trimmed, mode: askMode } }))
    setAskPrompt('')
  }

  return (
    <section className='mc-v2-page' aria-label='Mission Control Home'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Founder Cockpit</span>
          <h1>{greeting}</h1>
          <p className='mc-home-status-line'>
            <span className='mc-home-dot' data-state={statusMeta.state} aria-hidden='true' />
            <strong>{statusMeta.label}</strong>
            {failingProfileCount > 0 && (
              <>
                <span>·</span>
                <span className='mc-home-status-warn'>
                  {failingProfileCount} {failingProfileCount === 1 ? 'profile' : 'profiles'} failing
                </span>
              </>
            )}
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

      {missionsError && (
        <div className='mc-home-error-banner' role='alert'>
          <span>{missionsError}</span>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void refreshAll()}>
            Retry
          </button>
        </div>
      )}

      <form className='mc-home-ask-bar' onSubmit={handleQuickAskSubmit} aria-label='Quick Ask Hermes'>
        <div className='mc-home-ask-icon' aria-hidden='true'>
          <Sparkles size={16} />
        </div>
        <input
          type='text'
          className='mc-home-ask-input'
          value={askPrompt}
          onChange={event => setAskPrompt(event.target.value)}
          placeholder='Ask Hermes anything or plan a mission...'
          aria-label='Ask Hermes anything or plan a mission'
        />
        <McPillTabs<AskMode>
          layoutId='mc-home-ask-mode'
          ariaLabel='Ask Hermes mode'
          className='mc-home-ask-mode'
          value={askMode}
          onChange={setAskMode}
          tabs={[
            { id: 'quick', label: 'Quick Answer' },
            { id: 'plan', label: 'Plan Mission' }
          ]}
        />
        <button type='submit' className='mc-v2-btn is-primary is-sm' disabled={!askPrompt.trim()}>
          <Send size={13} aria-hidden='true' />
          Ask
        </button>
      </form>

      <div className='mc-v2-kpi-grid'>
        <div className='mc-home-stat-slot'>
          <StatCard
            label='Waiting on you'
            value={waitingQueue.count}
            comparison={waitingQueue.count === 0 ? 'All clear right now' : 'Approvals, reviews & blocked'}
          />
          <button
            type='button'
            className='mc-home-stat-jump'
            onClick={() => document.getElementById('mc-waiting')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            Jump to queue <ArrowRight size={12} aria-hidden='true' />
          </button>
        </div>

        <div className='mc-home-stat-slot'>
          <StatCard
            label='Open missions'
            value={pulse.openMissions}
            delta={activityDeltaPct}
            comparison='7d activity vs prior'
            data={weekComparison.currentValues}
            previous={weekComparison.previousValues}
            labels={weekComparison.labels}
          />
          <button type='button' className='mc-home-stat-jump' onClick={() => onNavigate('tasks')}>
            Open board <ArrowRight size={12} aria-hidden='true' />
          </button>
        </div>

        <div className='mc-home-stat-slot'>
          <StatCard
            label='Live agents'
            value={onlineAgents}
            comparison={`${totalAgents > 0 ? `of ${totalAgents} · ` : ''}${agentSummary.activeAgents} busy`}
          />
          <button type='button' className='mc-home-stat-jump' onClick={() => onNavigate('agents')}>
            View agents <ArrowRight size={12} aria-hidden='true' />
          </button>
        </div>

        <div className='mc-home-stat-slot'>
          <StatCard
            label='Pipeline follow-ups'
            value={pipelineFollowUps ?? 0}
            comparison={
              pipeline.summary
                ? `${pipeline.summary.dueToday} due today · ${pipeline.summary.needsNudge} nudge`
                : pipeline.loading
                  ? 'Loading pipeline…'
                  : 'Pipeline unavailable'
            }
          />
          <button
            type='button'
            className='mc-home-stat-jump'
            onClick={() => onNavigate('pipeline', { pipelineTab: 'outreach' })}
          >
            Open outreach <ArrowRight size={12} aria-hidden='true' />
          </button>
        </div>
      </div>

      <div className='mc-home-bento'>
        <div className='mc-home-main'>
          <div className='mc-v2-card mc-home-waiting-card'>
            <WaitingOnYouPanel
              onOpenMission={(missionId, tab) => {
                if (tab === 'approvals') {
                  sessionStorage.setItem('mc-conv-tab', 'approvals')
                  onNavigate('conversations')
                } else {
                  onOpenWorkflow(missionId)
                }
              }}
              onQuickApproveAction={quickApproveAction}
              approvingActionId={approvingId}
            />
          </div>

          <CompareBars
            title='Mission audit activity'
            labels={weekComparison.labels}
            compare
            height={128}
            format={value => `${Math.round(value)}`}
            statLabels={['Peak day', 'Daily average']}
            describe={({ length }) => `audit events · ${length} days`}
            periods={[
              {
                id: 'this-week',
                label: 'Last 7d',
                range: `${weekComparison.currentDays[0]} – ${weekComparison.currentDays[6]}`,
                values: weekComparison.currentValues,
                days: weekComparison.currentDays
              },
              {
                id: 'prior-week',
                label: 'Prior 7d',
                range: `${weekComparison.previousDays[0]} – ${weekComparison.previousDays[6]}`,
                values: weekComparison.previousValues,
                days: weekComparison.previousDays
              }
            ]}
          />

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
                      <div className='mc-home-mission-lead'>
                        <StatusIcon status={missionStatusIcon(mission)} size={16} label={null} />
                        <div className='mc-home-mission-copy'>
                          <strong>{mission.title}</strong>
                          <small>{mission.objective || mission.template.replaceAll('_', ' ')}</small>
                        </div>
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
                        {hydrated ? relativeTimeShort(mission.updatedAt, nowMs) : 'Recent'}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </article>
        </div>

        <aside className='mc-home-rail' aria-label='Live agents and daily rhythm'>
          <div className='mc-home-rail-card'>
            <RingStats
              title='Live Agent Leaderboard'
              description={`${onlineAgents} ready · ${agentSummary.activeRunsCount} running`}
              size={128}
              thickness={10}
              rings={[
                { label: 'Integrity', value: agentSummary.integrityPct, goal: 100, format: v => `${Math.round(v)}%` },
                { label: 'Online', value: onlineAgents, goal: Math.max(1, totalAgents) },
                { label: 'Completed', value: completedCount, goal: totalMissionsCount }
              ]}
            />

            {leaderboardAgents.length > 0 && (
              <div className='mc-home-leaderboard'>
                {leaderboardAgents.map(agent => (
                  <button
                    key={agent.id}
                    type='button'
                    className='mc-home-agent-row'
                    onClick={() => onNavigate('workflows')}
                  >
                    <span className='mc-home-agent-dot' data-status={agent.status} aria-hidden='true' />
                    <span className='mc-home-agent-copy'>
                      <strong>{agent.name}</strong>
                      <small>{agent.department}</small>
                    </span>
                    <span className='mc-home-agent-stat'>
                      {agent.totalRuns} run{agent.totalRuns === 1 ? '' : 's'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <article className='mc-v2-card mc-home-rhythm-card'>
            <div className='mc-v2-card-head'>
              <div>
                <h2>Today&apos;s Agency Rhythm</h2>
                <p className='mc-v2-note'>Manila operational pulse and shortcuts.</p>
              </div>
            </div>

            <div className='mc-home-rhythm-metrics'>
              <div className='mc-home-rhythm-row'>
                <span>Active Hermes runs</span>
                <strong>{agentSummary.activeRunsCount}</strong>
              </div>
              <div className='mc-home-rhythm-row'>
                <span>Pipeline due today</span>
                <strong>{pipeline.summary ? pipeline.summary.dueToday : '—'}</strong>
              </div>
              <div className='mc-home-rhythm-row'>
                <span>Needs nudge</span>
                <strong>{pipeline.summary ? pipeline.summary.needsNudge : '—'}</strong>
              </div>
              <div className='mc-home-rhythm-row'>
                <span>Audit events (7d)</span>
                <strong>{weekComparison.currentTotal}</strong>
              </div>
            </div>

            <div className='mc-home-rhythm-links'>
              <button
                type='button'
                className='mc-home-rhythm-link'
                onClick={() => {
                  sessionStorage.setItem('mc-conv-tab', 'approvals')
                  onNavigate('conversations')
                }}
              >
                <MessageSquare size={14} aria-hidden='true' />
                <span>Approvals inbox</span>
                <ArrowRight size={13} aria-hidden='true' />
              </button>
              <button
                type='button'
                className='mc-home-rhythm-link'
                onClick={() => onNavigate('analytics')}
              >
                <BarChart3 size={14} aria-hidden='true' />
                <span>Analytics &amp; Spend</span>
                <ArrowRight size={13} aria-hidden='true' />
              </button>
              <button
                type='button'
                className='mc-home-rhythm-link'
                onClick={() => onNavigate('audit')}
              >
                <ScrollText size={14} aria-hidden='true' />
                <span>Audit log</span>
                <ArrowRight size={13} aria-hidden='true' />
              </button>
            </div>
          </article>
        </aside>
      </div>
    </section>
  )
}
