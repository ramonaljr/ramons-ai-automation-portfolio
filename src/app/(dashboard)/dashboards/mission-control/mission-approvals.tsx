'use client'

import { useEffect, useState } from 'react'

import type { Mission } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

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

  if (!response.ok) throw new Error(data.error || 'The approval service is unavailable.')

  return data as ActionsInbox
}

export function MissionApprovals({ missionId, mission }: { missionId?: string; mission?: Mission }) {
  const { actionsInbox, refreshAll } = useMissionControl()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({})
  const [reasons, setReasons] = useState<Record<string, string>>({})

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

  async function decide(command: string, action?: ExtendedMissionAction) {
    setBusy(true)
    if (action) setBusyIds(prev => ({ ...prev, [action.id]: true }))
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
          reason: action ? reasons[action.id] : undefined,
          title: action?.title ?? title,
          checklist: action?.checklist ?? items
            .split('\n')
            .map(x => x.trim())
            .filter(Boolean)
        })
      }

      await refreshAll()
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not save the decision.')
    } finally {
      setBusy(false)
      if (action) setBusyIds(prev => ({ ...prev, [action.id]: false }))
    }
  }

  const isConnectorEnabled = (type: string) =>
    inbox?.connectors?.find(c => c.actionType === type)?.enabled ?? Boolean(inbox?.enabled)

  const pendingNonExpired = (inbox?.actions ?? []).filter(
    action =>
      action.status === 'pending' &&
      new Date(action.expires_at).getTime() > Date.now() &&
      isConnectorEnabled(action.action_type || 'clickup_kickoff')
  )

  async function approveAllPending() {
    if (!pendingNonExpired.length) return
    setBusy(true)
    setMessage('')
    const failures: string[] = []

    for (const action of pendingNonExpired) {
      setBusyIds(prev => ({ ...prev, [action.id]: true }))

      try {
        await exchange(undefined, {
          command: 'approve',
          missionId: action.mission_id,
          actionId: action.id,
          title: action.title,
          checklist: action.checklist
        })
      } catch (err) {
        failures.push(`${action.title}: ${err instanceof Error ? err.message : 'failed'}`)
      } finally {
        setBusyIds(prev => ({ ...prev, [action.id]: false }))
      }
    }

    await refreshAll()

    if (failures.length) {
      setMessage(`Some staged approvals failed: ${failures.join('; ')}`)
    }

    setBusy(false)
  }

  const propose = Boolean(
    missionId &&
      (inbox?.destination || inbox?.enabled) &&
      (!mission || mission.lifecycle === 'active')
  )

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
      {message && (
        <p className='mc-live-alert' role='alert'>
          {message}{' '}
          <button
            type='button'
            onClick={() => {
              setMessage('')
              void refreshAll()
            }}
          >
            Refresh
          </button>
        </p>
      )}
      {inbox && !inbox.enabled && <p className='mc-note'>External dispatch is disabled.</p>}
      {!inbox && !message && <p className='mc-note'>Loading decisions…</p>}
      {inbox && !inbox.actions.length && <p className='mc-note'>No proposals recorded.</p>}
      <div className='mc-approvals-list'>
        {inbox?.actions.map(action => {
          const expired = new Date(action.expires_at).getTime() <= Date.now()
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
          const hasReceiptDetails = Boolean(receiptUrl || receiptExternalId || receiptProvider || action.execution_id)
          const agentStaged = isAgentStagedAction(action)

          const payloadEntries =
            action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload)
              ? Object.entries(action.payload).filter(([, v]) => v !== undefined && v !== null && v !== '')
              : []

          const cardBusy = busy || Boolean(busyIds[action.id])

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
                  <a href={'?mission=' + action.mission_id + '#missions'} className='mc-approval-link'>
                    Open mission
                  </a>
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

              {action.status === 'pending' && (
                <div className='mc-live-form mc-approval-actions'>
                  <small className='mc-note'>Expires {new Date(action.expires_at).toLocaleString()}</small>
                  {expired ? (
                    <button
                      type='button'
                      className='mc-btn-secondary'
                      disabled={cardBusy}
                      onClick={() => void decide('expire', action)}
                    >
                      Close expired proposal
                    </button>
                  ) : (
                    <>
                      <button
                        type='button'
                        className='mc-btn-primary'
                        disabled={cardBusy || !isConnectorEnabled(currentActionType)}
                        onClick={() => void decide('approve', action)}
                      >
                        {busyIds[action.id]
                          ? 'Dispatching…'
                          : currentActionType === 'clickup_kickoff'
                            ? 'Approve and create task'
                            : 'Approve & dispatch'}
                      </button>
                      <label>
                        Reason for revision or rejection
                        <input
                          maxLength={1000}
                          value={reasons[action.id] || ''}
                          onChange={e => setReasons({ ...reasons, [action.id]: e.target.value })}
                        />
                      </label>
                      <div className='mc-live-actions'>
                        {['revise', 'reject'].map(cmd => (
                          <button
                            key={cmd}
                            type='button'
                            className='mc-btn-secondary'
                            disabled={cardBusy || !reasons[action.id]?.trim()}
                            onClick={() => void decide(cmd, action)}
                          >
                            {cmd === 'revise' ? 'Request revision' : 'Reject'}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {['dispatching', 'needs_review'].includes(action.status) && (
                <button
                  type='button'
                  className='mc-btn-secondary'
                  disabled={cardBusy}
                  onClick={() => void decide('reconcile', action)}
                >
                  Verify existing action
                </button>
              )}
            </article>
          )
        })}
      </div>
      {propose && (
        <form
          className='mc-live-form mc-approval-propose mc-action-composer'
          onSubmit={e => {
            e.preventDefault()
            void decide('propose')
          }}
        >
          <div className='mc-form-span-full mc-composer-head'>
            <span>TYPED ACTION COMPOSER</span>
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
                <input
                  placeholder='partner@company.com'
                  value={cc}
                  onChange={e => setCc(e.target.value)}
                />
              </label>
              <label>
                Gmail Thread ID (optional)
                <input
                  placeholder='18c9f...'
                  value={threadId}
                  onChange={e => setThreadId(e.target.value)}
                />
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
                <input required placeholder='Record ID or name' value={record} onChange={e => setRecord(e.target.value)} />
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
                <input required placeholder='Folder ID or path' value={folder} onChange={e => setFolder(e.target.value)} />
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
                <input required placeholder='#client-delivery' value={channel} onChange={e => setChannel(e.target.value)} />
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
