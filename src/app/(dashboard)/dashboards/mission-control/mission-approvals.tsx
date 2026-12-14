'use client'

import { useEffect, useState, type ReactNode } from 'react'

import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  FileSignature,
  FolderOpen,
  Mail,
  MessageSquare,
  Receipt,
  ShieldAlert,
  Table,
  Users,
  XCircle
} from 'lucide-react'

import { AlertBanner } from '@/components/ui/alert-banner'
import { ApprovalRequest, type ApprovalStatus } from '@/components/ui/approval-request'
import { EmptyState } from '@/components/ui/empty-state'
import { liveConnectorCount } from '@/lib/mission-control/connector-light'
import type { Mission } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { isConfirmRequest, requestConfirmCode } from './components/confirm-code'
import { useMissionControl, type ActionsInbox, type ExtendedMissionAction } from './mission-control-context'
import './mission-approvals-uistacks.css'

export type ActionType =
  | 'clickup_kickoff'
  | 'email_draft'
  | 'invoice_draft'
  | 'crm_update'
  | 'drive_artifact'
  | 'sheet_row'
  | 'slack_brief'
  | 'contract_send'

const ACTION_TYPE_OPTIONS: { value: ActionType; label: string; tone: string; prefix: string }[] = [
  { value: 'clickup_kickoff', label: 'ClickUp Kickoff', tone: 'accent', prefix: 'Kickoff' },
  { value: 'email_draft', label: 'Gmail Draft', tone: 'ok', prefix: 'Gmail' },
  { value: 'invoice_draft', label: 'QBO Invoice', tone: 'warn', prefix: 'Invoice' },
  { value: 'crm_update', label: 'Airtable CRM', tone: 'neutral', prefix: 'CRM' },
  { value: 'drive_artifact', label: 'Google Drive', tone: 'accent', prefix: 'Drive' },
  { value: 'sheet_row', label: 'Google Sheet', tone: 'ok', prefix: 'Sheet' },
  { value: 'slack_brief', label: 'Slack Brief', tone: 'accent', prefix: 'Slack' },
  { value: 'contract_send', label: 'PandaDoc eSign', tone: 'warn', prefix: 'eSign' }
]

const actionTypeLabels: Record<string, { label: string; tone: string }> = Object.fromEntries(
  ACTION_TYPE_OPTIONS.map(opt => [opt.value, { label: opt.label, tone: opt.tone }])
)

const HIGH_RISK_ACTION_TYPES = new Set<string>(['invoice_draft', 'contract_send'])
const MONO_PAYLOAD_KEYS = new Set<string>(['amount', 'threadId', 'record', 'destination'])

function getActionIcon(actionType: string): ReactNode {
  switch (actionType) {
    case 'clickup_kickoff':
      return <CheckSquare size={20} strokeWidth={1.5} />
    case 'email_draft':
      return <Mail size={20} strokeWidth={1.5} />
    case 'invoice_draft':
      return <Receipt size={20} strokeWidth={1.5} />
    case 'crm_update':
      return <Users size={20} strokeWidth={1.5} />
    case 'drive_artifact':
      return <FolderOpen size={20} strokeWidth={1.5} />
    case 'sheet_row':
      return <Table size={20} strokeWidth={1.5} />
    case 'slack_brief':
      return <MessageSquare size={20} strokeWidth={1.5} />
    case 'contract_send':
      return <FileSignature size={20} strokeWidth={1.5} />
    default:
      return <ShieldAlert size={20} strokeWidth={1.5} />
  }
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

function getAcceptedArtifactSummary(mission?: Mission, preferredDept?: string): string {
  if (!mission) return ''
  const accepted = mission.assignments.filter(a => a.status === 'accepted' && a.artifact?.summary)

  if (preferredDept) {
    const match = accepted.find(a => a.department.toLowerCase().includes(preferredDept.toLowerCase()))

    if (match?.artifact?.summary) return match.artifact.summary
  }

  return accepted[0]?.artifact?.summary ?? mission.objective ?? ''
}

function isAgentStagedAction(action: ExtendedMissionAction): boolean {
  if (typeof action.reason === 'string' && action.reason.toLowerCase().includes('staged')) {
    return true
  }

  if (action.status !== 'pending') return false

  const hasPayload =
    action.payload !== null &&
    action.payload !== undefined &&
    typeof action.payload === 'object' &&
    !Array.isArray(action.payload) &&
    Object.keys(action.payload).length > 0

  return Boolean(action.reason || action.execution_id || hasPayload)
}

const PAYLOAD_FIELD_LABELS: Record<string, string> = {
  recipient: 'Recipient',
  cc: 'CC',
  threadId: 'Thread ID',
  subject: 'Subject',
  body: 'Body',
  client: 'Client',
  amount: 'Amount',
  description: 'Description',
  record: 'CRM Record',
  stage: 'Stage',
  folder: 'Drive Folder',
  docTitle: 'Document Title',
  content: 'Content',
  tab: 'Sheet Tab',
  row: 'Row',
  channel: 'Channel',
  message: 'Message',
  signerEmail: 'Signer Email',
  sowTitle: 'SOW Title',
  checklist: 'Checklist'
}

function formatPayloadValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(item => (typeof item === 'string' ? item : JSON.stringify(item))).join(', ')

  return JSON.stringify(value)
}

