'use client'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { ArrowRight, Bell, Check, CheckCheck, RefreshCw, X } from 'lucide-react'

import { dueFollowUps, manilaToday } from '@/lib/client-desk/pipeline'
import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { boardOnlyDown } from '@/lib/mission-control/connection'
import { blockedSteps } from '@/lib/mission-control/missions'

import { emitMcToast, McPillTabs } from '../components/tokari-ui'
import { sendCapabilityCommand } from '../components/use-capabilities'
import { usePipelineSnapshot } from '../components/use-pipeline'
import { useMergedWaitingItems, type MergedWaitingItem } from '../components/waiting-on-you'
import type { McViewProps } from '../mc-view-types'
import { runActionDecision, useMissionControl } from '../mission-control-context'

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
  waiting?: MergedWaitingItem
  missionId?: string | null
}

const READ_STORAGE_KEY = 'mc-notif-read-ids'
const noSubscribe = () => () => {}

function loadReadIds(): Set<string> {
  if (typeof window === 'undefined') return new Set()

  try {
    const raw = window.localStorage.getItem(READ_STORAGE_KEY)

    if (!raw) return new Set()
    const parsed = JSON.parse(raw)

    return Array.isArray(parsed) ? new Set(parsed.filter(item => typeof item === 'string')) : new Set()
  } catch {
    return new Set()
  }
}

