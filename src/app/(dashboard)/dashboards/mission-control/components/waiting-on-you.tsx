'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'

import { ArrowRight, Check, MessageSquare } from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { WaitingItem, WaitingOnYou } from '@/lib/mission-control/always-on-types'
import { blockedSteps } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'

import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import { formatErrorCode, getLatestBlockReason } from '../today-triage-card'
import { isNotApplied, requestAlwaysOn, type ResourceState } from './always-on-api'
import { ANSWER_MAX_CHARS, waitingKindLabel } from './always-on-format'
import { sendCapabilityCommand, useCapabilities } from './use-capabilities'

import './always-on.css'

// One shared copy of GET /api/mission-control/waiting: the header count and the Overview queue read the
// same answer, so the number in the header always matches the list it opens.
let shared: ResourceState<WaitingOnYou> = { status: 'loading', data: null, error: '' }
const listeners = new Set<() => void>()
let inflight: Promise<void> | null = null
let again = false
let loadedAt = 0

function publish(next: ResourceState<WaitingOnYou>) {
  shared = next
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/** Loads the queue; several callers at once share one request, and a forced reload runs after it. */
export function reloadWaiting(force = false): Promise<void> {
  if (inflight) {
    if (force) again = true

    return inflight
  }

  if (!force && Date.now() - loadedAt < 1_500) return Promise.resolve()

  inflight = (async () => {
    try {
      publish({ status: 'ready', data: await requestAlwaysOn<WaitingOnYou>('/api/mission-control/waiting'), error: '' })
    } catch (cause) {
      if (isNotApplied(cause)) publish({ status: 'unavailable', data: null, error: '' })
      else {
        const error = cause instanceof Error ? cause.message : 'Waiting on you is unavailable right now.'

        publish(shared.data ? { ...shared, error } : { status: 'error', data: null, error })
      }
    } finally {
      loadedAt = Date.now()
      inflight = null

      if (again) {
        again = false
        void reloadWaiting(true)
      }
    }
  })()

  return inflight
}

/** The Waiting on you queue, refreshed whenever missions or approvals change on the dashboard. */
export function useWaitingOnYou() {
  const { missionsData, actionsInbox } = useMissionControl()

  const state = useSyncExternalStore(
    subscribe,
    () => shared,
    () => shared
  )

  const signature = useMemo(
    () =>
      [
        (missionsData?.missions ?? []).map(m => `${m.id}:${m.version}`).join(','),
        (actionsInbox?.actions ?? []).map(a => `${a.id}:${a.status}`).join(',')
      ].join('|'),
    [missionsData, actionsInbox]
  )

  useEffect(() => {
    void reloadWaiting()
  }, [signature])

  return { ...state, reload: () => reloadWaiting(true) }
}

export type MergedWaitingKind = 'question' | 'action' | 'review' | 'blocked' | 'spawn'

type RawWaitingItem = WaitingItem & {
  assignmentId?: string | null
  stepTitle?: string | null
  reason?: string | null
  lastError?: string | null
  canRetry?: boolean
  requestId?: string | null
  capabilityId?: string | null
  capabilityName?: string | null
  requestedBy?: string | null
}

export type MergedWaitingItem = {
  key: string
  kind: MergedWaitingKind
  id: string
  missionId: string | null
  missionTitle: string | null
  missionVersion: number | null
  engagementId: string | null
  client: string | null
  title: string | null
  question: string | null
  options: string[] | null
  context: string | null
  assignee: string | null
  actionType: string | null
  createdAt: string
  expiresAt: string | null
  actionId?: string
  checklist?: string[]
  canQuickApprove?: boolean
  rawAction?: ExtendedMissionAction
  assignmentId?: string
  assignmentVersion?: number
  isReturned?: boolean
  canRetry?: boolean
  lastError?: string | null
  reason?: string | null
  requestId?: string
}

/**
 * Unified "Waiting on you" feed: merges /api/mission-control/waiting with missionsData blocked/review
 * steps, actionsInbox pending actions, and capabilities pending spawns so nothing disappears when a
 * migration hasn't rolled out yet. Deduped by kind + canonical ID.
 */
export function useMergedWaitingItems(nowMs = 0) {
  const { missionsData, actionsInbox, findLatestAttempt } = useMissionControl()
  const waitingQueue = useWaitingOnYou()
  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const latestMissionUpdate = useMemo(
    () => missions.reduce((latest, m) => (m.updatedAt > latest ? m.updatedAt : latest), ''),
    [missions]
  )

  const { overview: capabilities, reload: reloadCapabilities } = useCapabilities(latestMissionUpdate)

  const items = useMemo(() => {
    const out: MergedWaitingItem[] = []
    const seen = new Set<string>()
    const missionMap = new Map(missions.map(m => [m.id, m]))
    const engagementMap = new Map((missionsData?.engagements ?? []).map(e => [e.id, e]))
    const actionMap = new Map((actionsInbox?.actions ?? []).map(a => [a.id, a]))

    const assignmentLookup = new Map<
      string,
      { mission: (typeof missions)[number]; assignment: (typeof missions)[number]['assignments'][number] }
    >()

    for (const mission of missions) {
      for (const assignment of mission.assignments) {
        assignmentLookup.set(assignment.id, { mission, assignment })
      }
    }

    const push = (item: MergedWaitingItem) => {
      if (seen.has(item.key)) return
      seen.add(item.key)
      out.push(item)
    }

    for (const raw of (waitingQueue.data?.items ?? []) as RawWaitingItem[]) {
      const kind = raw.kind as string

      if (kind === 'question') {
        push({
          key: `question:${raw.id}`,
          kind: 'question',
          id: raw.id,
          missionId: raw.missionId,
          missionTitle: raw.missionTitle,
          missionVersion: raw.missionId ? (missionMap.get(raw.missionId)?.version ?? null) : null,
          engagementId: raw.engagementId,
          client: raw.client,
          title: raw.title,
          question: raw.question,
          options: raw.options,
          context: raw.context,
          assignee: raw.assignee,
          actionType: raw.actionType,
          createdAt: raw.createdAt,
          expiresAt: raw.expiresAt
        })
      } else if (kind === 'action') {
        const rawAction = actionMap.get(raw.id)
        const actionType = raw.actionType ?? rawAction?.action_type ?? 'clickup_kickoff'
        const connector = actionsInbox?.connectors?.find(c => c.actionType === actionType)
        const connectorEnabled = connector?.enabled ?? Boolean(actionsInbox?.enabled)
        const isHighRisk = actionType === 'invoice_draft' || actionType === 'contract_send'

        push({
          key: `action:${raw.id}`,
          kind: 'action',
          id: raw.id,
          missionId: raw.missionId ?? rawAction?.mission_id ?? null,
          missionTitle: raw.missionTitle ?? (raw.missionId ? missionMap.get(raw.missionId)?.title ?? null : null),
          missionVersion: raw.missionId ? (missionMap.get(raw.missionId)?.version ?? null) : null,
          engagementId: raw.engagementId,
          client: raw.client,
          title: raw.title ?? rawAction?.title ?? 'Action to approve',
          question: raw.question,
          options: null,
          context: raw.context ?? rawAction?.destination ?? null,
          assignee: raw.assignee,
          actionType,
          createdAt: raw.createdAt,
          expiresAt: raw.expiresAt ?? rawAction?.expires_at ?? null,
          actionId: raw.id,
          checklist: rawAction?.checklist,
          canQuickApprove: Boolean(rawAction) && connectorEnabled && !isHighRisk,
          rawAction
        })
      } else if (kind === 'review') {
        const assignmentId = raw.assignmentId ?? raw.id
        const found = assignmentLookup.get(assignmentId)

        push({
          key: `review:${assignmentId}`,
          kind: 'review',
          id: raw.id,
          missionId: raw.missionId ?? found?.mission.id ?? null,
          missionTitle: raw.missionTitle ?? found?.mission.title ?? null,
          missionVersion: found?.mission.version ?? (raw.missionId ? (missionMap.get(raw.missionId)?.version ?? null) : null),
          engagementId: raw.engagementId ?? found?.mission.engagementId ?? null,
          client: raw.client,
          title: raw.title ?? found?.assignment.title ?? 'Step to review',
          question: null,
          options: null,
          context: raw.context ?? found?.assignment.artifact?.summary ?? null,
          assignee: raw.assignee ?? found?.assignment.assignee ?? null,
          actionType: null,
          createdAt: raw.createdAt,
          expiresAt: raw.expiresAt,
          assignmentId,
          assignmentVersion: found?.assignment.version
        })
      } else if (kind === 'blocked') {
        const assignmentId = raw.assignmentId ?? raw.id
        const found = assignmentLookup.get(assignmentId)
        const mission = found?.mission ?? (raw.missionId ? missionMap.get(raw.missionId) : undefined)
        const assignment = found?.assignment
        const attempt = findLatestAttempt(assignmentId)
        const errorCodeLabel = formatErrorCode(attempt?.errorCode)
        const fallbackReason = mission ? getLatestBlockReason(mission, assignmentId) : null

        push({
          key: `blocked:${assignmentId}`,
          kind: 'blocked',
          id: raw.id,
          missionId: raw.missionId ?? mission?.id ?? null,
          missionTitle: raw.missionTitle ?? mission?.title ?? null,
          missionVersion: mission?.version ?? null,
          engagementId: raw.engagementId ?? mission?.engagementId ?? null,
          client:
            raw.client ??
            (mission?.engagementId ? engagementMap.get(mission.engagementId)?.client ?? null : null),
          title: raw.stepTitle ?? raw.title ?? assignment?.title ?? 'Blocked step',
          question: null,
          options: null,
          context: raw.context,
          assignee: raw.assignee ?? assignment?.assignee ?? null,
          actionType: null,
          createdAt: raw.createdAt,
          expiresAt: raw.expiresAt ?? null,
          assignmentId,
          assignmentVersion: assignment?.version,
          isReturned: assignment?.status === 'returned',
          canRetry:
            raw.canRetry ??
            Boolean(assignment && assignment.status === 'blocked' && assignment.executionMode === 'worker'),
          lastError: raw.lastError ?? errorCodeLabel ?? raw.reason ?? fallbackReason,
          reason: raw.reason ?? fallbackReason
        })
      } else if (kind === 'spawn') {
        const requestId = raw.requestId ?? raw.id

        push({
          key: `spawn:${requestId}`,
          kind: 'spawn',
          id: raw.id,
          missionId: raw.missionId,
          missionTitle: raw.missionTitle ?? (raw.missionId ? missionMap.get(raw.missionId)?.title ?? null : null),
          missionVersion: raw.missionId ? (missionMap.get(raw.missionId)?.version ?? null) : null,
          engagementId: raw.engagementId,
          client: raw.client,
          title: raw.capabilityName ?? raw.title ?? 'Task agent request',
          question: null,
          options: null,
          context: raw.reason ?? raw.context,
          assignee: raw.requestedBy ?? raw.assignee,
          actionType: null,
          createdAt: raw.createdAt,
          expiresAt: raw.expiresAt ?? null,
          reason: raw.reason ?? raw.context,
          requestId
        })
      }
    }

    // Fallback: pending unexpired connector actions
    for (const action of actionsInbox?.actions ?? []) {
      if (action.status !== 'pending') continue
      if (nowMs > 0 && new Date(action.expires_at).getTime() <= nowMs) continue
      const actionType = action.action_type || 'clickup_kickoff'
      const connector = actionsInbox?.connectors?.find(c => c.actionType === actionType)
      const connectorEnabled = connector?.enabled ?? Boolean(actionsInbox?.enabled)
      const isHighRisk = actionType === 'invoice_draft' || actionType === 'contract_send'
      const mission = missionMap.get(action.mission_id)

      push({
        key: `action:${action.id}`,
        kind: 'action',
        id: action.id,
        missionId: action.mission_id,
        missionTitle: mission?.title ?? null,
        missionVersion: mission?.version ?? null,
        engagementId: mission?.engagementId ?? null,
        client: mission?.engagementId ? (engagementMap.get(mission.engagementId)?.client ?? null) : null,
        title: action.title,
        question: null,
        options: null,
        context: action.destination || actionType.replaceAll('_', ' ') || 'External connector',
        assignee: null,
        actionType,
        createdAt: action.updated_at,
        expiresAt: action.expires_at,
        actionId: action.id,
        checklist: action.checklist,
        canQuickApprove: connectorEnabled && !isHighRisk,
        rawAction: action
      })
    }

    // Fallback: submitted steps waiting for review in active missions
    for (const mission of missions) {
      if (mission.lifecycle !== 'active') continue

      for (const assignment of mission.assignments) {
        if (assignment.status !== 'submitted') continue

        push({
          key: `review:${assignment.id}`,
          kind: 'review',
          id: assignment.id,
          missionId: mission.id,
          missionTitle: mission.title,
          missionVersion: mission.version,
          engagementId: mission.engagementId,
          client: mission.engagementId ? (engagementMap.get(mission.engagementId)?.client ?? null) : null,
          title: assignment.title,
          question: null,
          options: null,
          context: assignment.artifact?.summary ?? `${mission.title} · ${assignment.department}`,
          assignee: assignment.assignee,
          actionType: null,
          createdAt: mission.updatedAt,
          expiresAt: null,
          assignmentId: assignment.id,
          assignmentVersion: assignment.version
        })
      }
    }

    // Fallback: blocked & returned steps from missionsData
    for (const { mission, assignment, reason } of blockedSteps(missions)) {
      const attempt = findLatestAttempt(assignment.id)
      const errorCodeLabel = formatErrorCode(attempt?.errorCode)

      const lastError =
        reason && errorCodeLabel && !reason.toLowerCase().includes(errorCodeLabel.toLowerCase())
          ? `${errorCodeLabel}: ${reason}`
          : reason || errorCodeLabel

      push({
        key: `blocked:${assignment.id}`,
        kind: 'blocked',
        id: assignment.id,
        missionId: mission.id,
        missionTitle: mission.title,
        missionVersion: mission.version,
        engagementId: mission.engagementId,
        client: mission.engagementId ? (engagementMap.get(mission.engagementId)?.client ?? null) : null,
        title: assignment.title,
        question: null,
        options: null,
        context: `${mission.title} · ${assignment.department}`,
        assignee: assignment.assignee,
        actionType: null,
        createdAt: mission.updatedAt,
        expiresAt: null,
        assignmentId: assignment.id,
        assignmentVersion: assignment.version,
        isReturned: assignment.status === 'returned',
        canRetry: assignment.status === 'blocked' && assignment.executionMode === 'worker',
        lastError,
        reason
      })
    }

    // Fallback: pending task-agent spawn requests from capabilities
    for (const request of capabilities?.requests ?? []) {
      const mission = missionMap.get(request.missionId)

      push({
        key: `spawn:${request.id}`,
        kind: 'spawn',
        id: request.id,
        missionId: request.missionId,
        missionTitle: request.missionTitle || mission?.title || null,
        missionVersion: mission?.version ?? null,
        engagementId: mission?.engagementId ?? null,
        client: mission?.engagementId ? (engagementMap.get(mission.engagementId)?.client ?? null) : null,
        title: request.capabilityTitle,
        question: null,
        options: null,
        context: request.instruction,
        assignee: request.requestedBy,
        actionType: null,
        createdAt: request.createdAt,
        expiresAt: null,
        reason: request.instruction,
        requestId: request.id
      })
    }

    return out
  }, [actionsInbox, capabilities, findLatestAttempt, missions, missionsData?.engagements, nowMs, waitingQueue.data?.items])

  const reloadAll = async () => {
    await waitingQueue.reload()
    reloadCapabilities()
  }

  return {
    items,
    count: items.length,
    status: waitingQueue.status,
    error: waitingQueue.error,
    reload: reloadAll
  }
}

function QuestionCard({ item, onAnswered }: { item: MergedWaitingItem; onAnswered: (text: string) => void }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function answer(value: string) {
    const trimmed = value.trim()

    if (!trimmed || sending) return
    setSending(trimmed)
    setError('')

    try {
      await requestAlwaysOn('/api/mission-control/waiting', { action: 'answer', requestId: item.id, answer: trimmed })
      setText('')
      onAnswered(item.question ?? item.title ?? 'your question')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The answer could not be saved.')
    } finally {
      setSending(null)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void answer(text)
  }

  return (
    <div className='mc-ao-question'>
      <p className='mc-ao-question-text'>{item.question || item.title}</p>
      {item.context && <p className='mc-ao-row-note'>{item.context}</p>}
      {item.options && item.options.length > 0 && (
        <div className='mc-ao-options' role='group' aria-label='Answer options'>
          {item.options.map(option => (
            <button
              key={option}
              type='button'
              className='mc-btn-secondary'
              disabled={Boolean(sending)}
              onClick={() => void answer(option)}
            >
              {sending === option ? 'Sending…' : option}
            </button>
          ))}
        </div>
      )}
      <form className='mc-ao-answer' onSubmit={submit}>
        <input
          value={text}
          maxLength={ANSWER_MAX_CHARS}
          onChange={event => setText(event.target.value)}
          placeholder={item.options?.length ? 'Or write your own answer' : 'Write your answer'}
          aria-label={`Answer to: ${item.question ?? item.title ?? 'question'}`}
          disabled={Boolean(sending)}
        />
        <button type='submit' className='mc-btn-primary' disabled={Boolean(sending) || !text.trim()}>
          {sending && sending === text.trim() ? 'Sending…' : 'Send answer'}
        </button>
      </form>
      <p className='mc-ao-help'>Hermes resumes this step with your answer.</p>
      {error && (
        <p className='mc-ao-error' role='alert'>
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Unified "Waiting on you" inbox: questions Hermes asked, connector actions, step reviews,
 * blocked/returned steps (with last error + Retry + Cancel), and task-agent spawn requests.
 */
export function WaitingOnYouPanel({
  onOpenMission,
  onQuickApproveAction,
  approvingActionId
}: {
  onOpenMission: (missionId: string, tab: 'missions' | 'approvals') => void
  onQuickApproveAction?: (action: ExtendedMissionAction) => Promise<void>
  approvingActionId?: string | null
}) {
  const { busy, pendingCommand, submitMissionCommand } = useMissionControl()
  const [receipt, setReceipt] = useState('')
  const [actionError, setActionError] = useState('')
  const [nowMs, setNowMs] = useState(0)
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [cancelingMissionId, setCancelingMissionId] = useState<string | null>(null)
  const [cancelReason, setCancelReason] = useState('Canceled from Waiting on you.')

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [])

  const { items, status, error, reload } = useMergedWaitingItems(nowMs)

  async function decideSpawn(runId: string, approve: boolean) {
    setDecidingId(runId)
    setActionError('')

    try {
      await sendCapabilityCommand({ action: 'decide', runId, approve })
      setReceipt(approve ? 'Task agent approved.' : 'Task agent declined.')
      window.dispatchEvent(new Event('mc-missions-changed'))
      await reload()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Could not save task-agent decision.')
    } finally {
      setDecidingId(null)
    }
  }

  async function retryBlocked(item: MergedWaitingItem) {
    if (!item.missionId || !item.assignmentId || !item.assignmentVersion) return
    setActionError('')

    const res = await submitMissionCommand({
      action: 'retry',
      missionId: item.missionId,
      assignmentId: item.assignmentId,
      expectedVersion: item.assignmentVersion,
      note: item.lastError
        ? `Retried from Waiting on you after: ${item.lastError}`.slice(0, 3000)
        : 'Retried from Waiting on you.'
    })

    if (res.ok) {
      setReceipt(`Retried · ${item.title ?? 'step'}`)
      await reload()
    } else if (res.error) {
      setActionError(res.error)
    }
  }

  async function cancelMission(item: MergedWaitingItem) {
    if (!item.missionId || !item.missionVersion) return
    const trimmed = cancelReason.trim() || 'Canceled from Waiting on you.'

    setActionError('')

    const res = await submitMissionCommand({
      action: 'cancel',
      missionId: item.missionId,
      expectedVersion: item.missionVersion,
      note: trimmed
    })

    if (res.ok) {
      setCancelingMissionId(null)
      setReceipt(`Canceled mission · ${item.missionTitle ?? item.title ?? 'mission'}`)
      await reload()
    } else if (res.error) {
      setActionError(res.error)
    }
  }

  return (
    <section className='aos-card mc-ao-card' id='mc-waiting' tabIndex={-1} aria-labelledby='mc-waiting-title'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>Needs you</span>
          <h2 id='mc-waiting-title'>Waiting on you</h2>
        </div>
        <span className='mc-pill' data-tone={items.length ? 'warn' : 'ok'}>
          {status === 'loading' && items.length === 0 ? 'Checking' : `${items.length} waiting`}
        </span>
      </header>

      {status === 'loading' && items.length === 0 ? (
        <p className='mc-ao-muted'>Checking what needs you…</p>
      ) : items.length === 0 ? (
        <p className='mc-ao-muted'>
          {status === 'error'
            ? error
            : 'Nothing waiting on you. Questions, approvals, reviews, blocked steps and task-agent requests land here.'}
        </p>
      ) : (
        <ul className='mc-ao-list mc-ao-scroll'>
          {items.map(item => {
            const kindAttr =
              item.kind === 'action' ? 'approval' : item.kind === 'spawn' ? 'task_agent' : item.kind

            const kindLabel = item.kind === 'blocked' && item.isReturned ? 'Returned' : waitingKindLabel(item.kind)

            const metaLine = [item.missionTitle, item.client, item.assignee ? `@${item.assignee}` : null]
              .filter(Boolean)
              .join(' · ')

            return (
              <li key={item.key} className='mc-ao-row'>
                <div className='mc-ao-row-head'>
                  <span className='aos-ops-kind' data-kind={kindAttr}>
                    {item.kind === 'question' && <MessageSquare size={11} aria-hidden='true' />}
                    {kindLabel}
                  </span>
                  {metaLine && <span className='mc-ao-row-meta'>{metaLine}</span>}
                  {item.createdAt && (
                    <span className='mc-ao-row-meta'>
                      {item.expiresAt && nowMs > 0
                        ? `Expires ${formatCountdown(item.expiresAt, nowMs)}`
                        : `Since ${formatStamp(item.createdAt)}`}
                    </span>
                  )}
                </div>

                {item.kind === 'question' ? (
                  <QuestionCard
                    item={item}
                    onAnswered={question => {
                      setReceipt(`Answer sent: ${question}`.slice(0, 200))
                      window.dispatchEvent(new Event('mc-missions-changed'))
                      void reload()
                    }}
                  />
                ) : (
                  <div className='mc-ao-row-main'>
                    <div className='mc-ao-row-body'>
                      <strong>
                        {item.title ||
                          (item.kind === 'action'
                            ? 'Action to approve'
                            : item.kind === 'blocked'
                              ? 'Blocked step'
                              : item.kind === 'spawn'
                                ? 'Task agent request'
                                : 'Step to review')}
                      </strong>
                      {item.kind === 'action' && item.actionType && (
                        <span className='mc-ao-row-note'>{item.actionType.replaceAll('_', ' ')}</span>
                      )}
                      {item.kind === 'blocked' ? (
                        <span className='mc-ao-row-note'>
                          {item.lastError || item.reason || item.context || 'No error recorded. Open the mission to see the run.'}
                        </span>
                      ) : (
                        (item.reason || item.context) && (
                          <span className='mc-ao-row-note'>{item.reason || item.context}</span>
                        )
                      )}

                      {item.kind === 'blocked' && item.missionId && cancelingMissionId === item.missionId && (
                        <div className='mc-ao-answer' style={{ marginTop: 6 }}>
                          <input
                            value={cancelReason}
                            maxLength={3000}
                            onChange={event => setCancelReason(event.target.value)}
                            aria-label='Reason to cancel mission'
                            disabled={busy}
                          />
                          <button
                            type='button'
                            className='mc-btn-primary'
                            disabled={busy || !cancelReason.trim()}
                            onClick={() => void cancelMission(item)}
                          >
                            {pendingCommand?.action === 'cancel' ? 'Canceling…' : 'Confirm cancel'}
                          </button>
                          <button
                            type='button'
                            className='mc-btn-ghost'
                            disabled={busy}
                            onClick={() => setCancelingMissionId(null)}
                          >
                            Keep
                          </button>
                        </div>
                      )}
                    </div>

                    <div className='mc-ao-row-actions'>
                      {item.kind === 'action' && item.canQuickApprove && item.rawAction && onQuickApproveAction && (
                        <button
                          type='button'
                          className='mc-inline-approve-btn'
                          disabled={approvingActionId === item.actionId}
                          onClick={() => void onQuickApproveAction(item.rawAction as ExtendedMissionAction)}
                        >
                          {approvingActionId === item.actionId ? 'Approving…' : 'Approve'}
                        </button>
                      )}

                      {item.kind === 'review' && item.missionId && item.assignmentId && item.assignmentVersion && (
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
                            }).then(res => {
                              if (res.ok) {
                                setReceipt(`Accepted · ${item.title ?? 'step'}`)
                                void reload()
                              } else if (res.error) {
                                setActionError(res.error)
                              }
                            })
                          }
                        >
                          {pendingCommand?.action === 'accept' && pendingCommand.assignmentId === item.assignmentId
                            ? 'Accepting…'
                            : 'Accept'}
                        </button>
                      )}

                      {item.kind === 'blocked' && (
                        <>
                          {item.canRetry && item.missionId && item.assignmentId && item.assignmentVersion && (
                            <button
                              type='button'
                              className='mc-inline-approve-btn'
                              disabled={busy}
                              onClick={() => void retryBlocked(item)}
                            >
                              {pendingCommand?.action === 'retry' && pendingCommand.assignmentId === item.assignmentId
                                ? 'Retrying…'
                                : 'Retry'}
                            </button>
                          )}
                          {item.missionId && item.missionVersion && cancelingMissionId !== item.missionId && (
                            <button
                              type='button'
                              className='mc-inline-open-btn'
                              disabled={busy}
                              onClick={() => {
                                setCancelReason('Canceled from Waiting on you.')
                                setCancelingMissionId(item.missionId)
                              }}
                            >
                              Cancel
                            </button>
                          )}
                        </>
                      )}

                      {item.kind === 'spawn' && item.requestId && (
                        <>
                          <button
                            type='button'
                            className='mc-inline-approve-btn'
                            disabled={decidingId === item.requestId}
                            onClick={() => void decideSpawn(item.requestId as string, true)}
                          >
                            {decidingId === item.requestId ? 'Saving…' : 'Approve'}
                          </button>
                          <button
                            type='button'
                            className='mc-inline-open-btn'
                            disabled={decidingId === item.requestId}
                            onClick={() => void decideSpawn(item.requestId as string, false)}
                          >
                            Decline
                          </button>
                        </>
                      )}

                      {item.missionId && (
                        <button
                          type='button'
                          className='mc-inline-open-btn'
                          onClick={() =>
                            onOpenMission(item.missionId as string, item.kind === 'action' ? 'approvals' : 'missions')
                          }
                        >
                          {item.kind === 'action'
                            ? 'Open approval'
                            : item.kind === 'review'
                              ? 'Review / return'
                              : 'Open'}{' '}
                          <ArrowRight size={12} aria-hidden='true' />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {status === 'unavailable' && (
        <p className='mc-ao-muted'>
          Hermes question prompts are not switched on yet; approvals, reviews, blocked steps and task-agent requests appear here.
        </p>
      )}
      {actionError && (
        <p className='mc-ao-error' role='alert'>
          {actionError}
        </p>
      )}
      {status === 'ready' && error && <p className='mc-ao-error'>{error}</p>}
      {receipt && (
        <div className='mc-settled-receipt' role='status'>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Check size={14} aria-hidden='true' />
            {receipt}
          </span>
          <button type='button' className='mc-inline-open-btn' onClick={() => setReceipt('')}>
            Dismiss
          </button>
        </div>
      )}
    </section>
  )
}