function hasNonEmptyField(record: Record<string, unknown>, key: string): boolean {
  const val = record[key]

  if (typeof val === 'string') return val.trim().length > 0
  if (typeof val === 'number') return Number.isFinite(val)
  if (Array.isArray(val)) return val.length > 0

  return Boolean(val)
}

function arePayloadFieldsVerified(
  action: ExtendedMissionAction,
  actionType: string,
  payloadEntries: [string, unknown][],
  inboxDestination?: string | null
): boolean {
  const payload =
    action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload) ? action.payload : {}

  switch (actionType) {
    case 'clickup_kickoff': {
      const hasChecklist = Array.isArray(payload.checklist) ? payload.checklist.length > 0 : action.checklist.length > 0

      return hasChecklist && Boolean(action.destination || action.list_id || inboxDestination)
    }

    case 'email_draft':
      return (
        hasNonEmptyField(payload, 'recipient') &&
        hasNonEmptyField(payload, 'subject') &&
        hasNonEmptyField(payload, 'body')
      )
    case 'invoice_draft':
      return (
        hasNonEmptyField(payload, 'client') &&
        hasNonEmptyField(payload, 'amount') &&
        hasNonEmptyField(payload, 'description')
      )
    case 'crm_update':
      return hasNonEmptyField(payload, 'record') && hasNonEmptyField(payload, 'stage')
    case 'drive_artifact':
      return (
        hasNonEmptyField(payload, 'folder') &&
        hasNonEmptyField(payload, 'docTitle') &&
        hasNonEmptyField(payload, 'content')
      )
    case 'sheet_row':
      return hasNonEmptyField(payload, 'tab') && hasNonEmptyField(payload, 'row')
    case 'slack_brief':
      return hasNonEmptyField(payload, 'channel') && hasNonEmptyField(payload, 'message')
    case 'contract_send':
      return hasNonEmptyField(payload, 'signerEmail') && hasNonEmptyField(payload, 'sowTitle')
    default:
      return payloadEntries.length > 0 || action.checklist.length > 0
  }
}

function buildApprovalDetails(
  action: ExtendedMissionAction,
  currentActionType: string,
  payloadEntries: [string, unknown][]
): { label: string; value: string; mono?: boolean }[] {
  const rows: { label: string; value: string; mono?: boolean }[] = [
    { label: 'Action type', value: currentActionType, mono: true }
  ]

  const destinationValue =
    action.destination ||
    (currentActionType === 'clickup_kickoff' && action.list_id ? `ClickUp list ${action.list_id}` : '')

  if (destinationValue) {
    rows.push({ label: 'Destination', value: destinationValue, mono: true })
  }

  for (const [key, val] of payloadEntries) {
    rows.push({
      label: PAYLOAD_FIELD_LABELS[key] ?? key,
      value: formatPayloadValue(val),
      mono: MONO_PAYLOAD_KEYS.has(key)
    })
  }

  const hasChecklistInPayload =
    action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload) && 'checklist' in action.payload

  if (action.checklist.length > 0 && !hasChecklistInPayload) {
    rows.push({ label: 'Checklist', value: action.checklist.join(', ') })
  }

  return rows
}

function buildDefaultTitle(actionType: ActionType, mission?: Mission): string {
  if (!mission) return ''
  const meta = ACTION_TYPE_OPTIONS.find(o => o.value === actionType)

  return `${meta?.prefix ?? 'Action'} · ${mission.title}`
}