function saveReadIds(ids: Set<string>) {
  try {
    window.localStorage.setItem(READ_STORAGE_KEY, JSON.stringify([...ids].slice(-400)))
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function NotificationsView({ overview, connection, onNavigate, onOpenWorkflow }: McViewProps) {
  const {
    missionsData,
    runtime,
    runtimeUnavailable,
    busy,
    submitMissionCommand,
    refreshAll
  } = useMissionControl()

  const pipeline = usePipelineSnapshot()
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false)

  const [filter, setFilter] = useState<AlertCategory>('all')
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [refreshing, setRefreshing] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [rejectReason, setRejectReason] = useState('')

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate read IDs from localStorage after mount
    setReadIds(loadReadIds())
  }, [])

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearInterval(timer)
    }
  }, [])

  const { items: waitingItems, reload: reloadWaiting } = useMergedWaitingItems(hydrated ? nowMs : 0)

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
          meta: hydrated ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: 'Review in Approvals',
          onAction: () => {
            sessionStorage.setItem('mc-conv-tab', 'approvals')
            onNavigate('conversations')
          },
          waiting: item,
          missionId: item.missionId
        })
      } else if (item.kind === 'question') {
        out.push({
          id: `waiting:${item.key}`,
          category: 'approvals',
          severity: 'accent',
          badge: 'Question',
          title: item.title || item.question || 'Agent question',
          detail: item.question || item.context || 'Waiting for your answer.',
          meta: hydrated ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: item.missionId ? 'Open workflow' : 'Open Home',
          onAction: () => (item.missionId ? onOpenWorkflow(item.missionId) : onNavigate('home')),
          waiting: item,
          missionId: item.missionId
        })
      } else if (item.kind === 'spawn') {
        out.push({
          id: `waiting:${item.key}`,
          category: 'approvals',
          severity: 'warn',
          badge: 'Capability request',
          title: item.title || 'Pending capability spawn',
          detail: item.context || 'Agent requested a new capability approval.',
          meta: hydrated ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: 'Review in Agents',
          onAction: () => onNavigate('agents'),
          waiting: item,
          missionId: item.missionId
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
          meta: hydrated ? relativeTimeShort(item.createdAt, nowMs) : item.createdAt.slice(0, 10),
          actionLabel: item.missionId ? 'Open workflow' : 'Open Task Board',
          onAction: () => (item.missionId ? onOpenWorkflow(item.missionId) : onNavigate('tasks')),
          waiting: item,
          missionId: item.missionId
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
        onAction: () => onOpenWorkflow(entry.mission.id),
        missionId: entry.mission.id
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
  }, [
    connection,
    hydrated,
    missionsData,
    nowMs,
    onNavigate,
    onOpenWorkflow,
    overview,
    pipeline.snapshot,
    runtime,
    runtimeUnavailable,
    waitingItems
  ])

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

  const unreadCount = useMemo(
    () => alerts.filter(alert => !readIds.has(alert.id)).length,
    [alerts, readIds]
  )

  const activeAlert = useMemo(() => {
    if (visible.length === 0) return null

    if (selectedId) {
      const match = visible.find(alert => alert.id === selectedId)

      if (match) return match
    }

    return visible.find(alert => !readIds.has(alert.id)) ?? visible[0]
  }, [readIds, selectedId, visible])

  const markIds = useCallback((updater: (next: Set<string>) => void) => {
    setReadIds(prev => {
      const next = new Set(prev)

      updater(next)
      saveReadIds(next)

      return next
    })
  }, [])

  const advanceAfter = useCallback(
    (handledId: string) => {
      markIds(next => next.add(handledId))
      const currentIdx = visible.findIndex(item => item.id === handledId)

      const nextUnread = visible.find(
        (item, idx) => idx > currentIdx && item.id !== handledId && !readIds.has(item.id)
      )

      const fallback = visible.find(item => item.id !== handledId && !readIds.has(item.id)) ?? visible[currentIdx + 1] ?? null

      setSelectedId((nextUnread ?? fallback)?.id ?? null)
      setRejectReason('')
    },
    [markIds, readIds, visible]
  )

  const handleMarkAllRead = () => {
    markIds(next => {
      for (const alert of alerts) next.add(alert.id)
    })
    emitMcToast(`Marked ${alerts.length} alerts read`, 'ok')
  }

  const handleApproveAction = async (alert: AlertItem) => {
    const raw = alert.waiting?.rawAction

    if (!raw || decidingId) return
    setDecidingId(alert.id)

    const result = await runActionDecision(
      {
        command: 'approve',
        missionId: raw.mission_id,
        actionId: raw.id,
        title: raw.title,
        checklist: raw.checklist ?? []
      },
      {
        refresh: async () => {
          await refreshAll()
          await reloadWaiting()
        }
      }
    )

    setDecidingId(null)

    if (!result.ok) {
      emitMcToast(result.error || 'Could not approve action.', 'bad')

      return
    }

    emitMcToast(`Approved · ${raw.title}`, 'ok')
    advanceAfter(alert.id)
  }

  const handleRejectAction = async (alert: AlertItem) => {
    const raw = alert.waiting?.rawAction

    if (!raw || decidingId) return
    setDecidingId(alert.id)

    const result = await runActionDecision(
      {
        command: 'reject',
        missionId: raw.mission_id,
        actionId: raw.id,
        reason: rejectReason.trim() || 'Rejected from Notifications triage.'
      },
      {
        refresh: async () => {
          await refreshAll()
          await reloadWaiting()
        }
      }
    )

    setDecidingId(null)

    if (!result.ok) {
      emitMcToast(result.error || 'Could not reject action.', 'bad')

      return
    }

    emitMcToast(`Rejected · ${raw.title}`, 'warn')
    advanceAfter(alert.id)
  }

  const handleAcceptReview = async (alert: AlertItem) => {
    const w = alert.waiting

    if (!w?.missionId || !w.assignmentId || !w.assignmentVersion || busy) return
    setDecidingId(alert.id)

    const res = await submitMissionCommand({
      action: 'accept',
      missionId: w.missionId,
      assignmentId: w.assignmentId,
      expectedVersion: w.assignmentVersion
    })

    setDecidingId(null)

    if (!res.ok) {
      emitMcToast(res.error || 'Could not accept step.', 'bad')

      return
    }

    emitMcToast(`Accepted · ${alert.title}`, 'ok')
    await reloadWaiting()
    advanceAfter(alert.id)
  }

  const handleRetryBlocked = async (alert: AlertItem) => {
    const w = alert.waiting

    if (!w?.missionId || !w.assignmentId || !w.assignmentVersion || busy) return
    setDecidingId(alert.id)

    const res = await submitMissionCommand({
      action: 'retry',
      missionId: w.missionId,
      assignmentId: w.assignmentId,
      expectedVersion: w.assignmentVersion,
      note: w.lastError ? `Retried from Notifications after: ${w.lastError}`.slice(0, 3000) : 'Retried from Notifications.'
    })

    setDecidingId(null)

    if (!res.ok) {
      emitMcToast(res.error || 'Could not retry step.', 'bad')

      return
    }

    emitMcToast(`Retried · ${alert.title}`, 'ok')
    await reloadWaiting()
    advanceAfter(alert.id)
  }

  const handleDecideSpawn = async (alert: AlertItem, approve: boolean) => {
    const requestId = alert.waiting?.requestId

    if (!requestId || decidingId) return
    setDecidingId(alert.id)

    try {
      await sendCapabilityCommand({ action: 'decide', runId: requestId, approve })
      emitMcToast(approve ? `Approved · ${alert.title}` : `Declined · ${alert.title}`, approve ? 'ok' : 'warn')
      window.dispatchEvent(new Event('mc-missions-changed'))
      await reloadWaiting()
      advanceAfter(alert.id)
    } catch (cause) {
      emitMcToast(cause instanceof Error ? cause.message : 'Could not save decision.', 'bad')
    } finally {
      setDecidingId(null)
    }
  }

  const handleRefresh = useCallback(async () => {
    setRefreshing(true)
    await Promise.allSettled([refreshAll(), pipeline.refresh(), reloadWaiting()])
    setRefreshing(false)
  }, [pipeline, refreshAll, reloadWaiting])

  const pillToneFor = (severity: AlertItem['severity']) =>
    severity === 'bad' ? 'bad' : severity === 'warn' ? 'wait' : severity === 'accent' ? 'accent' : undefined

  return (
    <section className='mc-v2-page' aria-label='Notifications'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Track</span>
          <h1>Notifications</h1>
          <p>
            {alerts.length === 0
              ? 'All clear. Nothing requires your attention right now.'
              : `${unreadCount} unread of ${alerts.length} active alert${alerts.length === 1 ? '' : 's'} across approvals, pipeline, missions, and system health.`}
          </p>
        </div>

        <div className='mc-ts-actions'>
          <button
            type='button'
            className='mc-v2-btn'
            disabled={alerts.length === 0 || unreadCount === 0}
            onClick={handleMarkAllRead}
          >
            <CheckCheck size={14} aria-hidden='true' />
            Mark all read
          </button>
          <button type='button' className='mc-v2-btn' disabled={refreshing} onClick={() => void handleRefresh()}>
            <RefreshCw size={14} className={refreshing ? 'mc-v2-spin' : undefined} aria-hidden='true' />
            Refresh
          </button>
        </div>
      </header>

      <McPillTabs<AlertCategory>
        layoutId='mc-notif-filter'
        ariaLabel='Filter alerts by category'
        value={filter}
        onChange={next => {
          setFilter(next)
          setSelectedId(null)
        }}
        tabs={[
          { id: 'all', label: 'All', count: counts.all },
          { id: 'approvals', label: 'Approvals', count: counts.approvals },
          { id: 'pipeline', label: 'Pipeline', count: counts.pipeline },
          { id: 'missions', label: 'Missions', count: counts.missions },
          { id: 'system', label: 'System', count: counts.system }
        ]}
      />

      {visible.length === 0 ? (
        <article className='mc-v2-card'>
          <div className='mc-v2-empty'>
            <Bell size={20} aria-hidden='true' />
            <strong>No alerts in {filter === 'all' ? 'your feed' : filter}</strong>
            <p className='mc-v2-note'>
              {pipeline.error && filter === 'pipeline'
                ? pipeline.error
                : 'New approvals, overdue follow-ups, blocked steps, and system notices appear here automatically.'}
            </p>
          </div>
        </article>
      ) : (
        <div className='mc-ts-split'>
          <div className='mc-ts-master' role='listbox' aria-label='Alerts list'>
            {visible.map(alert => {
              const isSelected = activeAlert?.id === alert.id
              const isRead = readIds.has(alert.id)

              return (
                <button
                  key={alert.id}
                  type='button'
                  role='option'
                  aria-selected={isSelected}
                  className={`mc-ts-master-item${isSelected ? ' is-selected' : ''}${isRead ? ' is-read' : ''}`}
                  data-severity={alert.severity}
                  onClick={() => {
                    setSelectedId(alert.id)
                    setRejectReason('')
                  }}
                >
                  <div className='mc-ts-alert-top'>
                    {!isRead && <span className='mc-ts-unread-dot' aria-label='Unread' />}
                    <span className='mc-v2-pill' data-tone={pillToneFor(alert.severity)}>
                      {alert.badge}
                    </span>
                    <span className='mc-v2-note mc-ts-push-right'>{alert.meta}</span>
                  </div>
                  <strong>{alert.title}</strong>
                  <p className='mc-ts-master-snippet'>{alert.detail}</p>
                </button>
              )
            })}
          </div>

          {activeAlert && (
            <article className='mc-v2-card mc-ts-detail'>
              <div className='mc-ts-detail-head'>
                <div className='mc-ts-alert-top'>
                  <span className='mc-v2-pill' data-tone={pillToneFor(activeAlert.severity)}>
                    {activeAlert.badge}
                  </span>
                  <span className='mc-v2-pill'>{activeAlert.category}</span>
                  <span className='mc-v2-note'>{activeAlert.meta}</span>
                </div>
                <button
                  type='button'
                  className='mc-v2-btn is-sm is-ghost'
                  onClick={() =>
                    markIds(next => {
                      if (next.has(activeAlert.id)) next.delete(activeAlert.id)
                      else next.add(activeAlert.id)
                    })
                  }
                >
                  {readIds.has(activeAlert.id) ? 'Mark unread' : 'Mark read'}
                </button>
              </div>

              <div className='mc-ts-detail-body'>
                <h2>{activeAlert.title}</h2>
                <p className='mc-ts-detail-copy'>{activeAlert.detail}</p>

                {activeAlert.waiting?.kind === 'action' && activeAlert.waiting.checklist && activeAlert.waiting.checklist.length > 0 && (
                  <div className='mc-ts-detail-box'>
                    <h3>Approval checklist</h3>
                    <ul className='mc-ts-checklist'>
                      {activeAlert.waiting.checklist.map((step, idx) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeAlert.waiting?.kind === 'blocked' && activeAlert.waiting.lastError && (
                  <div className='mc-ts-detail-box is-danger'>
                    <h3>Latest error</h3>
                    <p>{activeAlert.waiting.lastError}</p>
                  </div>
                )}

                {activeAlert.waiting?.kind === 'action' && activeAlert.waiting.approval === 'ready' && activeAlert.waiting.rawAction && (
                  <label className='mc-ts-field'>
                    Rejection note (optional)
                    <input
                      type='text'
                      value={rejectReason}
                      onChange={event => setRejectReason(event.target.value)}
                      placeholder='Explain why if rejecting this action…'
                    />
                  </label>
                )}
              </div>

              <div className='mc-ts-detail-actions'>
                {activeAlert.waiting?.kind === 'action' && activeAlert.waiting.approval === 'ready' && activeAlert.waiting.rawAction && (
                  <>
                    <button
                      type='button'
                      className='mc-v2-btn is-primary is-sm'
                      disabled={decidingId === activeAlert.id}
                      onClick={() => void handleApproveAction(activeAlert)}
                    >
                      <Check size={14} aria-hidden='true' />
                      {decidingId === activeAlert.id ? 'Working…' : 'Approve'}
                    </button>
                    <button
                      type='button'
                      className='mc-v2-btn is-danger is-sm'
                      disabled={decidingId === activeAlert.id}
                      onClick={() => void handleRejectAction(activeAlert)}
                    >
                      <X size={14} aria-hidden='true' />
                      Reject
                    </button>
                  </>
                )}

                {activeAlert.waiting?.kind === 'review' && activeAlert.waiting.assignmentId && activeAlert.waiting.assignmentVersion && (
                  <button
                    type='button'
                    className='mc-v2-btn is-primary is-sm'
                    disabled={decidingId === activeAlert.id || busy}
                    onClick={() => void handleAcceptReview(activeAlert)}
                  >
                    <Check size={14} aria-hidden='true' />
                    {decidingId === activeAlert.id ? 'Accepting…' : 'Accept step'}
                  </button>
                )}

                {activeAlert.waiting?.kind === 'blocked' && activeAlert.waiting.canRetry && (
                  <button
                    type='button'
                    className='mc-v2-btn is-primary is-sm'
                    disabled={decidingId === activeAlert.id || busy}
                    onClick={() => void handleRetryBlocked(activeAlert)}
                  >
                    <RefreshCw size={14} aria-hidden='true' />
                    {decidingId === activeAlert.id ? 'Retrying…' : 'Retry step'}
                  </button>
                )}

                {activeAlert.waiting?.kind === 'spawn' && activeAlert.waiting.requestId && (
                  <>
                    <button
                      type='button'
                      className='mc-v2-btn is-primary is-sm'
                      disabled={decidingId === activeAlert.id}
                      onClick={() => void handleDecideSpawn(activeAlert, true)}
                    >
                      <Check size={14} aria-hidden='true' />
                      Approve
                    </button>
                    <button
                      type='button'
                      className='mc-v2-btn is-danger is-sm'
                      disabled={decidingId === activeAlert.id}
                      onClick={() => void handleDecideSpawn(activeAlert, false)}
                    >
                      <X size={14} aria-hidden='true' />
                      Decline
                    </button>
                  </>
                )}

                <button type='button' className='mc-v2-btn is-sm' onClick={activeAlert.onAction}>
                  {activeAlert.actionLabel}
                  <ArrowRight size={13} aria-hidden='true' />
                </button>
              </div>
            </article>
          )}
        </div>
      )}
    </section>
  )
}
