'use client'

import { useId, useState } from 'react'

import { ChevronDown } from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { ApprovalState } from '@/lib/mission-control/approval-state'
import { emailDraftProblemText, type EmailDraftEdit } from '@/lib/mission-control/email-draft'
import { formatStamp } from '@/lib/mission-control/time'

import type { ExtendedMissionAction } from '../mission-control-context'

export type ApprovalDetail = { label: string; value: string }

type Command = 'approve' | 'reject' | 'revise' | 'expire' | 'edit'

/** One pending approval: a single line until it is opened, then the message, its problems and the other choices. */
export function ApprovalItem({
  action,
  appLabel,
  missionTitle,
  missing,
  state,
  details,
  disabled,
  running,
  error,
  now,
  onDecide,
  onSaveDraft,
  onOpenMission
}: {
  action: ExtendedMissionAction
  appLabel: string
  missionTitle?: string
  missing: string[]
  state: ApprovalState
  details: ApprovalDetail[]
  disabled: boolean
  running?: string
  error?: string
  now: number
  onDecide: (command: Command, reason?: string) => void
  onSaveDraft: (draft: EmailDraftEdit) => void
  onOpenMission?: () => void
}) {
  const id = useId()
  const check = action.emailCheck
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [reason, setReason] = useState('')

  const [draft, setDraft] = useState<EmailDraftEdit>({
    recipient: check?.recipient ?? '',
    subject: check?.subject ?? '',
    body: check?.body ?? ''
  })

  const showForm = Boolean(check) && (editing || state === 'fix')
  const where = check ? (check.recipient ? `To ${check.recipient}` : 'No email address') : action.destination

  const stateText = {
    ready: 'Ready',
    confirm: 'Check first',
    fix: 'Needs a fix',
    off: `${appLabel} is off`,
    expired: 'Expired'
  }[state]

  return (
    <article className='mc-appr' data-state={state} data-open={open}>
      <div className='mc-appr-row'>
        <button
          type='button'
          className='mc-appr-toggle'
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(value => !value)}
        >
          <ChevronDown size={16} aria-hidden='true' className='mc-appr-chev' />
          <span className='mc-appr-text'>
            <strong>{action.title}</strong>
            <span>
              {[appLabel, where, state === 'expired' ? null : `expires ${formatCountdown(action.expires_at, now)}`]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        </button>
        <span className='mc-appr-state'>{stateText}</span>
        {state === 'ready' && (
          <button type='button' className='mc-btn-primary' disabled={disabled} onClick={() => onDecide('approve')}>
            {running === 'approve' ? 'Approving…' : 'Approve'}
          </button>
        )}
        {(state === 'fix' || state === 'confirm') && !open && (
          <button type='button' className='mc-btn-secondary' onClick={() => setOpen(true)}>
            {state === 'fix' ? (check ? 'Fix draft' : 'See what’s missing') : 'Review'}
          </button>
        )}
        {state === 'expired' && (
          <button type='button' className='mc-btn-secondary' disabled={disabled} onClick={() => onDecide('expire')}>
            {running === 'expire' ? 'Clearing…' : 'Clear'}
          </button>
        )}
      </div>

      {error && (
        <p className='mc-appr-error' role='alert'>
          {error}
        </p>
      )}

      {open && (
        <div className='mc-appr-body' id={id}>
          {state === 'fix' && (
            <ul className='mc-appr-problems'>
              {check
                ? check.problems.map(problem => (
                    <li key={problem}>
                      {emailDraftProblemText[problem]}
                      {problem === 'placeholder' ? ` ${check.placeholders.join(', ')}` : ''}
                    </li>
                  ))
                : missing.length > 0 && <li>This has no {missing.join(' or ')}, so it would fail. Ask for changes.</li>}
            </ul>
          )}

          {showForm ? (
            <form
              className='mc-appr-form'
              onSubmit={event => {
                event.preventDefault()
                onSaveDraft(draft)
              }}
            >
              <label>
                To
                <input
                  type='email'
                  required
                  value={draft.recipient}
                  onChange={event => setDraft(value => ({ ...value, recipient: event.target.value }))}
                />
              </label>
              <label>
                Subject
                <input
                  required
                  maxLength={200}
                  value={draft.subject}
                  onChange={event => setDraft(value => ({ ...value, subject: event.target.value }))}
                />
              </label>
              <label>
                Message
                <textarea
                  required
                  rows={9}
                  maxLength={6000}
                  value={draft.body}
                  onChange={event => setDraft(value => ({ ...value, body: event.target.value }))}
                />
              </label>
              <div className='mc-appr-actions'>
                <button type='submit' className='mc-btn-primary' disabled={disabled}>
                  {running === 'edit' ? 'Saving…' : 'Save draft'}
                </button>
                {editing && (
                  <button type='button' className='mc-btn-ghost' onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          ) : check ? (
            <div className='mc-appr-mail'>
              <strong>{check.subject}</strong>
              <p>{check.body}</p>
              {state !== 'expired' && (
                <button type='button' className='mc-btn-secondary' onClick={() => setEditing(true)}>
                  Edit draft
                </button>
              )}
            </div>
          ) : (
            <dl className='mc-appr-details'>
              {details.map(row => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          )}

          {state === 'confirm' && (
            <div className='mc-appr-confirm'>
              <label>
                <input type='checkbox' checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
                <span>I checked the recipient, amount and details. This cannot be undone automatically.</span>
              </label>
              <button
                type='button'
                className='mc-btn-primary'
                disabled={disabled || !confirmed}
                onClick={() => onDecide('approve')}
              >
                {running === 'approve' ? 'Approving…' : 'Approve'}
              </button>
            </div>
          )}

          {state !== 'expired' && (
            <details className='mc-fold mc-appr-other-fold'>
              <summary>Reject or ask for changes</summary>
              <div className='mc-appr-other'>
              <label>
                What should change? <small>Needed to ask for changes, optional to reject</small>
                <input maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} />
              </label>
              <div className='mc-appr-actions'>
                <button
                  type='button'
                  className='mc-btn-secondary'
                  disabled={disabled || !reason.trim()}
                  onClick={() => onDecide('revise', reason.trim())}
                >
                  {running === 'revise' ? 'Asking…' : 'Ask for changes'}
                </button>
                <button
                  type='button'
                  className='mc-btn-ghost'
                  disabled={disabled}
                  onClick={() => onDecide('reject', reason.trim() || 'Denied by owner')}
                >
                  {running === 'reject' ? 'Rejecting…' : 'Reject'}
                </button>
              </div>
              </div>
            </details>
          )}

          <p className='mc-appr-foot'>
            {[
              missionTitle ? `Mission: ${missionTitle}` : null,
              `revision ${action.revision}`,
              `${state === 'expired' ? 'expired' : 'expires'} ${formatStamp(action.expires_at)}`,
              action.reason
            ]
              .filter(Boolean)
              .join(' · ')}
            {onOpenMission && (
              <button type='button' className='mc-approval-link' onClick={onOpenMission}>
                Open mission
              </button>
            )}
          </p>
        </div>
      )}
    </article>
  )
}
