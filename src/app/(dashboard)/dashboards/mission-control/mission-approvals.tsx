'use client'

import { useEffect, useState } from 'react'

import { AlertBanner } from '@/components/ui/alert-banner'
import { EmptyState } from '@/components/ui/empty-state'
import { approvalState, missingDetails, type ApprovalState } from '@/lib/mission-control/approval-state'
import type { EmailDraftEdit } from '@/lib/mission-control/email-draft'
import type { Mission } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

import { ApprovalItem, type ApprovalDetail } from './components/approval-item'
import { isConfirmRequest, requestConfirmCode } from './components/confirm-code'
import { useMissionControl, type ActionsInbox, type ExtendedMissionAction } from './mission-control-context'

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

const STATE_ORDER: ApprovalState[] = ['ready', 'confirm', 'fix', 'off', 'expired']
const FIRST_ITEMS = 6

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

function buildApprovalDetails(action: ExtendedMissionAction): ApprovalDetail[] {
  const payload =
    action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload) ? action.payload : {}

  const rows = Object.entries(payload)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => ({ label: PAYLOAD_FIELD_LABELS[key] ?? key, value: formatPayloadValue(value) }))

  if (action.checklist.length > 0 && !('checklist' in payload)) {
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

export function MissionApprovals({ missionId, mission }: { missionId?: string; mission?: Mission }) {
  const { actionsInbox, missionsData, refreshAll, selectMission } = useMissionControl()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({})
  const [busyCommands, setBusyCommands] = useState<Record<string, string>>({})
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({})
  const [showAll, setShowAll] = useState(false)
  const [now, setNow] = useState(() => Date.now())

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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refills the form when the mission or the action changes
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

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)

    return () => window.clearInterval(timer)
  }, [])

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

  async function decide(command: string, action?: ExtendedMissionAction, reason?: string, draft?: EmailDraftEdit) {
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
      } else if (command === 'edit') {
        await exchange(undefined, { command, missionId: action?.mission_id, actionId: action?.id, draft })
      } else {
        await exchange(undefined, {
          command,
          missionId: action?.mission_id ?? missionId,
          actionId: action?.id,
          reason,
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
      } else {
        setMessage(errMessage)
      }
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
  const historyActions = (inbox?.actions ?? []).filter(action => action.status !== 'pending')

  const pendingActions = (inbox?.actions ?? [])
    .filter(action => action.status === 'pending')
    .map(action => {
      const type = action.action_type || 'clickup_kickoff'
      const connector = getConnector(type)

      return {
        action,
        app: connector?.app ?? actionTypeLabels[type]?.label ?? type.replaceAll('_', ' '),
        missing: missingDetails(action, inbox?.destination),
        state: approvalState(action, {
          connectorEnabled: connector?.enabled ?? Boolean(inbox?.enabled),
          defaultList: inbox?.destination,
          now
        })
      }
    })
    .sort(
      (a, b) =>
        STATE_ORDER.indexOf(a.state) - STATE_ORDER.indexOf(b.state) ||
        Date.parse(a.action.expires_at) - Date.parse(b.action.expires_at)
    )

  const countOf = (state: ApprovalState) => pendingActions.filter(item => item.state === state).length
  const readyActions = pendingActions.filter(item => item.state === 'ready').map(item => item.action)

  const summary = [
    [readyActions.length, 'ready'],
    [countOf('confirm'), 'to check first'],
    [countOf('fix'), 'to fix'],
    [countOf('off'), 'waiting for an app that is off'],
    [countOf('expired'), 'expired']
  ]
    .filter(([count]) => Number(count) > 0)
    .map(([count, label]) => `${count} ${label}`)
    .join(' · ')

  async function approveAllPending() {
    if (!readyActions.length) return
    setBusy(true)
    setMessage('')
    const failures: string[] = []

    for (const action of readyActions) {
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
      setMessage(`Some approvals did not go through: ${failures.join('; ')}`)
    }

    setBusy(false)
  }

  const propose = Boolean(
    missionId && (inbox?.destination || inbox?.enabled) && (!mission || mission.lifecycle === 'active')
  )

  const missionTitleById = new Map((missionsData?.missions ?? []).map(m => [m.id, m.title]))

  return (
    <section className='mc-panel mc-live-section' aria-label='Mission approvals'>
      <div className='mc-panel-heading mc-appr-heading'>
        <div>
          <h3>Approvals</h3>
          <p className='mc-note'>
            {summary || 'Nothing is waiting for your approval.'}
            {pendingActions.some(item => item.action.emailCheck)
              ? '. Approving an email saves it as a Gmail draft. Nothing is sent.'
              : ''}
          </p>
        </div>
        {readyActions.length > 1 && (
          <button
            type='button'
            className='mc-btn-secondary'
            disabled={busy || !inbox?.enabled}
            onClick={() => void approveAllPending()}
          >
            Approve all {readyActions.length} ready
          </button>
        )}
      </div>

      {(message || (inbox && !inbox.enabled) || (!inbox && !message)) && (
        <div className='mc-approvals-alerts'>
          {message && (
            <AlertBanner
              variant='danger'
              title='Something went wrong'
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
            <AlertBanner variant='warning' title='Apps are switched off'>
              Approvals can’t go out until the n8n connectors are switched on.
            </AlertBanner>
          )}
          {!inbox && !message && (
            <AlertBanner variant='info' title='Loading approvals…'>
              Checking what is waiting and which apps are on.
            </AlertBanner>
          )}
        </div>
      )}

      {pendingActions.length > 0 && (
        <div className='mc-appr-list'>
          {(showAll ? pendingActions : pendingActions.slice(0, FIRST_ITEMS)).map(({ action, app, missing, state }) => (
            <ApprovalItem
              key={action.id}
              action={action}
              appLabel={app}
              missing={missing}
              state={state}
              missionTitle={mission?.id === action.mission_id ? undefined : missionTitleById.get(action.mission_id)}
              details={buildApprovalDetails(action)}
              disabled={busy || Boolean(busyIds[action.id])}
              running={busyIds[action.id] ? busyCommands[action.id] : undefined}
              error={actionErrors[action.id]}
              now={now}
              onDecide={(command, reason) => void decide(command, action, reason)}
              onSaveDraft={draft => void decide('edit', action, undefined, draft)}
              onOpenMission={
                missionId
                  ? undefined
                  : () => {
                      selectMission(action.mission_id)
                      window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'tasks/missions' }))
                    }
              }
            />
          ))}
          {pendingActions.length > FIRST_ITEMS && (
            <button type='button' className='mc-btn-ghost mc-show-all' onClick={() => setShowAll(value => !value)}>
              {showAll ? 'Show fewer' : `Show all ${pendingActions.length}`}
            </button>
          )}
        </div>
      )}

      {inbox && (
        <>
          <details className='mc-fold'>
            <summary>
              History and receipts <span>{historyActions.length}</span>
            </summary>
            {historyActions.length === 0 ? (
              <div className='mc-approvals-empty'>
                <EmptyState
                  variant='first-use'
                  size='sm'
                  meta='Empty'
                  title='No history yet'
                  description='Approved, rejected and expired items land here, with a link to what was created.'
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
                              window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'tasks/missions' }))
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
                            <div key={key} style={{ fontSize: '0.875rem', overflowWrap: 'anywhere' }}>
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
          </details>
        </>
      )}

      {propose && (
        <details className='mc-fold'>
          <summary>Prepare an action yourself</summary>
        <form
          className='mc-live-form mc-approval-propose mc-action-composer'
          onSubmit={e => {
            e.preventDefault()
            void decide('propose')
          }}
        >
          <div className='mc-form-span-full mc-composer-head'>
            <p className='mc-note'>Pick an app and check the details filled in from the mission. It still waits for your approval.</p>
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
        </details>
      )}
    </section>
  )
}
