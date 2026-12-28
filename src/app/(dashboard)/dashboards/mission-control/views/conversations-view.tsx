'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react'

import {
  ArrowRight,
  Bell,
  BellOff,
  Check,
  CheckSquare,
  Database,
  FileSignature,
  FileText,
  Inbox,
  Mail,
  MessageSquare,
  Receipt,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sheet,
  Sparkles
} from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { InboxItem, InboxSnapshot, OutboxItem, OutboxSnapshot } from '@/lib/mission-control/always-on-types'
import { approvalState, missingDetails } from '@/lib/mission-control/approval-state'
import { emailDraftProblemText, type EmailDraftEdit } from '@/lib/mission-control/email-draft'
import { formatClock, formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import {
  inboxBatchNote,
  inboxKindLabel,
  inboxStatusLabel,
  isMuted,
  MUTE_MINUTES,
  outboxStatusLabel,
  weeklyActedLine
} from '../components/always-on-format'
import { AskHermesPanel } from '../components/ask-hermes-panel'
import { emitMcToast, McPillTabs, McSearchField, safeHttpsUrl } from '../components/tokari-ui'
import type { McViewProps } from '../mc-view-types'
import { runActionDecision, useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import './setup-views.css'

type ConvTab = 'ask' | 'approvals' | 'inbox' | 'outbox'
type ApprovalFilter = 'pending' | 'all' | 'history'

const CONV_TABS: readonly ConvTab[] = ['ask', 'approvals', 'inbox', 'outbox']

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

function isConvTab(raw: string | null): raw is ConvTab {
  return Boolean(raw && CONV_TABS.includes(raw as ConvTab))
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

function ChannelIcon({ type }: { type: string }) {
  switch (type) {
    case 'email_draft':
      return <Mail size={13} aria-hidden='true' />
    case 'invoice_draft':
      return <Receipt size={13} aria-hidden='true' />
    case 'crm_update':
      return <Database size={13} aria-hidden='true' />
    case 'drive_artifact':
      return <FileText size={13} aria-hidden='true' />
    case 'sheet_row':
      return <Sheet size={13} aria-hidden='true' />
    case 'slack_brief':
      return <MessageSquare size={13} aria-hidden='true' />
    case 'contract_send':
      return <FileSignature size={13} aria-hidden='true' />
    case 'clickup_kickoff':
      return <CheckSquare size={13} aria-hidden='true' />
    default:
      return <Sparkles size={13} aria-hidden='true' />
  }
}

async function fetchJsonWithAbort<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = (await response.json().catch(() => ({}))) as { error?: string }

  if (!response.ok) {
    const err = new Error(data.error || 'Request failed.') as Error & { status?: number }

    err.status = response.status
    throw err
  }

  return data as T
}

const noSubscribe = () => () => {}

export function ConversationsView({ onNavigate, onOpenWorkflow }: McViewProps) {
  const { actionsInbox, missionsData, refreshAll, liveTick } = useMissionControl()
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false)
  const [tab, setTab] = useState<ConvTab>('ask')
  const [approvalFilter, setApprovalFilter] = useState<ApprovalFilter>('pending')
  const [approvalSearch, setApprovalSearch] = useState('')
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(0)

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
  const [inboxSearch, setInboxSearch] = useState('')
  const [selectedInboxId, setSelectedInboxId] = useState<string | null>(null)
  const [retryingInboxId, setRetryingInboxId] = useState<string | null>(null)

  // Outbox state
  const [outboxData, setOutboxData] = useState<OutboxSnapshot | null>(null)
  const [outboxState, setOutboxState] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading')
  const [outboxError, setOutboxError] = useState('')
  const [outboxSearch, setOutboxSearch] = useState('')
  const [selectedOutboxId, setSelectedOutboxId] = useState<string | null>(null)
  const [outboxBusy, setOutboxBusy] = useState<string | null>(null)

  const inboxAbortRef = useRef<AbortController | null>(null)
  const outboxAbortRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    // Consume cross-view navigation intents on mount.
    try {
      const requestedTab = sessionStorage.getItem('mc-conv-tab')
      const hasPendingAsk = Boolean(sessionStorage.getItem('mc-pending-ask'))

      if (requestedTab) {
        sessionStorage.removeItem('mc-conv-tab')
        // eslint-disable-next-line react-hooks/set-state-in-effect -- consume one-shot navigation intent on mount
        if (isConvTab(requestedTab)) setTab(requestedTab)
      } else if (hasPendingAsk) {
        setTab('ask')
      }
    } catch {
      // Ignore storage errors.
    }

    const onOpenAsk = () => {
      try {
        sessionStorage.removeItem('mc-conv-tab')
      } catch {
        // Ignore storage errors.
      }

      setTab('ask')
    }

    const onOpenApprovals = () => {
      try {
        sessionStorage.removeItem('mc-conv-tab')
      } catch {
        // Ignore storage errors.
      }

      setTab('approvals')
    }

    const onOpenConvTab = (event: Event) => {
      const next = String((event as CustomEvent<unknown>).detail ?? '')

      if (!isConvTab(next)) return

      try {
        sessionStorage.removeItem('mc-conv-tab')
      } catch {
        // Ignore storage errors.
      }

      setTab(next)
    }

    window.addEventListener('mc-open-ask-hermes', onOpenAsk)
    window.addEventListener('mc-open-approvals-tab', onOpenApprovals)
    window.addEventListener('mc-open-conv-tab', onOpenConvTab)

    return () => {
      window.removeEventListener('mc-open-ask-hermes', onOpenAsk)
      window.removeEventListener('mc-open-approvals-tab', onOpenApprovals)
      window.removeEventListener('mc-open-conv-tab', onOpenConvTab)
    }
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [])

  const loadInbox = useCallback(async () => {
    inboxAbortRef.current?.abort()
    const controller = new AbortController()

    inboxAbortRef.current = controller

    try {
      const data = await fetchJsonWithAbort<InboxSnapshot>('/api/mission-control/inbox', controller.signal)

      if (controller.signal.aborted || !mountedRef.current) return
      setInboxData(data)
      setInboxState('ready')
      setInboxError('')
      setSelectedInboxId(prev => prev ?? data.items[0]?.id ?? null)
    } catch (cause) {
      if (controller.signal.aborted || !mountedRef.current) return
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
    outboxAbortRef.current?.abort()
    const controller = new AbortController()

    outboxAbortRef.current = controller

    try {
      const data = await fetchJsonWithAbort<OutboxSnapshot>('/api/mission-control/outbox', controller.signal)

      if (controller.signal.aborted || !mountedRef.current) return
      setOutboxData(data)
      setOutboxState('ready')
      setOutboxError('')
      setSelectedOutboxId(prev => prev ?? data.items[0]?.id ?? null)
    } catch (cause) {
      if (controller.signal.aborted || !mountedRef.current) return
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
    mountedRef.current = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount and liveTick
    void loadInbox()
    void loadOutbox()

    return () => {
      mountedRef.current = false
      inboxAbortRef.current?.abort()
      outboxAbortRef.current?.abort()
    }
  }, [liveTick, loadInbox, loadOutbox])

  const missionTitleById = useMemo(
    () => new Map((missionsData?.missions ?? []).map(m => [m.id, m.title])),
    [missionsData]
  )

  const allActions = useMemo(() => actionsInbox?.actions ?? [], [actionsInbox])
  const pendingActions = useMemo(() => allActions.filter(a => a.status === 'pending'), [allActions])

  const filteredActions = useMemo(() => {
    const base =
      approvalFilter === 'pending'
        ? pendingActions
        : approvalFilter === 'history'
          ? allActions.filter(a => a.status !== 'pending')
          : allActions

    const query = approvalSearch.trim().toLowerCase()

    if (!query) return base

    return base.filter(action => {
      const payloadStr = action.payload ? JSON.stringify(action.payload).toLowerCase() : ''

      return (
        action.title.toLowerCase().includes(query) ||
        (action.action_type ?? '').toLowerCase().includes(query) ||
        (action.destination ?? '').toLowerCase().includes(query) ||
        payloadStr.includes(query)
      )
    })
  }, [allActions, approvalFilter, approvalSearch, pendingActions])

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
      type,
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
    command: 'approve' | 'reject' | 'revise' | 'expire' | 'edit' | 'reconcile',
    action: ExtendedMissionAction,
    opts?: { reason?: string; draft?: EmailDraftEdit }
  ) {
    if (busyActionId) return
    setBusyActionId(action.id)
    setActionError('')
    setActionNotice('')

    try {
      const input =
        command === 'edit'
          ? { command: 'edit' as const, missionId: action.mission_id, actionId: action.id, draft: opts?.draft }
          : command === 'reconcile'
            ? { command: 'reconcile' as const, missionId: action.mission_id, actionId: action.id }
            : {
                command,
                missionId: action.mission_id,
                actionId: action.id,
                title: action.title,
                checklist: action.checklist ?? [],
                ...(opts?.reason ? { reason: opts.reason } : {})
              }

      const result = await runActionDecision(input, { refresh: refreshAll })

      if (!result.ok) {
        const message = result.error || 'Could not save decision.'

        setActionError(message)
        emitMcToast(message, 'bad')

        return
      }

      const notice =
        command === 'approve'
          ? 'Approved and dispatched.'
          : command === 'edit'
            ? 'Email draft updated.'
            : command === 'revise'
              ? 'Revision requested.'
              : command === 'expire'
                ? 'Expired approval cleared.'
                : command === 'reconcile'
                  ? 'Action verified and reconciled.'
                  : 'Approval rejected.'

      setActionNotice(notice)
      emitMcToast(notice, 'ok')
      setConfirmChecked(false)
      setEditingDraft(false)
      setReason('')
    } finally {
      if (mountedRef.current) setBusyActionId(null)
    }
  }

  async function retryInbox(item: InboxItem) {
    if (retryingInboxId) return
    setRetryingInboxId(item.id)
    setInboxError('')
    const controller = new AbortController()

    try {
      await fetchJsonWithAbort('/api/mission-control/inbox', controller.signal, {
        action: 'retry',
        id: item.id
      })

      emitMcToast('Inbox item queued for retry.', 'ok')
      await loadInbox()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not retry inbox item.'

      setInboxError(message)
      emitMcToast(message, 'bad')
    } finally {
      if (mountedRef.current) setRetryingInboxId(null)
    }
  }

  async function runOutboxCommand(key: string, body: object) {
    if (outboxBusy) return
    setOutboxBusy(key)
    setOutboxError('')
    const controller = new AbortController()

    try {
      await fetchJsonWithAbort('/api/mission-control/outbox', controller.signal, body)
      emitMcToast(key === 'mute' ? 'Outbox notification settings updated.' : 'Queued item canceled.', 'ok')
      await loadOutbox()
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not update outbox.'

      setOutboxError(message)
      emitMcToast(message, 'bad')
    } finally {
      if (mountedRef.current) setOutboxBusy(null)
    }
  }

  const inboxItems = useMemo(() => {
    const base = inboxData?.items ?? []
    const query = inboxSearch.trim().toLowerCase()

    if (!query) return base

    return base.filter(
      item =>
        item.summary.toLowerCase().includes(query) ||
        item.kind.toLowerCase().includes(query) ||
        item.status.toLowerCase().includes(query) ||
        (item.note ?? '').toLowerCase().includes(query)
    )
  }, [inboxData, inboxSearch])

  const selectedInbox = inboxItems.find(item => item.id === selectedInboxId) ?? inboxItems[0] ?? null

  const outboxItems = useMemo(() => {
    const base = outboxData?.items ?? []
    const query = outboxSearch.trim().toLowerCase()

    if (!query) return base

    return base.filter(
      item =>
        item.title.toLowerCase().includes(query) ||
        (item.channel ?? '').toLowerCase().includes(query) ||
        (item.priority ?? '').toLowerCase().includes(query) ||
        item.status.toLowerCase().includes(query)
    )
  }, [outboxData, outboxSearch])

  const selectedOutbox = outboxItems.find(item => item.id === selectedOutboxId) ?? outboxItems[0] ?? null
  const outboxMuted = isMuted(outboxData?.settings.mutedUntil, nowMs)

  const handleDraftSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!selectedAction) return
    void decideAction('edit', selectedAction, { draft })
  }

  const receipt =
    selectedAction?.receipt && typeof selectedAction.receipt === 'object' ? selectedAction.receipt : null

  const receiptUrl = safeHttpsUrl(typeof receipt?.url === 'string' ? receipt.url : null)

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

      <McPillTabs<ConvTab>
        layoutId='mc-conv-tab'
        ariaLabel='Conversations sections'
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'ask', label: 'Ask Hermes' },
          { id: 'approvals', label: 'Approvals', count: pendingActions.length },
          { id: 'inbox', label: 'Inbox', count: inboxData?.counts.pending ?? 0 },
          { id: 'outbox', label: 'Outbox', count: outboxData?.today.queued ?? 0 }
        ]}
      />

      {tab === 'ask' && <AskHermesPanel onOpenWorkflow={onOpenWorkflow} />}

      {tab === 'approvals' && (
        <div className='mc-setup-split is-wide-left'>
          <div className='mc-v2-card mc-setup-pane'>
            <div className='mc-v2-card-head'>
              <h2>Approvals queue</h2>
              <span className='mc-v2-pill'>{filteredActions.length}</span>
            </div>

            <McSearchField
              value={approvalSearch}
              onChange={setApprovalSearch}
              placeholder='Search approvals…'
              ariaLabel='Search approvals'
            />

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
                  const actionType = action.action_type || 'clickup_kickoff'
                  const typeLabel = actionType.replaceAll('_', ' ')

                  return (
                    <button
                      key={action.id}
                      type='button'
                      className={`mc-setup-row${active ? ' is-active' : ''}`}
                      onClick={() => selectActionRow(action)}
                    >
                      <div className='mc-setup-row-top'>
                        <span className='mc-conv-row-lead'>
                          <span className='mc-conv-app-icon'>
                            <ChannelIcon type={actionType} />
                          </span>
                          <span className='mc-setup-row-title'>{action.title}</span>
                        </span>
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
                        {action.status === 'pending' && hydrated && nowMs > 0 && (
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
                      <span className='mc-v2-pill'>
                        <ChannelIcon type={selectedActionMeta.type} /> {selectedActionMeta.appLabel}
                      </span>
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
                  <div className='mc-conv-email-bubble'>
                    <div className='mc-conv-email-meta'>
                      <div>
                        <strong>To:</strong> {selectedAction.emailCheck.recipient || 'No recipient'}
                      </div>
                      <div>
                        <strong>Subject:</strong> {selectedAction.emailCheck.subject || 'No subject'}
                      </div>
                    </div>
                    <div className='mc-conv-email-body'>{selectedAction.emailCheck.body}</div>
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
                      <a href={receiptUrl} target='_blank' rel='noreferrer noopener' className='mc-v2-btn is-sm'>
                        Open receipt
                      </a>
                    )}
                  </div>
                )}

                {(selectedAction.status === 'dispatching' || selectedAction.status === 'needs_review') && (
                  <>
                    <hr className='mc-setup-divider' />
                    <div className='mc-setup-toolbar'>
                      <button
                        type='button'
                        className='mc-v2-btn is-primary is-sm'
                        disabled={busyActionId === selectedAction.id}
                        onClick={() => void decideAction('reconcile', selectedAction)}
                      >
                        <ShieldCheck size={14} aria-hidden='true' />{' '}
                        {busyActionId === selectedAction.id ? 'Verifying…' : 'Verify / Reconcile'}
                      </button>
                    </div>
                  </>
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
                        <span>
                          I checked the recipient, amount, and details. This action triggers confirm-code verification.
                        </span>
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
                <McSearchField
                  value={inboxSearch}
                  onChange={setInboxSearch}
                  placeholder='Search inbox events…'
                  ariaLabel='Search inbox events'
                />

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
                    <strong>{inboxData?.items.length ? 'No matching events' : 'Nothing in the inbox'}</strong>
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
                <McSearchField
                  value={outboxSearch}
                  onChange={setOutboxSearch}
                  placeholder='Search outbox items…'
                  ariaLabel='Search outbox items'
                />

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
                    <strong>{outboxData.items.length ? 'No matching items' : 'Outbox is clear'}</strong>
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
                  n8n dispatches due notifications through{' '}
                  <span className='mc-setup-code'>/api/mission-control/outbox/dispatch</span> using an outbox
                  dispatcher intake key.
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
                  <span className='mc-setup-code'>/api/mission-control/outbox/dispatch</span> using an outbox intake
                  key.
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
