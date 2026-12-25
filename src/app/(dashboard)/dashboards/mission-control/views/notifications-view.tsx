'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ArrowRight, Bell, RefreshCw } from 'lucide-react'

import { dueFollowUps, manilaToday } from '@/lib/client-desk/pipeline'
import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { boardOnlyDown } from '@/lib/mission-control/connection'
import { blockedSteps } from '@/lib/mission-control/missions'

import { usePipelineSnapshot } from '../components/use-pipeline'
import { useMergedWaitingItems } from '../components/waiting-on-you'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'

import './track-system.css'

type AlertCategory = 'all' | 'approvals' | 'pipeline' | 'missions' | 'system'

type AlertItem = {
  id: string
  category: Exclude<AlertCategory, 'all'>
  severity: 'bad' | 'warn' | 'accent' | 'neutral'
  badge: string
  title: string
  detail: string
  meta: string
  actionLabel: string
  onAction: () => void
}

const FILTER_OPTIONS: { id: AlertCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'missions', label: 'Missions' },
  { id: 'system', label: 'System' }
]

export function NotificationsView({ overview, connection, onNavigate, onOpenWorkflow }: McViewProps) {
  const { missionsData, runtime, runtimeUnavailable, refreshAll } = useMissionControl()
  const pipeline = usePipelineSnapshot()
  const [filter, setFilter] = useState<AlertCategory>('all')
  const [nowMs, setNowMs] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [])

  const { items: waitingItems, reload: reloadWaiting } = useMergedWaitingItems(nowMs)

  const alerts = useMemo<AlertItem[]>(() => {
    const out: AlertItem[] = []
    const coveredAssignments = new Set<string>()
    const missions = missionsData?.missions ?? []
    const today = manilaToday()

    // 1. System / Hermes health alerts
    const boardDown = boardOnlyDown(overview, runtime)

    const hermesDegraded =
      !boardDown &&
      (runtimeUnavailable ||
        runtime?.status === 'unavailable' ||
        runtime?.status === 'stale' ||
        Boolean(overview?.stale) ||
        overview?.status === 'error' ||
        overview?.status === 'disconnected')

    if (boardDown) {
      out.push({
        id: 'system:board',
        category: 'system',
        severity: 'warn',
        badge: 'System',
        title: 'Kanban board bridge unavailable',
        detail: connection || 'Hermes worker is polling normally, while the optional board feed is offline.',
        meta: 'Live check',
        actionLabel: 'Open Settings',
        onAction: () => onNavigate('settings')
      })
    } else if (hermesDegraded) {
      out.push({
        id: 'system:hermes',
        category: 'system',
        severity: 'bad',
        badge: 'System',
        title: 'Hermes runtime issue',
        detail: connection || 'Live worker status is degraded. Check runtime limits and connector state.',
        meta: 'Live check',
        actionLabel: 'Open Settings',
        onAction: () => onNavigate('settings')
      })
    }

    // 2. Waiting on you items (approvals, questions, spawns, reviews, blocked)
    for (const item of waitingItems) {
      if (item.assignmentId) coveredAssignments.add(item.assignmentId)

      if (item.kind === 'action') {
        out.push({
          id: `waiting:${item.key}`,
          category: 'approvals',
          severity: 'accent',
          badge: 'Approval',
          title: item.title || 'Pending owner approval',
          detail: item.missionTitle
            ? `${item.missionTitle}${item.context ? ` · ${item.context}` : ''}`
            : item.context || 'Outbound action waiting for your approval.',
          meta: nowMs > 0 ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: 'Review approval',
          onAction: () => onNavigate('conversations')
        })
      } else if (item.kind === 'question') {
        out.push({
          id: `waiting:${item.key}`,
          category: 'approvals',
          severity: 'accent',
          badge: 'Question',
          title: item.title || item.question || 'Agent question',
          detail: item.question || item.context || 'Waiting for your answer.',
          meta: nowMs > 0 ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: item.missionId ? 'Open workflow' : 'Open Home',
          onAction: () => (item.missionId ? onOpenWorkflow(item.missionId) : onNavigate('home'))
        })
      } else if (item.kind === 'spawn') {
        out.push({
          id: `waiting:${item.key}`,
          category: 'approvals',
          severity: 'warn',
          badge: 'Capability request',
          title: item.title || 'Pending capability spawn',
          detail: item.context || 'Agent requested a new capability approval.',
          meta: nowMs > 0 ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: 'Review in Agents',
          onAction: () => onNavigate('agents')
        })
      } else {
        out.push({
          id: `waiting:${item.key}`,
          category: 'missions',
          severity: item.kind === 'blocked' ? 'bad' : 'warn',
          badge: item.kind === 'blocked' ? (item.isReturned ? 'Returned' : 'Blocked') : 'Review',
          title: item.title || item.missionTitle || 'Mission step needs attention',
          detail:
            item.reason ||
            item.lastError ||
            (item.missionTitle ? `Mission: ${item.missionTitle}` : 'Open workflow to inspect.'),
          meta: nowMs > 0 ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: item.missionId ? 'Open workflow' : 'Open Task Board',
          onAction: () => (item.missionId ? onOpenWorkflow(item.missionId) : onNavigate('tasks'))
        })
      }
    }

    // 3. Blocked / returned mission assignments not already included above
    for (const entry of blockedSteps(missions)) {
      if (coveredAssignments.has(entry.assignment.id)) continue

      out.push({
        id: `mission:${entry.assignment.id}`,
        category: 'missions',
        severity: entry.assignment.status === 'blocked' ? 'bad' : 'warn',
        badge: entry.assignment.status === 'blocked' ? 'Blocked' : 'Returned',
        title: `${entry.mission.title} · ${entry.assignment.title}`,
        detail: entry.reason || `Assigned to ${entry.assignment.assignee}.`,
        meta: entry.assignment.dueAt ? `Due ${entry.assignment.dueAt.slice(0, 10)}` : entry.assignment.assignee,
        actionLabel: 'Open workflow',
        onAction: () => onOpenWorkflow(entry.mission.id)
      })
    }

    // 4. Overdue and due-today Pipeline follow-ups
    for (const row of dueFollowUps(pipeline.snapshot?.outreach ?? [], today)) {
      const overdue = Boolean(row.nextActionOn && row.nextActionOn < today)

      out.push({
        id: `pipeline:${row.id}`,
        category: 'pipeline',
        severity: overdue ? 'bad' : 'warn',
        badge: overdue ? 'Overdue' : 'Due today',
        title: `${row.name}${row.company ? ` (${row.company})` : ''}`,
        detail: row.nextAction || 'Follow up on outreach thread.',
        meta: row.nextActionOn || today,
        actionLabel: 'Open Outreach',
        onAction: () => onNavigate('pipeline', { pipelineTab: 'outreach' })
      })
    }

    return out
  }, [connection, missionsData, nowMs, onNavigate, onOpenWorkflow, overview, pipeline.snapshot, runtime, runtimeUnavailable, waitingItems])

  const counts = useMemo(() => {
    const map: Record<AlertCategory, number> = {
      all: alerts.length,
      approvals: 0,
      pipeline: 0,
      missions: 0,
      system: 0
    }

    for (const alert of alerts) map[alert.category] += 1

    return map
  }, [alerts])

  const visible = useMemo(
    () => (filter === 'all' ? alerts : alerts.filter(alert => alert.category === filter)),
    [alerts, filter]
  )

  const handleRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.allSettled([refreshAll(), pipeline.refresh(), reloadWaiting()])
    setRefreshing(false)
  }, [pipeline, refreshAll, reloadWaiting])

  return (
    <section className='mc-v2-page' aria-label='Notifications'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Track</span>
          <h1>Notifications</h1>
          <p>
            {alerts.length === 0
              ? 'All clear. Nothing requires your attention right now.'
              : `${alerts.length} active alert${alerts.length === 1 ? '' : 's'} across approvals, pipeline, missions, and system health.`}
          </p>
        </div>

        <div className='mc-ts-actions'>
          <button type='button' className='mc-v2-btn' disabled={refreshing} onClick={() => void handleRefresh()}>
            <RefreshCw size={14} className={refreshing ? 'mc-v2-spin' : undefined} aria-hidden='true' />
            Refresh
          </button>
        </div>
      </header>

      <div className='mc-ts-chips' role='group' aria-label='Filter alerts by category'>
        {FILTER_OPTIONS.map(option => (
          <button
            key={option.id}
            type='button'
            className='mc-ts-chip'
            aria-pressed={filter === option.id}
            onClick={() => setFilter(option.id)}
          >
            <span>{option.label}</span>
            <span className='mc-ts-chip-count'>{counts[option.id]}</span>
          </button>
        ))}
      </div>

      <article className='mc-v2-card'>
        {visible.length === 0 ? (
          <div className='mc-v2-empty'>
            <Bell size={20} aria-hidden='true' />
            <strong>No alerts in {filter === 'all' ? 'your feed' : filter}</strong>
            <p className='mc-v2-note'>
              {pipeline.error && filter === 'pipeline'
                ? pipeline.error
                : 'New approvals, overdue follow-ups, blocked steps, and system notices appear here automatically.'}
            </p>
          </div>
        ) : (
          <ul className='mc-ts-alert-list'>
            {visible.map(alert => {
              const pillTone =
                alert.severity === 'bad'
                  ? 'bad'
                  : alert.severity === 'warn'
                    ? 'wait'
                    : alert.severity === 'accent'
                      ? 'accent'
                      : undefined

              return (
                <li key={alert.id} className='mc-ts-alert-row' data-severity={alert.severity}>
                  <div className='mc-ts-alert-body'>
                    <div className='mc-ts-alert-top'>
                      <span className='mc-v2-pill' data-tone={pillTone}>
                        {alert.badge}
                      </span>
                      <span className='mc-v2-note'>{alert.meta}</span>
                    </div>
                    <strong>{alert.title}</strong>
                    <p>{alert.detail}</p>
                  </div>

                  <button type='button' className='mc-v2-btn is-sm' onClick={alert.onAction}>
                    {alert.actionLabel}
                    <ArrowRight size={13} aria-hidden='true' />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </article>
    </section>
  )
}
