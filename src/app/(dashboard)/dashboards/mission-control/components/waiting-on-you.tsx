'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'

import { Check } from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { WaitingItem, WaitingOnYou } from '@/lib/mission-control/always-on-types'
import { approvalState, type ApprovalState } from '@/lib/mission-control/approval-state'
import { blockedSteps, formatErrorCode, getLatestBlockReason } from '@/lib/mission-control/missions'

import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import { emitMcToast } from './tokari-ui'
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
  approval?: ApprovalState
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
          approval: rawAction && approvalState(rawAction, { connectorEnabled, defaultList: actionsInbox?.destination, now: nowMs }),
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
        approval: approvalState(action, { connectorEnabled, defaultList: actionsInbox?.destination, now: nowMs }),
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

const FIRST_ITEMS = 5

type WaitingFilter = 'all' | MergedWaitingKind

const FILTERS: { id: WaitingFilter; label: string }[] = [
  { id: 'question', label: 'Questions' },
  { id: 'action', label: 'Approvals' },
  { id: 'review', label: 'Reviews' },
  { id: 'spawn', label: 'Task agents' },
  { id: 'blocked', label: 'Blocked' }
]

/** Quick decisions first: questions, approvals that can go out now, then the slower ones. */
function waitingRank(item: MergedWaitingItem) {
  if (item.kind === 'question') return 0
  if (item.kind === 'action') return item.approval === 'ready' ? 1 : 4
  if (item.kind === 'spawn') return 2

  return item.kind === 'review' ? 3 : 5
}

/** The line under the title: what is being asked, in a few words. */
function waitingNote(item: MergedWaitingItem) {
  if (item.kind === 'action') {
    const check = item.rawAction?.emailCheck

    if (check) return item.approval === 'fix' ? 'The email needs a fix first' : `Email draft to ${check.recipient}`

    return item.actionType?.replaceAll('_', ' ') ?? ''
  }

  if (item.kind === 'blocked') return item.lastError || item.reason || item.context || 'No error recorded.'

  return item.reason || item.context || ''
}

