'use client'

import { useState } from 'react'

import { ChevronDown, ChevronRight, RotateCcw, Check, Undo2, ExternalLink, Loader2 } from 'lucide-react'

import type { Mission, MissionAssignment } from '@/lib/mission-control/missions'

import { useMissionControl } from './mission-control-context'
import { PlanReview } from './plan-review'

const errorCodeLabels: Record<string, string> = {
  rate_limited: 'Rate limited',
  auth_error: 'Auth error',
  provider_error: 'Provider error',
  timeout: 'Timeout',
  missing_evidence: 'Missing evidence',
  admission: 'Admission',
  reporting: 'Reporting',
  output: 'Output',
  execution: 'Execution'
}

export function formatErrorCode(code?: string | null): string | null {
  if (!code) return null

  return errorCodeLabels[code] || code.replaceAll('_', ' ')
}

export function getLatestBlockReason(mission: Mission, assignmentId: string): string | null {
  const event = mission.audit
    .filter(
      e =>
        e.assignmentId === assignmentId &&
        ['block', 'hermes_blocked', 'hermes_expired', 'return'].includes(e.action)
    )
    .at(-1)

  return event?.note || null
}

export function TodayTriageCard({
  assignment,
  mission,
  onOpenMission
}: {
  assignment: MissionAssignment
  mission: Mission
  onOpenMission: (missionId: string) => void
}) {
  const { busy, pendingCommand, submitMissionCommand, findLatestAttempt } = useMissionControl()
  const [expanded, setExpanded] = useState(false)
  const [returning, setReturning] = useState(false)
  const [returnNote, setReturnNote] = useState('')

  const attempt = findLatestAttempt(assignment.id)
  const errorLabel = formatErrorCode(attempt?.errorCode)
  const blockReason = getLatestBlockReason(mission, assignment.id)
  const isSubmitted = assignment.status === 'submitted'
  const isBlockedWorker = assignment.status === 'blocked' && assignment.executionMode === 'worker'

  const pending = (action: string) =>
    pendingCommand?.action === action && pendingCommand.assignmentId === assignment.id

  const isRoutePlan =
    mission.template === 'custom_mission' && (assignment.key === 'route_plan' || assignment.key === 'replan')

  return (
    <div className='mc-triage-card' data-status={assignment.status}>
      <div className='mc-needs-row' data-status={assignment.status}>
        <span className='mc-dot' data-tone={isSubmitted ? 'accent' : 'warn'} aria-hidden='true' />
        <div className='mc-triage-summary'>
          <div className='mc-triage-title-row'>
            <strong>{mission.title}</strong>
            <span className='mc-pill' data-status={assignment.status}>
              {assignment.status.replaceAll('_', ' ')}
            </span>
            {errorLabel && (
              <span className='mc-pill mc-pill-error' title={`Error code: ${attempt?.errorCode}`}>
                {errorLabel}
              </span>
            )}
          </div>
          <span className='mc-triage-subtitle'>
            {assignment.title} · {assignment.department}
          </span>
        </div>
        <div className='mc-triage-quick-actions'>
          <button
            type='button'
            className='mc-btn-ghost'
            aria-expanded={expanded}
            onClick={() => setExpanded(v => !v)}
            title={expanded ? 'Hide details' : 'Preview details'}
          >
            {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            <span>{expanded ? 'Hide' : 'Preview'}</span>
          </button>

          {isSubmitted && !isRoutePlan && (
            <>
              <button
                type='button'
                className='mc-btn-primary'
                disabled={busy}
                onClick={() =>
                  void submitMissionCommand({
                    action: 'accept',
                    missionId: mission.id,
                    assignmentId: assignment.id,
                    expectedVersion: assignment.version
                  })
                }
              >
                {pending('accept') ? (
                  <Loader2 size={14} className='mc-spin' aria-hidden='true' />
                ) : (
                  <Check size={14} aria-hidden='true' />
                )}{' '}
                {pending('accept') ? 'Accepting…' : 'Accept'}
              </button>
              {assignment.executionMode !== 'external_receipt' && (
                <button
                  type='button'
                  className='mc-btn-secondary'
                  disabled={busy}
                  onClick={() => {
                    setReturning(v => !v)
                    setExpanded(true)
                  }}
                >
                  <Undo2 size={14} aria-hidden='true' /> {pending('return') ? 'Returning…' : 'Return'}
                </button>
              )}
            </>
          )}

          {isBlockedWorker && (
            <button
              type='button'
              className='mc-btn-primary'
              disabled={busy}
              onClick={() =>
                void submitMissionCommand({
                  action: 'retry',
                  missionId: mission.id,
                  assignmentId: assignment.id,
                  expectedVersion: assignment.version,
                  note: blockReason
                    ? `Retried with agent after: ${blockReason}`.slice(0, 3000)
                    : 'Retried with agent from Today.'
                })
              }
            >
              {pending('retry') ? (
                <Loader2 size={14} className='mc-spin' aria-hidden='true' />
              ) : (
                <RotateCcw size={14} aria-hidden='true' />
              )}{' '}
              {pending('retry') ? 'Retrying…' : 'Retry with agent'}
            </button>
          )}

          <button
            type='button'
            className='mc-btn-ghost'
            onClick={() => onOpenMission(mission.id)}
            title='Open in Missions'
          >
            <ExternalLink size={14} aria-hidden='true' />
          </button>
        </div>
      </div>

      {expanded && (
        <div className='mc-triage-detail'>
          {isSubmitted && assignment.artifact ? (
            <div className='mc-triage-artifact'>
              <div className='mc-triage-artifact-meta'>
                <span className='mc-pill'>{assignment.artifact.kind}</span>
                {assignment.artifact.reference && <code>{assignment.artifact.reference}</code>}
              </div>
              <p>{assignment.artifact.summary}</p>
              {isRoutePlan && (
                <div className='mc-triage-plan-actions'>
                  <PlanReview
                    summary={assignment.artifact.summary}
                    busy={busy}
                    kind={assignment.key === 'replan' ? 'replan' : 'route_plan'}
                    assignee={assignment.assignee}
                    onAccept={() =>
                      void submitMissionCommand({
                        action: 'accept',
                        missionId: mission.id,
                        assignmentId: assignment.id,
                        expectedVersion: assignment.version
                      })
                    }
                    onReturn={async note =>
                      (
                        await submitMissionCommand({
                          action: 'return',
                          missionId: mission.id,
                          assignmentId: assignment.id,
                          expectedVersion: assignment.version,
                          note
                        })
                      ).ok
                    }
                  />
                </div>
              )}
            </div>
          ) : (
            <div className='mc-triage-block-reason'>
              <strong>{assignment.status === 'returned' ? 'Returned:' : 'Blocked reason:'}</strong>{' '}
              <span>{blockReason || 'No reason recorded.'}</span>
            </div>
          )}

          {returning && isSubmitted && assignment.executionMode !== 'external_receipt' && (
            <form
              className='mc-triage-return-form'
              onSubmit={async e => {
                e.preventDefault()
                if (!returnNote.trim()) return

                const res = await submitMissionCommand({
                  action: 'return',
                  missionId: mission.id,
                  assignmentId: assignment.id,
                  expectedVersion: assignment.version,
                  note: returnNote.trim()
                })

                if (res.ok) {
                  setReturnNote('')
                  setReturning(false)
                }
              }}
            >
              <input
                type='text'
                placeholder='Reason for returning (required)…'
                value={returnNote}
                onChange={e => setReturnNote(e.target.value)}
                maxLength={3000}
                required
              />
              <button type='submit' className='mc-btn-primary' disabled={busy || !returnNote.trim()}>
                {pending('return') ? 'Returning…' : 'Send return'}
              </button>
              <button type='button' className='mc-btn-ghost' onClick={() => setReturning(false)}>
                Cancel
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  )
}
