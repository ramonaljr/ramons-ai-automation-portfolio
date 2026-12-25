'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { ArrowRight, Bell, BellOff, Check, Inbox, RefreshCw, RotateCcw, Send } from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { InboxItem, InboxSnapshot, OutboxItem, OutboxSnapshot } from '@/lib/mission-control/always-on-types'
import { approvalState, missingDetails } from '@/lib/mission-control/approval-state'
import { emailDraftProblemText, type EmailDraftEdit } from '@/lib/mission-control/email-draft'
import { formatClock, formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { inboxBatchNote, inboxKindLabel, inboxStatusLabel, isMuted, MUTE_MINUTES, outboxStatusLabel, weeklyActedLine } from '../components/always-on-format'
import { requestAlwaysOn } from '../components/always-on-api'
import { postWithConfirm } from '../components/confirm-code'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import './setup-views.css'

type ConvTab = 'approvals' | 'inbox' | 'outbox'
type ApprovalFilter = 'pending' | 'all' | 'history'

const PAYLOAD_LABELS: Record<string, string> = {
  recipient: 'Recipient',
  cc: 'CC',
  threadId: 'Thread ID',
  subject: 'Subject',
  body: 'Body',
  client: 'Client',
  amount: 'Amount',
  description: 'Description',
  record: 'CRM record',
  stage: 'Stage',
  folder: 'Drive folder',
  docTitle: 'Document title',
  content: 'Content',
  tab: 'Sheet tab',
  row: 'Row',
  channel: 'Channel',
  message: 'Message',
  signerEmail: 'Signer email',
  sowTitle: 'SOW title',
  checklist: 'Checklist'
}

function isAgentStagedAction(action: ExtendedMissionAction): boolean {
  if (typeof action.reason === 'string' && action.reason.toLowerCase().includes('staged')) return true
  if (action.status !== 'pending') return false

  const hasPayload =
    action.payload !== null &&
    action.payload !== undefined &&
    typeof action.payload === 'object' &&
    !Array.isArray(action.payload) &&
    Object.keys(action.payload).length > 0

  return Boolean(action.reason || action.execution_id || hasPayload)
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(item => (typeof item === 'string' ? item : JSON.stringify(item))).join(', ')

  return JSON.stringify(value)
}

function toneForActionStatus(status: string): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (status === 'verified' || status === 'completed') return 'good'
  if (status === 'pending' || status === 'dispatching' || status === 'needs_review') return 'wait'
  if (status === 'rejected' || status === 'failed' || status === 'expired') return 'bad'

  return undefined
}

function toneForInboxStatus(status: InboxItem['status']): 'good' | 'wait' | 'bad' | undefined {
  if (status === 'done') return 'good'
  if (status === 'pending') return 'wait'
  if (status === 'failed') return 'bad'

  return undefined
}

function toneForOutboxStatus(status: OutboxItem['status']): 'good' | 'wait' | 'bad' | undefined {
  if (status === 'sent') return 'good'
  if (status === 'queued' || status === 'held') return 'wait'
  if (status === 'failed') return 'bad'

  return undefined
}

function getHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()

  if (!trimmed.startsWith('https://')) return null

  try {
    const parsed = new URL(trimmed)

    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export function ConversationsView({ onNavigate, onOpenWorkflow }: McViewProps) {
  const { actionsInbox, missionsData, refreshAll } = useMissionControl()
  const [tab, setTab] = useState<ConvTab>('approvals')
  const [approvalFilter, setApprovalFilter] = useState<ApprovalFilter>('pending')
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  // Approval composer state
  const [busyActionId, setBusyActionId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [confirmChecked, setConfirmChecked] = useState(false)
  const [reason, setReason] = useState('')
  const [editingDraft, setEditingDraft] = useState(false)
  const [draft, setDraft] = useState<EmailDraftEdit>({ recipient: '', subject: '', body: '' })

  // Inbox state
  const [inboxData, setInboxData] = useState<InboxSnapshot | null>(null)
  const [inboxState, setInboxState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading')
  const [inboxError, setInboxError] = useState('')
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null)
  const [retryingInboxId, setRetryingInboxId] = useState<string | null>(null)

  // Outbox state
  const [outboxData, setOutboxData] = useState<OutboxSnapshot | null>(null)
  const [outboxState, setOutboxState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading')
  const [outboxError, setOutboxError] = useState('')
  const [selectedOutboxId, setSelectedOutboxId] = useState<string | null>(null)
  const [outboxBusy, setOutboxBusy] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => window.clearInterval(timer)
  }, [])

  const loadInbox = useCallback(async () => {
    try {
      const data = await requestAlwaysOn<InboxSnapshot>('/api/mission-control/inbox')

      setInboxData(data)
      setInboxState('ready')
      setInboxError('')
      setSelectedInboxId(prev => prev ?? data.items[0]?.id ?? null)
    } catch (cause) {
      const status = typeof cause === 'object' && cause && 'status' in cause ? (cause as { status?: number }).status : 0

      if (status === 503) {
        setInboxState('unavailable')
        setInboxError('')
      } else {
        setInboxState('error')
        setInboxError(cause instanceof Error ? cause.message : 'Inbox unavailable.')
      }
    }
  }, [])

  const loadOutbox = useCallback(async () => {
    try {
      const data = await requestAlwaysOn<OutboxSnapshot>('/api/mission-control/outbox')

      setOutboxData(data)
      setOutboxState('ready')
      setOutboxError('')
      setSelectedOutboxId(prev => prev ?? data.items[0]?.id ?? null)
    } catch (cause) {
      const status = typeof cause === 'object' && cause && 'status' in cause ? (cause as { status?: number }).status : 0

      if (status === 503) {
        setOutboxState('unavailable')
        setOutboxError('')
      } else {
        setOutboxState('error')
        setOutboxError(cause instanceof Error ? cause.message : 'Outbox unavailable.')
      }
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once requests answer
    void loadInbox()
    void loadOutbox()
  }, [loadInbox, loadOutbox])

  const missionTitleById = useMemo(
    () => new Map((missionsData?.missions ?? []).map(m => [m.id, m.title])),
    [missionsData]
  )

  const allActions = useMemo(() => actionsInbox?.actions ?? [], [actionsInbox])
  const pendingActions = useMemo(() => allActions.filter(a => a.status === 'pending'), [allActions])

  const filteredActions = useMemo(() => {
    if (approvalFilter === 'pending') return pendingActions
    if (approvalFilter === 'history') return allActions.filter(a => a.status !== 'pending')

    return allActions
  }, [allActions, approvalFilter, pendingActions])

  const selectedAction = useMemo(
    () => filteredActions.find(a => a.id === selectedActionId) ?? filteredActions[0] ?? null,
    [filteredActions, selectedActionId]
  )

  const selectedActionMeta = useMemo(() => {
    if (!selectedAction) return null
    const type = selectedAction.action_type || 'clickup_kickoff'
    const connector = actionsInbox?.connectors?.find(c => c.actionType === type)
    const appLabel = connector?.app ?? type.replaceAll('_', ' ')
    const missing = missingDetails(selectedAction, actionsInbox?.destination)

    const state = approvalState(selectedAction, {
      connectorEnabled: connector?.enabled ?? Boolean(actionsInbox?.enabled),
      defaultList: actionsInbox?.destination,
      now: nowMs
    })

    const payload =
      selectedAction.payload && typeof selectedAction.payload === 'object' && !Array.isArray(selectedAction.payload)
        ? selectedAction.payload
        : {}

    const details = Object.entries(payload)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => ({ label: PAYLOAD_LABELS[key] ?? key, value: formatValue(value) }))

    if (selectedAction.checklist.length > 0 && !('checklist' in payload)) {
      details.push({ label: 'Checklist', value: selectedAction.checklist.join(', ') })
    }

    return {
      appLabel,
      missing,
      state,
      details,
      staged: isAgentStagedAction(selectedAction),
      missionTitle: missionTitleById.get(selectedAction.mission_id) ?? null
    }
  }, [actionsInbox, missionTitleById, nowMs, selectedAction])

  function selectActionRow(action: ExtendedMissionAction) {
    setSelectedActionId(action.id)
    setConfirmChecked(false)
    setReason('')
    setEditingDraft(false)
    setActionError('')
    setActionNotice('')
    setDraft({
      recipient: action.emailCheck?.recipient ?? '',
      subject: action.emailCheck?.subject ?? '',
      body: action.emailCheck?.body ?? ''
    })
  }

  async function decideAction(
    command: 'approve' | 'reject' | 'revise' | 'expire' | 'edit',
    action: ExtendedMissionAction,
    opts?: { reason?: string; draft?: EmailDraftEdit }
  ) {
    if (busyActionId) return
    setBusyActionId(action.id)
    setActionError('')
    setActionNotice('')

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      const body =
        command === 'edit'
          ? { command: 'edit', missionId: action.mission_id, actionId: action.id, draft: opts?.draft }
          : {
              command,
              missionId: action.mission_id,
              actionId: action.id,
              title: action.title,
              checklist: action.checklist ?? [],
              ...(opts?.reason ? { reason: opts.reason } : {})
            }

      const result = await postWithConfirm(extra =>
        fetch('/api/mission-control/actions', {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({ ...body, ...extra })
        })
      )

      if (!result.ok) {
        setActionError(typeof result.data.error === 'string' ? result.data.error : 'Could not save decision.')

        return
      }

      setActionNotice(
        command === 'approve'
          ? 'Approved and dispatched.'
          : command === 'edit'
            ? 'Email draft updated.'
            : command === 'revise'
              ? 'Revision requested.'
              : command === 'expire'
                ? 'Expired approval cleared.'
                : 'Approval rejected.'
      )
      setConfirmChecked(false)
      setEditingDraft(false)
      setReason('')
      window.dispatchEvent(new Event('mc-actions-changed'))
      await refreshAll()
    } catch {
      setActionError('The approval service did not respond.')
    } finally {
      setBusyActionId(null)
    }
  }

  async function retryInbox(item: InboxItem) {
    if (retryingInboxId) return
    setRetryingInboxId(item.id)
    setInboxError('')

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      const response = await fetch('/api/mission-control/inbox/retry', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ id: item.id })
      })

      const data = (await response.json().catch(() => ({}))) as { error?: string }

      if (!response.ok) {
        throw new Error(data.error || 'Could not retry inbox item.')
      }

      await loadInbox()
    } catch (cause) {
      setInboxError(cause instanceof Error ? cause.message : 'Could not retry inbox item.')
    } finally {
      setRetryingInboxId(null)
    }
  }

  async function runOutboxCommand(key: string, body: object) {
    if (outboxBusy) return
    setOutboxBusy(key)
    setOutboxError('')

    try {
      await requestAlwaysOn('/api/mission-control/outbox', body)
      await loadOutbox()
    } catch (cause) {
      setOutboxError(cause instanceof Error ? cause.message : 'Could not update outbox.')
    } finally {
      setOutboxBusy(null)
    }
  }

  const inboxItems = inboxData?.items ?? []
  const selectedInbox = inboxItems.find(item => item.id === selectedInboxId) ?? inboxItems[0] ?? null

  const outboxItems = outboxData?.items ?? []
  const selectedOutbox = outboxItems.find(item => item.id === selectedOutboxId) ?? outboxItems[0] ?? null
  const outboxMuted = isMuted(outboxData?.settings.mutedUntil, nowMs)

  const handleDraftSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!selectedAction) return
    void decideAction('edit', selectedAction, { draft })
  }

  const receipt =
    selectedAction?.receipt && typeof selectedAction.receipt === 'object' ? selectedAction.receipt : null

  const receiptUrl = getHttpsUrl(receipt?.url)

  return (
    <section className='mc-v2-page' aria-label='Conversations workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Work</span>
          <h1>Conversations</h1>
          <p>
            {pendingActions.length} pending approvals, {inboxData?.counts.pending ?? 0} inbox pending,{' '}
            {outboxData?.today.queued ?? 0} outbox queued today.
          </p>
        </div>
        <button
          type='button'
          className='mc-v2-btn'
          onClick={() => {
            void refreshAll()
            void loadInbox()
            void loadOutbox()
          }}
        >
          <RefreshCw size={14} aria-hidden='true' /> Refresh
        </button>
      </header>

      <div className='mc-v2-tabs' role='tablist' aria-label='Conversations sections'>
        <button
          type='button'
          role='tab'
          className='mc-v2-tab'
          aria-selected={tab === 'approvals'}
          onClick={() => setTab('approvals')}
        >
          Approvals ({pendingActions.length})
        </button>
        <button
          type='button'
          role='tab'
          className='mc-v2-tab'
          aria-selected={tab === 'inbox'}
          onClick={() => setTab('inbox')}
        >
          Inbox ({inboxItems.length})
        </button>
        <button
          type='button'
          role='tab'
          className='mc-v2-tab'
          aria-selected={tab === 'outbox'}
          onClick={() => setTab('outbox')}
        >
          Outbox ({outboxItems.length})
        </button>
      </div>

      {tab === 'approvals' && (
        <div className='mc-setup-split is-wide-left'>
          <div className='mc-v2-card mc-setup-pane'>
            <div className='mc-v2-card-head'>
              <h2>Approvals queue</h2>
              <span className='mc-v2-pill'>{filteredActions.length}</span>
            </div>

            <div className='mc-setup-chips' role='group' aria-label='Filter approvals'>
              {(
                [
                  ['pending', `Pending (${pendingActions.length})`],
                  ['history', `History (${allActions.length - pendingActions.length})`],
                  ['all', `All (${allActions.length})`]
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type='button'
                  className='mc-setup-chip'
                  aria-pressed={approvalFilter === id}
                  onClick={() => setApprovalFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredActions.length === 0 ? (
              <div className='mc-v2-empty'>
                <strong>No approvals in this view</strong>
                <p>Staged connector actions waiting for owner sign-off appear here.</p>
              </div>
            ) : (
              <div className='mc-setup-list'>
                {filteredActions.map(action => {
                  const active = selectedAction?.id === action.id
                  const staged = isAgentStagedAction(action)
                  const typeLabel = (action.action_type || 'clickup_kickoff').replaceAll('_', ' ')

                  return (
                    <button
                      key={action.id}
                      type='button'
                      className={`mc-setup-row${active ? ' is-active' : ''}`}
                      onClick={() => selectActionRow(action)}
                    >
                      <div className='mc-setup-row-top'>
                        <span className='mc-setup-row-title'>{action.title}</span>
                        <span className='mc-v2-pill' data-tone={toneForActionStatus(action.status)}>
                          {action.status.replaceAll('_', ' ')}
                        </span>
                      </div>
                      <div className='mc-setup-row-meta'>
                        <span>{typeLabel}</span>
                        {staged && (
                          <span className='mc-v2-pill' data-tone='accent'>
                            Agent-staged
                          </span>
                        )}
                        {action.status === 'pending' && (
                          <span>expires {formatCountdown(action.expires_at, nowMs)}</span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className='mc-v2-card mc-setup-pane mc-setup-sticky'>
            {!selectedAction || !selectedActionMeta ? (
              <div className='mc-v2-empty'>
                <strong>Select an approval</strong>
                <p>Inspect payload details, edit email drafts, or approve with confirm-code protection.</p>
              </div>
            ) : (
              <>
                <div className='mc-v2-card-head'>
                  <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
                    <div className='mc-setup-chips'>
                      <span className='mc-v2-pill' data-tone={toneForActionStatus(selectedAction.status)}>
                        {selectedAction.status.replaceAll('_', ' ')}
                      </span>
                      <span className='mc-v2-pill'>{selectedActionMeta.appLabel}</span>
                      {selectedActionMeta.staged && (
                        <span className='mc-v2-pill' data-tone='accent'>
                          Agent-staged
                        </span>
                      )}
                    </div>
                    <h2>{selectedAction.title}</h2>
                  </div>
                  {selectedActionMeta.missionTitle && (
                    <button
                      type='button'
                      className='mc-v2-btn is-sm'
                      onClick={() => onOpenWorkflow(selectedAction.mission_id)}
                    >
                      Workflow <ArrowRight size={13} aria-hidden='true' />
                    </button>
                  )}
                </div>

                {actionError && (
                  <p className='mc-setup-alert' role='alert'>
                    {actionError}
                  </p>
                )}
                {actionNotice && (
                  <p className='mc-setup-notice' role='status'>
                    {actionNotice}
                  </p>
                )}

                {selectedAction.status === 'pending' && selectedActionMeta.state === 'fix' && (
                  <div className='mc-setup-alert'>
                    {selectedAction.emailCheck
                      ? selectedAction.emailCheck.problems.map(problem => (
                          <div key={problem}>
                            {emailDraftProblemText[problem]}
                            {problem === 'placeholder' ? ` ${selectedAction.emailCheck?.placeholders.join(', ')}` : ''}
                          </div>
                        ))
                      : `Missing required detail: ${selectedActionMeta.missing.join(', ') || 'check payload fields'}.`}
                  </div>
                )}

                <dl className='mc-setup-dl'>
                  <div>
                    <dt>Destination</dt>
                    <dd>{selectedAction.destination || 'Default connector target'}</dd>
                  </div>
                  <div>
                    <dt>Revision</dt>
                    <dd>v{selectedAction.revision}</dd>
                  </div>
                  <div>
                    <dt>Expires</dt>
                    <dd>{formatStamp(selectedAction.expires_at)}</dd>
                  </div>
                  {selectedActionMeta.missionTitle && (
                    <div>
                      <dt>Mission</dt>
                      <dd>{selectedActionMeta.missionTitle}</dd>
                    </div>
                  )}
                </dl>

                <hr className='mc-setup-divider' />

                {selectedAction.emailCheck && (editingDraft || selectedActionMeta.state === 'fix') ? (
                  <form onSubmit={handleDraftSubmit} style={{ display: 'grid', gap: 10 }}>
                    <label className='mc-setup-field'>
                      Recipient
                      <input
                        className='mc-setup-input'
                        type='email'
                        required
                        value={draft.recipient}
                        onChange={e => setDraft(prev => ({ ...prev, recipient: e.target.value }))}
                      />
                    </label>
                    <label className='mc-setup-field'>
                      Subject
                      <input
                        className='mc-setup-input'
                        required
                        maxLength={200}
                        value={draft.subject}
                        onChange={e => setDraft(prev => ({ ...prev, subject: e.target.value }))}
                      />
                    </label>
                    <label className='mc-setup-field'>
                      Message body
                      <textarea
                        className='mc-setup-textarea'
                        rows={7}
                        required
                        maxLength={6000}
                        value={draft.body}
                        onChange={e => setDraft(prev => ({ ...prev, body: e.target.value }))}
                      />
                    </label>
                    <div className='mc-setup-toolbar'>
                      <button
                        type='submit'
                        className='mc-v2-btn is-primary is-sm'
                        disabled={busyActionId === selectedAction.id}
                      >
                        Save draft
                      </button>
                      {editingDraft && (
                        <button type='button' className='mc-v2-btn is-sm' onClick={() => setEditingDraft(false)}>
                          Cancel
                        </button>
                      )}
                    </div>
                  </form>
                ) : selectedAction.emailCheck ? (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <strong>{selectedAction.emailCheck.subject}</strong>
                    <p className='mc-v2-note' style={{ whiteSpace: 'pre-wrap' }}>
                      {selectedAction.emailCheck.body}
                    </p>
                    {selectedAction.status === 'pending' && selectedActionMeta.state !== 'expired' && (
                      <div>
                        <button
                          type='button'
                          className='mc-v2-btn is-sm'
                          onClick={() => {
                            setDraft({
                              recipient: selectedAction.emailCheck?.recipient ?? '',
                              subject: selectedAction.emailCheck?.subject ?? '',
                              body: selectedAction.emailCheck?.body ?? ''
                            })
                            setEditingDraft(true)
                          }}
                        >
                          Edit draft
                        </button>
                      </div>
                    )}
                  </div>
                ) : selectedActionMeta.details.length > 0 ? (
                  <dl className='mc-setup-dl'>
                    {selectedActionMeta.details.map(item => (
                      <div key={item.label}>
                        <dt>{item.label}</dt>
                        <dd>{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className='mc-v2-note'>No structured payload fields attached to this action.</p>
                )}

                {selectedAction.reason && <p className='mc-v2-note'>Note: {selectedAction.reason}</p>}

                {(selectedAction.execution_id || receiptUrl) && (
                  <div className='mc-setup-toolbar'>
                    {selectedAction.execution_id && (
                      <span className='mc-setup-code'>exec: {selectedAction.execution_id}</span>
                    )}
                    {receiptUrl && (
                      <a href={receiptUrl} target='_blank' rel='noreferrer' className='mc-v2-btn is-sm'>
                        Open receipt
                      </a>
                    )}
                  </div>
                )}

                {selectedAction.status === 'pending' && (
                  <>
                    <hr className='mc-setup-divider' />
                    {selectedActionMeta.state === 'confirm' && (
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: '0.84rem' }}>
                        <input
                          type='checkbox'
                          checked={confirmChecked}
                          onChange={e => setConfirmChecked(e.target.checked)}
                        />
                        <span>I checked the recipient, amount, and details. This action triggers confirm-code verification.</span>
                      </label>
                    )}

                    <label className='mc-setup-field'>
                      Feedback note (required for Ask for changes, optional for Reject)
                      <input
                        className='mc-setup-input'
                        maxLength={1000}
                        placeholder='Describe what should change or why this is rejected'
                        value={reason}
                        onChange={e => setReason(e.target.value)}
                      />
                    </label>

                    <div className='mc-setup-toolbar'>
                      {selectedActionMeta.state === 'expired' ? (
                        <button
                          type='button'
                          className='mc-v2-btn is-sm'
                          disabled={busyActionId === selectedAction.id}
                          onClick={() => void decideAction('expire', selectedAction)}
                        >
                          Clear expired
                        </button>
                      ) : (
                        <button
                          type='button'
                          className='mc-v2-btn is-primary is-sm'
                          disabled={
                            busyActionId === selectedAction.id ||
                            selectedActionMeta.state === 'off' ||
                            selectedActionMeta.state === 'fix' ||
                            (selectedActionMeta.state === 'confirm' && !confirmChecked)
                          }
                          onClick={() => void decideAction('approve', selectedAction)}
                        >
                          <Check size={14} aria-hidden='true' />{' '}
                          {busyActionId === selectedAction.id ? 'Working...' : 'Approve'}
                        </button>
                      )}
                      {selectedActionMeta.state !== 'expired' && (
                        <>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm'
                            disabled={busyActionId === selectedAction.id || !reason.trim()}
                            onClick={() => void decideAction('revise', selectedAction, { reason: reason.trim() })}
                          >
                            Ask for changes
                          </button>
                          <button
                            type='button'
                            className='mc-v2-btn is-danger is-sm'
                            disabled={busyActionId === selectedAction.id}
                            onClick={() =>
                              void decideAction('reject', selectedAction, {
                                reason: reason.trim() || 'Rejected by owner'
                              })
                            }
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'inbox' && (
        <div className='mc-setup-split is-wide-left'>
          <div className='mc-v2-card mc-setup-pane'>
            <div className='mc-v2-card-head'>
              <h2>Event inbox</h2>
              <span className='mc-v2-pill'>{inboxItems.length}</span>
            </div>

            {inboxState === 'loading' && <p className='mc-v2-note'>Loading inbox events...</p>}
            {inboxState === 'unavailable' && (
              <p className='mc-v2-note'>Event inbox is not switched on in the database yet.</p>
            )}
            {inboxState === 'error' && <p className='mc-setup-alert'>{inboxError}</p>}

            {inboxState === 'ready' && (
              <>
                <div className='mc-setup-chips'>
                  {(['pending', 'done', 'skipped', 'failed'] as const).map(key => (
                    <span
                      key={key}
                      className='mc-v2-pill'
                      data-tone={key === 'failed' && (inboxData?.counts[key] ?? 0) > 0 ? 'bad' : undefined}
                    >
                      {inboxStatusLabel(key)}: {inboxData?.counts[key] ?? 0}
                    </span>
                  ))}
                </div>

                {inboxItems.length === 0 ? (
                  <div className='mc-v2-empty'>
                    <Inbox size={18} aria-hidden='true' />
                    <strong>Nothing in the inbox</strong>
                    <p>Incoming leads, emails, Ask Hermes messages, and n8n failures arrive here.</p>
                  </div>
                ) : (
                  <div className='mc-setup-list'>
                    {inboxItems.map(item => (
                      <button
                        key={item.id}
                        type='button'
                        className={`mc-setup-row${selectedInbox?.id === item.id ? ' is-active' : ''}`}
                        onClick={() => setSelectedInboxId(item.id)}
                      >
                        <div className='mc-setup-row-top'>
                          <span className='mc-setup-row-title'>{item.summary}</span>
                          <span className='mc-v2-pill' data-tone={toneForInboxStatus(item.status)}>
                            {inboxStatusLabel(item.status)}
                          </span>
                        </div>
                        <div className='mc-setup-row-meta'>
                          <span>{inboxKindLabel(item.kind)}</span>
                          <time dateTime={item.receivedAt}>{formatStamp(item.receivedAt)}</time>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className='mc-v2-card mc-setup-pane mc-setup-sticky'>
            {!selectedInbox ? (
              <div className='mc-v2-empty'>
                <strong>Select an inbox event</strong>
                <p>Inspect event notes, linked missions, or retry failed items.</p>
              </div>
            ) : (
              <>
                <div className='mc-v2-card-head'>
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div className='mc-setup-chips'>
                      <span className='mc-v2-pill' data-tone={toneForInboxStatus(selectedInbox.status)}>
                        {inboxStatusLabel(selectedInbox.status)}
                      </span>
                      <span className='mc-v2-pill'>{inboxKindLabel(selectedInbox.kind)}</span>
                    </div>
                    <h2>{selectedInbox.summary}</h2>
                  </div>
                </div>

                {inboxError && (
                  <p className='mc-setup-alert' role='alert'>
                    {inboxError}
                  </p>
                )}

                <dl className='mc-setup-dl'>
                  <div>
                    <dt>Received</dt>
                    <dd>{formatStamp(selectedInbox.receivedAt)}</dd>
                  </div>
                  {inboxBatchNote(selectedInbox) && (
                    <div>
                      <dt>Batch</dt>
                      <dd>{inboxBatchNote(selectedInbox)}</dd>
                    </div>
                  )}
                  {selectedInbox.missionTitle && (
                    <div>
                      <dt>Mission</dt>
                      <dd>{selectedInbox.missionTitle}</dd>
                    </div>
                  )}
                </dl>

                {selectedInbox.note && <p className='mc-v2-note'>{selectedInbox.note}</p>}

                <div className='mc-setup-toolbar'>
                  {selectedInbox.status === 'failed' && (
                    <button
                      type='button'
                      className='mc-v2-btn is-primary is-sm'
                      disabled={retryingInboxId === selectedInbox.id}
                      onClick={() => void retryInbox(selectedInbox)}
                    >
                      <RotateCcw size={13} aria-hidden='true' />{' '}
                      {retryingInboxId === selectedInbox.id ? 'Retrying...' : 'Retry via inbox'}
                    </button>
                  )}
                  {selectedInbox.missionId && (
                    <button
                      type='button'
                      className='mc-v2-btn is-sm'
                      onClick={() => onOpenWorkflow(selectedInbox.missionId as string)}
                    >
                      Open workflow <ArrowRight size={13} aria-hidden='true' />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'outbox' && (
        <div className='mc-setup-split is-wide-left'>
          <div className='mc-v2-card mc-setup-pane'>
            <div className='mc-v2-card-head'>
              <h2>Outbox queue</h2>
              {outboxState === 'ready' && (
                <button
                  type='button'
                  className='mc-v2-btn is-sm'
                  disabled={Boolean(outboxBusy)}
                  onClick={() =>
                    void runOutboxCommand('mute', { action: 'mute', minutes: outboxMuted ? 0 : MUTE_MINUTES })
                  }
                >
                  {outboxMuted ? <Bell size={13} aria-hidden='true' /> : <BellOff size={13} aria-hidden='true' />}
                  {outboxMuted ? `Unmute (until ${formatClock(outboxData?.settings.mutedUntil, false)})` : 'Mute 2h'}
                </button>
              )}
            </div>

            {outboxState === 'loading' && <p className='mc-v2-note'>Loading outbox...</p>}
            {outboxState === 'unavailable' && (
              <p className='mc-v2-note'>Outbox is not switched on in the database yet.</p>
            )}
            {outboxState === 'error' && <p className='mc-setup-alert'>{outboxError}</p>}

            {outboxState === 'ready' && outboxData && (
              <>
                <div className='mc-setup-chips'>
                  {(['queued', 'held', 'sent', 'failed'] as const).map(key => (
                    <span
                      key={key}
                      className='mc-v2-pill'
                      data-tone={key === 'failed' && outboxData.today[key] > 0 ? 'bad' : undefined}
                    >
                      {key === 'held' ? 'Held' : outboxStatusLabel(key)}: {outboxData.today[key] ?? 0}
                    </span>
                  ))}
                </div>

                {outboxItems.length === 0 ? (
                  <div className='mc-v2-empty'>
                    <Send size={18} aria-hidden='true' />
                    <strong>Outbox is clear</strong>
                    <p>Urgent Slack messages, digests, and queued notifications appear here.</p>
                  </div>
                ) : (
                  <div className='mc-setup-list'>
                    {outboxItems.map(item => (
                      <button
                        key={item.id}
                        type='button'
                        className={`mc-setup-row${selectedOutbox?.id === item.id ? ' is-active' : ''}`}
                        onClick={() => setSelectedOutboxId(item.id)}
                      >
                        <div className='mc-setup-row-top'>
                          <span className='mc-setup-row-title'>{item.title}</span>
                          <span className='mc-v2-pill' data-tone={toneForOutboxStatus(item.status)}>
                            {outboxStatusLabel(item.status)}
                          </span>
                        </div>
                        <div className='mc-setup-row-meta'>
                          <span>{item.priority}</span>
                          <span>{item.channel}</span>
                          <time dateTime={item.sentAt ?? item.createdAt}>
                            {formatStamp(item.sentAt ?? item.createdAt)}
                          </time>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                <p className='mc-v2-note'>{weeklyActedLine(outboxData.week)}</p>
              </>
            )}
          </div>

          <div className='mc-v2-card mc-setup-pane mc-setup-sticky'>
            {!selectedOutbox ? (
              <div className='mc-v2-empty'>
                <strong>Outbox dispatcher</strong>
                <p>
                  n8n dispatches due notifications through <span className='mc-setup-code'>/api/mission-control/outbox/dispatch</span> using an outbox dispatcher intake key.
                </p>
                <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('integrations')}>
                  Manage dispatcher key <ArrowRight size={13} aria-hidden='true' />
                </button>
              </div>
            ) : (
              <>
                <div className='mc-v2-card-head'>
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div className='mc-setup-chips'>
                      <span className='mc-v2-pill' data-tone={toneForOutboxStatus(selectedOutbox.status)}>
                        {outboxStatusLabel(selectedOutbox.status)}
                      </span>
                      <span className='mc-v2-pill'>{selectedOutbox.priority}</span>
                      <span className='mc-v2-pill'>{selectedOutbox.channel}</span>
                    </div>
                    <h2>{selectedOutbox.title}</h2>
                  </div>
                </div>

                {outboxError && (
                  <p className='mc-setup-alert' role='alert'>
                    {outboxError}
                  </p>
                )}

                <dl className='mc-setup-dl'>
                  <div>
                    <dt>Created</dt>
                    <dd>{formatStamp(selectedOutbox.createdAt)}</dd>
                  </div>
                  {selectedOutbox.sentAt && (
                    <div>
                      <dt>Sent</dt>
                      <dd>{formatStamp(selectedOutbox.sentAt)}</dd>
                    </div>
                  )}
                </dl>

                {selectedOutbox.error && <p className='mc-setup-alert'>{selectedOutbox.error}</p>}

                <div className='mc-setup-toolbar'>
                  {selectedOutbox.status === 'queued' && (
                    <button
                      type='button'
                      className='mc-v2-btn is-danger is-sm'
                      disabled={Boolean(outboxBusy)}
                      onClick={() =>
                        void runOutboxCommand(selectedOutbox.id, { action: 'cancel', id: selectedOutbox.id })
                      }
                    >
                      {outboxBusy === selectedOutbox.id ? 'Canceling...' : 'Cancel queued item'}
                    </button>
                  )}
                </div>

                <hr className='mc-setup-divider' />
                <p className='mc-v2-note'>
                  Scheduled sends are claimed by n8n at{' '}
                  <span className='mc-setup-code'>/api/mission-control/outbox/dispatch</span> using an outbox intake key.
                </p>
                <div>
                  <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('integrations')}>
                    Manage dispatcher key <ArrowRight size={13} aria-hidden='true' />
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