const noHydrateSubscribe = () => () => {}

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
  onQuickApproveAction?: (action: ExtendedMissionAction) => Promise<string | null>
  approvingActionId?: string | null
}) {
  const { busy, pendingCommand, submitMissionCommand } = useMissionControl()
  const [receipt, setReceipt] = useState('')
  const [actionError, setActionError] = useState('')
  const [nowMs, setNowMs] = useState<number>(() => Date.now())
  const [decidingId, setDecidingId] = useState<string | null>(null)
  const [cancelingMissionId, setCancelingMissionId] = useState<string | null>(null)
  const [cancelReason, setCancelReason] = useState('Canceled from Waiting on you.')
  const [filter, setFilter] = useState<WaitingFilter>('all')
  const [showAll, setShowAll] = useState(false)
  const hydrated = useSyncExternalStore(noHydrateSubscribe, () => true, () => false)

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearInterval(timer)
    }
  }, [])

  const { items, status, error, reload } = useMergedWaitingItems(hydrated ? nowMs : 0)

  const filters = FILTERS.map(option => ({ ...option, count: items.filter(item => item.kind === option.id).length })).filter(
    option => option.count > 0
  )

  // A filter whose last item was just dealt with falls back to the whole list.
  const activeFilter = filters.some(option => option.id === filter) ? filter : 'all'

  const matching = items
    .filter(item => activeFilter === 'all' || item.kind === activeFilter)
    .sort((a, b) => waitingRank(a) - waitingRank(b))

  const visible = showAll ? matching : matching.slice(0, FIRST_ITEMS)

  async function approve(action: ExtendedMissionAction) {
    if (!onQuickApproveAction) return
    setActionError('')
    const problem = await onQuickApproveAction(action)

    if (problem) {
      setActionError(`${action.title}: ${problem}`)
    } else {
      setReceipt(`Approved · ${action.title}`)
    }
  }

  async function decideSpawn(runId: string, approve: boolean) {
    setDecidingId(runId)
    setActionError('')

    try {
      await sendCapabilityCommand({ action: 'decide', runId, approve })
      const msg = approve ? 'Task agent approved.' : 'Task agent declined.'

      setReceipt(msg)
      emitMcToast(msg, 'ok')
      window.dispatchEvent(new Event('mc-missions-changed'))
      await reload()
    } catch (cause) {
      const err = cause instanceof Error ? cause.message : 'Could not save task-agent decision.'

      setActionError(err)
      emitMcToast(err, 'bad')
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
      const msg = `Retried · ${item.title ?? 'step'}`

      setReceipt(msg)
      emitMcToast(msg, 'ok')
      await reload()
    } else if (res.error) {
      setActionError(res.error)
      emitMcToast(res.error, 'bad')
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
      const msg = `Canceled mission · ${item.missionTitle ?? item.title ?? 'mission'}`

      setCancelingMissionId(null)
      setReceipt(msg)
      emitMcToast(msg, 'warn')
      await reload()
    } else if (res.error) {
      setActionError(res.error)
      emitMcToast(res.error, 'bad')
    }
  }

  return (
    <section className='aos-card mc-wait' id='mc-waiting' tabIndex={-1} aria-labelledby='mc-waiting-title'>
      <header className='mc-wait-head'>
        <h2 id='mc-waiting-title'>
          {status === 'loading' && items.length === 0
            ? 'Checking what needs you…'
            : items.length === 0
              ? 'Nothing needs you'
              : `${items.length} ${items.length === 1 ? 'thing needs' : 'things need'} you`}
        </h2>
        {filters.length > 1 && (
          <div className='mc-wait-filters' role='group' aria-label='Show'>
            {[{ id: 'all' as WaitingFilter, label: 'All', count: items.length }, ...filters].map(option => (
              <button
                key={option.id}
                type='button'
                aria-pressed={activeFilter === option.id}
                onClick={() => {
                  setFilter(option.id)
                  setShowAll(false)
                }}
              >
                {option.label} <span>{option.count}</span>
              </button>
            ))}
          </div>
        )}
      </header>

      {items.length === 0 ? (
        status !== 'loading' && (
          <p className='mc-ao-muted'>
            {status === 'error' ? error : 'Questions, approvals, reviews and blocked steps show up here.'}
          </p>
        )
      ) : (
        <ul className='mc-wait-list'>
          {visible.map(item => {
            const label = item.kind === 'blocked' && item.isReturned ? 'Returned' : waitingKindLabel(item.kind)

            // Steps share one title across every lead, so the mission name is what tells them apart.
            const named = item.kind === 'review' || item.kind === 'blocked'
            const title = (named ? item.missionTitle || item.title : item.title) || label

            if (item.kind === 'question') {
              return (
                <li key={item.key} className='mc-wait-row' data-kind='question'>
                  <QuestionCard
                    item={item}
                    onAnswered={question => {
                      setReceipt(`Answer sent: ${question}`.slice(0, 200))
                      window.dispatchEvent(new Event('mc-missions-changed'))
                      void reload()
                    }}
                  />
                </li>
              )
            }

            const canceling = item.kind === 'blocked' && Boolean(item.missionId) && cancelingMissionId === item.missionId

            return (
              <li key={item.key} className='mc-wait-row' data-kind={item.kind}>
                <div className='mc-wait-text'>
                  <strong>{title}</strong>
                  <span>
                    {[
                      label,
                      item.client,
                      waitingNote(item),
                      item.expiresAt && nowMs > 0 ? `expires ${formatCountdown(item.expiresAt, nowMs)}` : null
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>

                <div className='mc-wait-actions'>
                  {item.missionId && (
                    <button
                      type='button'
                      className={
                        item.kind === 'action' && item.approval !== 'ready' ? 'mc-btn-secondary' : 'mc-btn-ghost'
                      }
                      aria-label={`Open ${title}`}
                      onClick={() =>
                        onOpenMission(item.missionId as string, item.kind === 'action' ? 'approvals' : 'missions')
                      }
                    >
                      {item.kind === 'action' && item.approval === 'fix' ? 'Fix draft' : 'Open'}
                    </button>
                  )}

                  {item.kind === 'action' && item.approval === 'ready' && item.rawAction && onQuickApproveAction && (
                    <button
                      type='button'
                      className='mc-btn-secondary'
                      disabled={Boolean(approvingActionId)}
                      onClick={() => void approve(item.rawAction as ExtendedMissionAction)}
                    >
                      {approvingActionId === item.actionId ? 'Approving…' : 'Approve'}
                    </button>
                  )}

                  {item.kind === 'review' && item.missionId && item.assignmentId && item.assignmentVersion && (
                    <button
                      type='button'
                      className='mc-btn-secondary'
                      disabled={busy}
                      onClick={() =>
                        void submitMissionCommand({
                          action: 'accept',
                          missionId: item.missionId as string,
                          assignmentId: item.assignmentId as string,
                          expectedVersion: item.assignmentVersion as number
                        }).then(res => {
                          if (res.ok) {
                            setReceipt(`Accepted · ${title}`)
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

                  {item.kind === 'blocked' && item.missionId && item.missionVersion && !canceling && (
                    <button
                      type='button'
                      className='mc-btn-ghost'
                      disabled={busy}
                      onClick={() => {
                        setCancelReason('Canceled from Waiting on you.')
                        setCancelingMissionId(item.missionId)
                      }}
                    >
                      Cancel
                    </button>
                  )}

                  {item.kind === 'blocked' && item.canRetry && item.missionId && item.assignmentId && item.assignmentVersion && (
                    <button
                      type='button'
                      className='mc-btn-secondary'
                      disabled={busy}
                      onClick={() => void retryBlocked(item)}
                    >
                      {pendingCommand?.action === 'retry' && pendingCommand.assignmentId === item.assignmentId
                        ? 'Retrying…'
                        : 'Retry'}
                    </button>
                  )}

                  {item.kind === 'spawn' && item.requestId && (
                    <>
                      <button
                        type='button'
                        className='mc-btn-ghost'
                        disabled={decidingId === item.requestId}
                        onClick={() => void decideSpawn(item.requestId as string, false)}
                      >
                        Decline
                      </button>
                      <button
                        type='button'
                        className='mc-btn-secondary'
                        disabled={decidingId === item.requestId}
                        onClick={() => void decideSpawn(item.requestId as string, true)}
                      >
                        {decidingId === item.requestId ? 'Saving…' : 'Approve'}
                      </button>
                    </>
                  )}
                </div>

                {canceling && (
                  <div className='mc-ao-answer mc-wait-cancel'>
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
                      {pendingCommand?.action === 'cancel' ? 'Canceling…' : 'Cancel mission'}
                    </button>
                    <button
                      type='button'
                      className='mc-btn-ghost'
                      disabled={busy}
                      onClick={() => setCancelingMissionId(null)}
                    >
                      Keep it
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {matching.length > FIRST_ITEMS && (
        <button type='button' className='mc-btn-ghost mc-show-all' onClick={() => setShowAll(value => !value)}>
          {showAll ? 'Show fewer' : `Show all ${matching.length}`}
        </button>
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