async function exchange(missionId?: string, body?: object) {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch('/api/mission-control/actions' + (missionId ? '?missionId=' + missionId : ''), {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + (token ?? ''), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = await response.json()

  // A big approval (an invoice or a contract) comes back asking for its confirm code; ask once, then resend.
  if (response.status === 428 && body && isConfirmRequest(data.confirm)) {
    const typed = await requestConfirmCode(data.confirm)

    if (!typed) throw new Error('Approval canceled. Nothing was sent.')

    return exchange(missionId, { ...body, confirmCode: typed, confirmExpiresAt: data.confirm.expiresAt })
  }

  if (!response.ok) throw new Error(data.error || 'The approval service is unavailable.')

  return data as ActionsInbox
}

type PreflightCheck = {
  key: string
  label: string
  state: 'pass' | 'warn' | 'fail'
}

function PreflightIcon({ state }: { state: PreflightCheck['state'] }) {
  if (state === 'pass') return <CheckCircle2 size={13} strokeWidth={2} aria-hidden />
  if (state === 'warn') return <AlertTriangle size={13} strokeWidth={2} aria-hidden />

  return <XCircle size={13} strokeWidth={2} aria-hidden />
}

export function MissionApprovals({ missionId, mission }: { missionId?: string; mission?: Mission }) {
  const { actionsInbox, missionsData, refreshAll, selectMission } = useMissionControl()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({})
  const [busyCommands, setBusyCommands] = useState<Record<string, string>>({})
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const [confirmedRisk, setConfirmedRisk] = useState<Record<string, boolean>>({})

  const [actionType, setActionType] = useState<ActionType>('clickup_kickoff')
  const [title, setTitle] = useState('')
  const [destination, setDestination] = useState('')
  const [items, setItems] = useState('')

  // Tailored fields for the remaining 7 action types
  const [recipient, setRecipient] = useState('')
  const [cc, setCc] = useState('')
  const [threadId, setThreadId] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [client, setClient] = useState('')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [record, setRecord] = useState('')
  const [stage, setStage] = useState('')
  const [folder, setFolder] = useState('')
  const [docTitle, setDocTitle] = useState('')
  const [content, setContent] = useState('')
  const [tab, setTab] = useState('')
  const [row, setRow] = useState('')
  const [channel, setChannel] = useState('')
  const [slackMessage, setSlackMessage] = useState('')
  const [signerEmail, setSignerEmail] = useState('')
  const [sowTitle, setSowTitle] = useState('')

  const inbox: ActionsInbox | null = actionsInbox
    ? {
        ...actionsInbox,
        actions: missionId ? actionsInbox.actions.filter(a => a.mission_id === missionId) : actionsInbox.actions
      }
    : null

  const draft =
    mission?.assignments.find(a => a.key === 'checklist' && a.status === 'accepted')?.artifact?.summary ??
    mission?.assignments.find(a => a.department.toLowerCase().includes('delivery') && a.status === 'accepted')?.artifact
      ?.summary

  const generalSummary = getAcceptedArtifactSummary(mission)
  const financeSummary = getAcceptedArtifactSummary(mission, 'finance')
  const salesSummary = getAcceptedArtifactSummary(mission, 'sales')

  useEffect(() => {
    setTitle(buildDefaultTitle(actionType, mission))
    setDestination(actionsInbox?.destination ?? '')
    setItems(
      draft
        ?.split('\n')
        .filter(Boolean)
        .map(line => line.replace(/^\s*[-*]\s*(?:\[ \])?\s*/, ''))
        .join('\n') || ''
    )

    if (mission) {
      setSubject(mission.title)
      setBody(generalSummary)
      setDescription(financeSummary || generalSummary)
      setDocTitle(mission.title)
      setContent(generalSummary)
      setSlackMessage(generalSummary)
      setSowTitle(mission.title)
      setRecord(mission.title)
      if (!client && salesSummary) setClient(mission.title)
    }
  }, [mission?.id, mission?.title, draft, missionId, actionsInbox?.destination]) // eslint-disable-line react-hooks/exhaustive-deps

  function handleActionTypeChange(nextType: ActionType) {
    setActionType(nextType)
    setTitle(buildDefaultTitle(nextType, mission))
  }

  function buildProposePayload(): {
    checklist: string[]
    resolvedDestination: string | undefined
    payload: Record<string, unknown>
  } {
    const checklistLines = items
      .split('\n')
      .map(x => x.trim())
      .filter(Boolean)

    switch (actionType) {
      case 'clickup_kickoff':
        return {
          checklist: checklistLines,
          resolvedDestination: destination.trim() || inbox?.destination || undefined,
          payload: { checklist: checklistLines }
        }
      case 'email_draft':
        return {
          checklist: [],
          resolvedDestination: recipient.trim() || undefined,
          payload: {
            recipient: recipient.trim(),
            subject: subject.trim(),
            body: body.trim(),
            ...(cc.trim() ? { cc: cc.trim() } : {}),
            ...(threadId.trim() ? { threadId: threadId.trim() } : {})
          }
        }
      case 'invoice_draft':
        return {
          checklist: [],
          resolvedDestination: client.trim() || undefined,
          payload: { client: client.trim(), amount: amount.trim(), description: description.trim() }
        }
      case 'crm_update':
        return {
          checklist: [],
          resolvedDestination: record.trim() || undefined,
          payload: { record: record.trim(), stage: stage.trim() }
        }
      case 'drive_artifact':
        return {
          checklist: [],
          resolvedDestination: folder.trim() || undefined,
          payload: { folder: folder.trim(), docTitle: docTitle.trim(), content: content.trim() }
        }
      case 'sheet_row':
        return {
          checklist: [],
          resolvedDestination: tab.trim() || undefined,
          payload: { tab: tab.trim(), row: row.trim() }
        }
      case 'slack_brief':
        return {
          checklist: [],
          resolvedDestination: channel.trim() || undefined,
          payload: { channel: channel.trim(), message: slackMessage.trim() }
        }
      case 'contract_send':
        return {
          checklist: [],
          resolvedDestination: signerEmail.trim() || undefined,
          payload: { signerEmail: signerEmail.trim(), sowTitle: sowTitle.trim() }
        }
    }
  }

  function clearActionError(actionId: string) {
    setActionErrors(prev => {
      if (!(actionId in prev)) return prev
      const next = { ...prev }

      delete next[actionId]

      return next
    })
  }

  async function decide(command: string, action?: ExtendedMissionAction, reasonOverride?: string) {
    setBusy(true)

    if (action) {
      setBusyIds(prev => ({ ...prev, [action.id]: true }))
      setBusyCommands(prev => ({ ...prev, [action.id]: command }))
      clearActionError(action.id)
    }

    setMessage('')

    try {
      if (command === 'propose') {
        const { checklist, resolvedDestination, payload } = buildProposePayload()

        await exchange(undefined, {
          command: 'propose',
          missionId,
          actionType,
          title: title.trim(),
          checklist,
          destination: resolvedDestination,
          payload
        })
      } else {
        await exchange(undefined, {
          command,
          missionId: action?.mission_id ?? missionId,
          actionId: action?.id,
          reason: action ? (reasonOverride ?? reasons[action.id]) : undefined,
          title: action?.title ?? title,
          checklist:
            action?.checklist ??
            items
              .split('\n')
              .map(x => x.trim())
              .filter(Boolean)
        })
      }

      await refreshAll()
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : 'Could not save the decision.'

      if (action) {
        setActionErrors(prev => ({ ...prev, [action.id]: errMessage }))
      }

      setMessage(errMessage)
    } finally {
      setBusy(false)

      if (action) {
        setBusyIds(prev => ({ ...prev, [action.id]: false }))
        setBusyCommands(prev => {
          const next = { ...prev }

          delete next[action.id]

          return next
        })
      }
    }
  }

  const getConnector = (type: string) => inbox?.connectors?.find(c => c.actionType === type)
  const isConnectorEnabled = (type: string) => getConnector(type)?.enabled ?? Boolean(inbox?.enabled)

  const pendingActions = (inbox?.actions ?? []).filter(action => action.status === 'pending')
  const historyActions = (inbox?.actions ?? []).filter(action => action.status !== 'pending')

  const recentNonPendingActions = (actionsInbox?.actions ?? [])
    .filter(action => action.status !== 'pending')
    .slice()
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
    .slice(0, 5)

  const gateConnectors = inbox?.connectors ?? []
  const liveGateCount = liveConnectorCount(gateConnectors)
  const totalGateCount = gateConnectors.length

  const renderGateSummary = () => (
    <div
      className='mc-receipt-box'
      aria-label='Recent Verified Dispatches and Gate Policy'
      style={{ marginTop: 12, textAlign: 'left' }}
    >
      <div
        className='mc-receipt-meta'
        style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}
      >
        <strong style={{ fontSize: '0.84rem' }}>Recent Verified Dispatches &amp; Gate Policy</strong>
        <span className='mc-pill' data-tone={liveGateCount > 0 ? 'ok' : 'neutral'}>
          {liveGateCount}/{totalGateCount} live · approval-gated
        </span>
      </div>
      {recentNonPendingActions.length === 0 ? (
        <p className='mc-note' style={{ margin: 0 }}>
          No non-pending dispatches recorded yet. All outbound connector actions remain gated for owner approval.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
          {recentNonPendingActions.map(action => {
            const actionType = action.action_type || 'clickup_kickoff'
            const connector = getConnector(actionType)

            const typeMeta = actionTypeLabels[actionType] || {
              label: actionType.replaceAll('_', ' '),
              tone: 'neutral'
            }

            const appLabel = connector?.app ? `${connector.app} · ${actionType}` : `${typeMeta.label} · ${actionType}`

            return (
              <li
                key={action.id}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: '0.8rem'
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span className='mc-pill' data-status={action.status}>
                    {action.status.replaceAll('_', ' ')}
                  </span>
                  <span className='mc-pill mc-pill-subtle'>{appLabel}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {action.title}
                  </span>
                </span>
                <time dateTime={action.updated_at} style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>
                  {formatStamp(action.updated_at)}
                </time>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )

  const pendingNonExpired = pendingActions.filter(
    action =>
      new Date(action.expires_at).getTime() > Date.now() && isConnectorEnabled(action.action_type || 'clickup_kickoff')
  )

  async function handleAuthorize(
    action: ExtendedMissionAction,
    opts: { expired: boolean; connectorEnabled: boolean; label: string; needsConfirm?: boolean }
  ) {
    if (busy || busyIds[action.id]) return

    if (opts.needsConfirm && !confirmedRisk[action.id]) {
      const err = 'Tick the pre-flight confirmation box before dispatching this high-risk action.'

      setActionErrors(prev => ({ ...prev, [action.id]: err }))
      setMessage(err)

      return
    }

    if (opts.expired) {
      const err = 'This proposal has expired. Close it or stage a new proposal.'

      setActionErrors(prev => ({ ...prev, [action.id]: err }))
      setMessage(err)

      return
    }

    if (!opts.connectorEnabled) {
      const err = `Connector "${opts.label}" is currently disabled.`

      setActionErrors(prev => ({ ...prev, [action.id]: err }))
      setMessage(err)

      return
    }

    await decide('approve', action)
  }

  async function handleCancel(action: ExtendedMissionAction, opts: { expired: boolean }) {
    if (busy || busyIds[action.id]) return

    if (opts.expired) {
      await decide('expire', action)

      return
    }

    const cancelReason = reasons[action.id]?.trim() || 'Denied by owner'

    await decide('reject', action, cancelReason)
  }

  async function approveAllPending() {
    if (!pendingNonExpired.length) return
    setBusy(true)
    setMessage('')
    const failures: string[] = []

    for (const action of pendingNonExpired) {
      setBusyIds(prev => ({ ...prev, [action.id]: true }))
      setBusyCommands(prev => ({ ...prev, [action.id]: 'approve' }))
      clearActionError(action.id)

      try {
        await exchange(undefined, {
          command: 'approve',
          missionId: action.mission_id,
          actionId: action.id,
          title: action.title,
          checklist: action.checklist
        })
      } catch (err) {
        const errText = err instanceof Error ? err.message : 'failed'

        setActionErrors(prev => ({ ...prev, [action.id]: errText }))
        failures.push(`${action.title}: ${errText}`)
      } finally {
        setBusyIds(prev => ({ ...prev, [action.id]: false }))
        setBusyCommands(prev => {
          const next = { ...prev }

          delete next[action.id]

          return next
        })
      }
    }

    await refreshAll()

    if (failures.length) {
      setMessage(`Some staged approvals failed: ${failures.join('; ')}`)
    }

    setBusy(false)
  }

  const propose = Boolean(
    missionId && (inbox?.destination || inbox?.enabled) && (!mission || mission.lifecycle === 'active')
  )

  const missionTitleById = new Map((missionsData?.missions ?? []).map(m => [m.id, m.title]))

  return (
    <section className='mc-panel mc-live-section' aria-label='Mission approvals'>
      <div className='mc-panel-heading'>
        <div>
          <span>APPROVAL QUEUE</span>
          <h3>{missionId ? 'Action approvals' : 'Mission approvals'}</h3>
        </div>
        {pendingNonExpired.length > 0 && (
          <div className='mc-live-actions' style={{ marginTop: 0 }}>
            <span className='mc-pill' data-tone='accent'>
              {pendingNonExpired.length} staged
            </span>
            {pendingNonExpired.length > 1 && (
              <button
                type='button'
                className='mc-btn-primary'
                disabled={busy || !inbox?.enabled}
                onClick={() => void approveAllPending()}
              >
                Approve all staged ({pendingNonExpired.length})
              </button>
            )}
          </div>
        )}
      </div>

      {(message || (inbox && !inbox.enabled) || (!inbox && !message)) && (
        <div className='mc-approvals-alerts'>
          {message && (
            <AlertBanner
              variant='danger'
              title='Approval queue error'
              dismissible
              action={{
                label: 'Refresh',
                onClick: () => {
                  setMessage('')
                  void refreshAll()
                }
              }}
              onOpenChange={open => {
                if (!open) setMessage('')
              }}
            >
              {message}
            </AlertBanner>
          )}
          {inbox && !inbox.enabled && (
            <AlertBanner variant='warning' title='External dispatch is disabled'>
              Enable Mission Control connector webhooks before authorizing outbound dispatches.
            </AlertBanner>
          )}
          {!inbox && !message && (
            <AlertBanner variant='info' title='Loading decisions…'>
              Syncing pending approval requests and connector readiness.
            </AlertBanner>
          )}
        </div>
      )}

      {inbox && inbox.actions.length === 0 && (
        <div className='mc-approvals-subsection'>
          <div className='mc-approvals-empty'>
            <EmptyState
              variant='first-use'
              size='sm'
              meta='Queue clear'
              title='No proposals recorded'
              description={
                propose
                  ? 'Use Stage External Action below to propose a connector action for owner review.'
                  : 'Agent-staged proposals and owner-queued external actions will appear here for authorization.'
              }
            />
            {renderGateSummary()}
          </div>
        </div>
      )}

      {inbox && inbox.actions.length > 0 && (
        <>
          <div className='mc-approvals-subsection'>
            <div className='mc-approvals-subsection-head'>
              <span>Pending authorizations ({pendingActions.length})</span>
            </div>

            {pendingActions.length === 0 ? (
              <div className='mc-approvals-empty'>
                <EmptyState
                  variant='no-results'
                  size='sm'
                  meta='0 pending'
                  title='No pending approvals'
                  description='All staged proposals have been resolved. Receipts and history appear below.'
                />
                {renderGateSummary()}
              </div>
            ) : (
              <div className='mc-approvals-list'>
                {pendingActions.map(action => {
                  const expired = new Date(action.expires_at).getTime() <= Date.now()
                  const currentActionType = action.action_type || 'clickup_kickoff'

                  const typeMeta = actionTypeLabels[currentActionType] || {
                    label: currentActionType.replaceAll('_', ' '),
                    tone: 'neutral'
                  }

                  const connector = getConnector(currentActionType)
                  const connectorEnabled = isConnectorEnabled(currentActionType)
                  const agentStaged = isAgentStagedAction(action)
                  const isHighRisk = HIGH_RISK_ACTION_TYPES.has(currentActionType)

                  const payloadEntries =
                    action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload)
                      ? Object.entries(action.payload).filter(([, v]) => v !== undefined && v !== null && v !== '')
                      : []

                  const payloadVerified = arePayloadFieldsVerified(
                    action,
                    currentActionType,
                    payloadEntries,
                    inbox.destination
                  )

                  const linkedMissionTitle =
                    mission?.id === action.mission_id ? mission.title : missionTitleById.get(action.mission_id)

                  const missionLinked = Boolean(action.mission_id)

                  const preflightChecks: PreflightCheck[] = [
                    {
                      key: 'connector',
                      label: connectorEnabled
                        ? `Connector: ${connector?.app ?? typeMeta.label} enabled`
                        : `Connector: ${connector?.app ?? typeMeta.label} disabled`,
                      state: connectorEnabled ? 'pass' : 'fail'
                    },
                    {
                      key: 'payload',
                      label: payloadVerified
                        ? `Payload verified (${payloadEntries.length || action.checklist.length})`
                        : 'Payload incomplete',
                      state: payloadVerified ? 'pass' : 'warn'
                    },
                    {
                      key: 'mission',
                      label: missionLinked
                        ? linkedMissionTitle
                          ? `Mission: ${linkedMissionTitle}`
                          : 'Mission linked'
                        : 'Mission unlinked',
                      state: missionLinked ? 'pass' : 'fail'
                    }
                  ]

                  const passedCount = preflightChecks.filter(c => c.state === 'pass').length

                  const preflightState: PreflightCheck['state'] = preflightChecks.some(c => c.state === 'fail')
                    ? 'fail'
                    : preflightChecks.some(c => c.state === 'warn')
                      ? 'warn'
                      : 'pass'

                  const cardBusy = busy || Boolean(busyIds[action.id])
                  const activeCommand = busyCommands[action.id]
                  const actionError = actionErrors[action.id]

                  const approvalStatus: ApprovalStatus =
                    activeCommand === 'approve' ? 'approved' : activeCommand === 'reject' ? 'denied' : 'pending'

                  const details = buildApprovalDetails(action, currentActionType, payloadEntries)
                  const originLabel = agentStaged ? 'Agent-staged' : 'Owner-queued'

                  return (
                    <article key={action.id} className='mc-approval-pending-item'>
                      <div className='mc-approval-pending-meta'>
                        <div className='mc-approval-badges'>
                          <span className='mc-pill' data-tone={typeMeta.tone}>
                            {typeMeta.label}
                          </span>
                          <span className='mc-pill' data-status={action.status}>
                            {busyIds[action.id]
                              ? activeCommand === 'approve'
                                ? 'Dispatching…'
                                : 'Updating…'
                              : action.status.replaceAll('_', ' ')}
                          </span>
                          {agentStaged && (
                            <span className='mc-pill' data-tone='accent'>
                              Agent-staged
                            </span>
                          )}
                          {expired && (
                            <span className='mc-pill' data-tone='warn'>
                              Expired
                            </span>
                          )}
                          <span className='mc-pill mc-pill-subtle'>Rev {action.revision}</span>
                        </div>
                        {!missionId && (
                          <button
                            type='button'
                            className='mc-approval-link'
                            onClick={() => {
                              selectMission(action.mission_id)
                              window.dispatchEvent(new Event('mc-open-missions-tab'))
                            }}
                          >
                            Open mission
                          </button>
                        )}
                      </div>

                      <div className='mc-preflight-panel' aria-label='Pre-flight checks'>
                        <div className='mc-preflight-panel-head'>
                          <span>Checks before dispatch</span>
                          <span className='mc-preflight-summary' data-state={preflightState}>
                            {passedCount} of {preflightChecks.length} passed
                            {isHighRisk && !confirmedRisk[action.id] ? ' · 1 needs you' : ''}
                          </span>
                        </div>
                        <div className='mc-preflight-rows'>
                          {preflightChecks.map(check => (
                            <div key={check.key} className='mc-preflight-row'>
                              <span className='mc-preflight-row-left' data-state={check.state}>
                                <PreflightIcon state={check.state} />
                                <span>{check.label}</span>
                              </span>
                              <span className='mc-preflight-row-evidence'>
                                {check.state === 'pass' ? 'Verified' : check.state === 'warn' ? 'Review' : 'Blocked'}
                              </span>
                            </div>
                          ))}
                        </div>
                        {isHighRisk && (
                          <label className='mc-preflight-confirm-box'>
                            <input
                              type='checkbox'
                              checked={Boolean(confirmedRisk[action.id])}
                              onChange={e => {
                                clearActionError(action.id)
                                setConfirmedRisk(prev => ({ ...prev, [action.id]: e.target.checked }))
                              }}
                            />
                            <span>I verified the recipient, amount, and details for this irreversible action</span>
                          </label>
                        )}
                      </div>

                      <ApprovalRequest
                        className='mc-approval-request-card'
                        overline={`${originLabel} · ${typeMeta.label}`}
                        title={action.title}
                        description={action.reason ?? undefined}
                        risk={isHighRisk ? 'high' : 'low'}
                        warning={
                          isHighRisk
                            ? 'External financial or e-signature action — cannot be automatically undone after dispatch.'
                            : undefined
                        }
                        expiry={
                          expired
                            ? `Expired ${formatStamp(action.expires_at)}`
                            : `Expires ${formatStamp(action.expires_at)}`
                        }
                        details={details}
                        icon={getActionIcon(currentActionType)}
                        allowAlways={false}
                        status={approvalStatus}
                        onApprove={() =>
                          void handleAuthorize(action, {
                            expired,
                            connectorEnabled,
                            label: typeMeta.label,
                            needsConfirm: isHighRisk
                          })
                        }
                        onDeny={() => void handleCancel(action, { expired })}
                      />

                      {actionError && (
                        <AlertBanner
                          variant='danger'
                          title='Action failed'
                          dismissible
                          onOpenChange={open => {
                            if (!open) clearActionError(action.id)
                          }}
                        >
                          {actionError}
                        </AlertBanner>
                      )}

                      {expired ? (
                        <AlertBanner
                          variant='warning'
                          title='Proposal window expired'
                          action={{
                            label: cardBusy ? 'Closing…' : 'Close expired proposal',
                            onClick: () => {
                              if (!cardBusy) void decide('expire', action)
                            }
                          }}
                        >
                          This proposal expired before authorization. Close it or stage a fresh proposal.
                        </AlertBanner>
                      ) : (
                        <div className='mc-approval-secondary-controls'>
                          <label className='mc-approval-reason-field'>
                            <span>Optional cancel reason (required for revision)</span>
                            <input
                              maxLength={1000}
                              placeholder='Explain why to deny or what to revise…'
                              value={reasons[action.id] || ''}
                              onChange={e => setReasons(prev => ({ ...prev, [action.id]: e.target.value }))}
                            />
                          </label>
                          <button
                            type='button'
                            className='mc-btn-secondary'
                            disabled={cardBusy || !reasons[action.id]?.trim()}
                            onClick={() => void decide('revise', action)}
                          >
                            {busyIds[action.id] && activeCommand === 'revise'
                              ? 'Requesting…'
                              : 'Request revision'}
                          </button>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </div>

          <div className='mc-approvals-subsection'>
            <div className='mc-approvals-subsection-head'>
              <span>History &amp; receipts ({historyActions.length})</span>
            </div>

            {historyActions.length === 0 ? (
              <div className='mc-approvals-empty'>
                <EmptyState
                  variant='first-use'
                  size='sm'
                  meta='0 completed'
                  title='No history or receipts yet'
                  description='Authorized dispatches, verified receipts, and closed proposals will be logged here.'
                />
              </div>
            ) : (
              <div className='mc-approvals-list'>
                {historyActions.map(action => {
                  const currentActionType = action.action_type || 'clickup_kickoff'

                  const typeMeta = actionTypeLabels[currentActionType] || {
                    label: currentActionType.replaceAll('_', ' '),
                    tone: 'neutral'
                  }

                  const receipt = action.receipt && typeof action.receipt === 'object' ? action.receipt : null
                  const receiptUrl = getHttpsUrl(receipt?.url)

                  const receiptExternalId =
                    typeof receipt?.externalId === 'string' || typeof receipt?.externalId === 'number'
                      ? String(receipt.externalId)
                      : null

                  const receiptProvider = typeof receipt?.provider === 'string' ? receipt.provider : null

                  const hasReceiptDetails = Boolean(
                    receiptUrl || receiptExternalId || receiptProvider || action.execution_id
                  )

                  const agentStaged = isAgentStagedAction(action)

                  const payloadEntries =
                    action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload)
                      ? Object.entries(action.payload).filter(([, v]) => v !== undefined && v !== null && v !== '')
                      : []

                  const cardBusy = busy || Boolean(busyIds[action.id])
                  const actionError = actionErrors[action.id]

                  return (
                    <article key={action.id} className='mc-approval-card'>
                      <div className='mc-approval-card-head'>
                        <div>
                          <div className='mc-approval-badges'>
                            <span className='mc-pill' data-tone={typeMeta.tone}>
                              {typeMeta.label}
                            </span>
                            <span className='mc-pill' data-status={action.status}>
                              {action.status.replaceAll('_', ' ')}
                            </span>
                            {agentStaged && (
                              <span className='mc-pill' data-tone='accent'>
                                Agent-staged
                              </span>
                            )}
                            <span className='mc-pill mc-pill-subtle'>Rev {action.revision}</span>
                          </div>
                          <strong>{action.title}</strong>
                        </div>
                        {!missionId && (
                          <button
                            type='button'
                            className='mc-approval-link'
                            onClick={() => {
                              selectMission(action.mission_id)
                              window.dispatchEvent(new Event('mc-open-missions-tab'))
                            }}
                          >
                            Open mission
                          </button>
                        )}
                      </div>

                      <p className='mc-note'>
                        {action.destination
                          ? `Destination: ${action.destination}`
                          : currentActionType === 'clickup_kickoff' && action.list_id
                            ? `ClickUp list ${action.list_id}`
                            : 'External connector'}
                      </p>

                      {hasReceiptDetails && (
                        <div className='mc-receipt-box'>
                          <div className='mc-receipt-meta'>
                            {receiptProvider && (
                              <span className='mc-pill mc-pill-subtle'>Provider: {receiptProvider}</span>
                            )}
                            {receiptExternalId && (
                              <span className='mc-execution-receipt'>
                                External ID: <code>{receiptExternalId}</code>
                              </span>
                            )}
                            {action.execution_id && (
                              <span className='mc-execution-receipt'>
                                Execution ID: <code>{action.execution_id}</code>
                              </span>
                            )}
                          </div>
                          {receiptUrl && (
                            <a href={receiptUrl} target='_blank' rel='noreferrer' className='mc-receipt-link'>
                              Open verified receipt
                            </a>
                          )}
                        </div>
                      )}

                      {payloadEntries.length > 0 && (
                        <div className='mc-receipt-box' aria-label='Staged action payload'>
                          {payloadEntries.map(([key, val]) => (
                            <div key={key} style={{ fontSize: '0.82rem', overflowWrap: 'anywhere' }}>
                              <strong style={{ marginRight: '6px', color: 'var(--mc-muted)' }}>
                                {PAYLOAD_FIELD_LABELS[key] ?? key}:
                              </strong>
                              <span style={{ whiteSpace: 'pre-wrap' }}>{formatPayloadValue(val)}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {action.checklist.length > 0 && (
                        <ul className='mc-approval-checklist'>
                          {action.checklist.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      )}

                      {action.reason && <p className='mc-note'>{action.reason}</p>}

                      {currentActionType === 'clickup_kickoff' && !receiptUrl && action.task_id && (
                        <p>
                          <a
                            href={'https://app.clickup.com/t/' + encodeURIComponent(action.task_id)}
                            target='_blank'
                            rel='noreferrer'
                            className='mc-receipt-link'
                          >
                            {action.status === 'verified' ? 'Open verified task' : 'Inspect original task'}
                          </a>
                        </p>
                      )}

                      {actionError && (
                        <AlertBanner
                          variant='danger'
                          title='Reconcile failed'
                          dismissible
                          onOpenChange={open => {
                            if (!open) clearActionError(action.id)
                          }}
                        >
                          {actionError}
                        </AlertBanner>
                      )}

                      {['dispatching', 'needs_review'].includes(action.status) && (
                        <button
                          type='button'
                          className='mc-btn-secondary'
                          disabled={cardBusy}
                          onClick={() => void decide('reconcile', action)}
                        >
                          {busyIds[action.id] ? 'Verifying…' : 'Verify existing action'}
                        </button>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </>
      )}

      {propose && (
        <form
          className='mc-live-form mc-approval-propose mc-action-composer'
          onSubmit={e => {
            e.preventDefault()
            void decide('propose')
          }}
        >
          <div className='mc-form-span-full mc-composer-head'>
            <span>STAGE EXTERNAL ACTION</span>
            <p className='mc-note'>Choose an external connector action and review pre-filled mission details.</p>
          </div>

          <label className='mc-form-span-full'>
            Connector action
            <select value={actionType} onChange={e => handleActionTypeChange(e.target.value as ActionType)}>
              {ACTION_TYPE_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className='mc-form-span-full'>
            Proposal title
            <input required maxLength={180} value={title} onChange={e => setTitle(e.target.value)} />
          </label>

          {actionType === 'clickup_kickoff' && (
            <>
              <label className='mc-form-span-full'>
                ClickUp list destination
                <input
                  value={destination}
                  placeholder={inbox?.destination ?? 'List ID'}
                  onChange={e => setDestination(e.target.value)}
                />
              </label>
              <label className='mc-form-span-full'>
                Checklist, one item per line
                <textarea required rows={4} value={items} onChange={e => setItems(e.target.value)} />
              </label>
            </>
          )}

          {actionType === 'email_draft' && (
            <>
              <label>
                Recipient email
                <input
                  type='email'
                  required
                  placeholder='client@company.com'
                  value={recipient}
                  onChange={e => setRecipient(e.target.value)}
                />
              </label>
              <label>
                Email subject
                <input required maxLength={180} value={subject} onChange={e => setSubject(e.target.value)} />
              </label>
              <label>
                CC (optional)
                <input placeholder='partner@company.com' value={cc} onChange={e => setCc(e.target.value)} />
              </label>
              <label>
                Gmail Thread ID (optional)
                <input placeholder='18c9f...' value={threadId} onChange={e => setThreadId(e.target.value)} />
              </label>
              <label className='mc-form-span-full'>
                Email body
                <textarea required rows={4} value={body} onChange={e => setBody(e.target.value)} />
              </label>
            </>
          )}

          {actionType === 'invoice_draft' && (
            <>
              <label>
                QBO client
                <input required placeholder='Client name' value={client} onChange={e => setClient(e.target.value)} />
              </label>
              <label>
                Amount
                <input required placeholder='2500.00' value={amount} onChange={e => setAmount(e.target.value)} />
              </label>
              <label className='mc-form-span-full'>
                Invoice description
                <textarea required rows={3} value={description} onChange={e => setDescription(e.target.value)} />
              </label>
            </>
          )}

          {actionType === 'crm_update' && (
            <>
              <label>
                Airtable record
                <input
                  required
                  placeholder='Record ID or name'
                  value={record}
                  onChange={e => setRecord(e.target.value)}
                />
              </label>
              <label>
                Pipeline stage
                <input required placeholder='e.g. Onboarding' value={stage} onChange={e => setStage(e.target.value)} />
              </label>
            </>
          )}

          {actionType === 'drive_artifact' && (
            <>
              <label>
                Drive folder
                <input
                  required
                  placeholder='Folder ID or path'
                  value={folder}
                  onChange={e => setFolder(e.target.value)}
                />
              </label>
              <label>
                Document title
                <input required maxLength={180} value={docTitle} onChange={e => setDocTitle(e.target.value)} />
              </label>
              <label className='mc-form-span-full'>
                Document content
                <textarea required rows={4} value={content} onChange={e => setContent(e.target.value)} />
              </label>
            </>
          )}

          {actionType === 'sheet_row' && (
            <>
              <label>
                Sheet tab
                <input required placeholder='e.g. Client Tracker' value={tab} onChange={e => setTab(e.target.value)} />
              </label>
              <label className='mc-form-span-full'>
                Row values
                <textarea
                  required
                  rows={3}
                  placeholder='Comma-separated values or JSON row'
                  value={row}
                  onChange={e => setRow(e.target.value)}
                />
              </label>
            </>
          )}

          {actionType === 'slack_brief' && (
            <>
              <label className='mc-form-span-full'>
                Slack channel
                <input
                  required
                  placeholder='#client-delivery'
                  value={channel}
                  onChange={e => setChannel(e.target.value)}
                />
              </label>
              <label className='mc-form-span-full'>
                Brief message
                <textarea required rows={4} value={slackMessage} onChange={e => setSlackMessage(e.target.value)} />
              </label>
            </>
          )}

          {actionType === 'contract_send' && (
            <>
              <label>
                Signer email
                <input
                  type='email'
                  required
                  placeholder='signer@company.com'
                  value={signerEmail}
                  onChange={e => setSignerEmail(e.target.value)}
                />
              </label>
              <label>
                SOW title
                <input required maxLength={180} value={sowTitle} onChange={e => setSowTitle(e.target.value)} />
              </label>
            </>
          )}

          <div className='mc-form-span-full'>
            <button type='submit' className='mc-btn-primary' disabled={busy}>
              Save proposal for approval
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
