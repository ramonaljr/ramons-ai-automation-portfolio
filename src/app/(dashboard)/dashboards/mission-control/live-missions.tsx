'use client'

import { useMemo, useState } from 'react'

import {
  AlertTriangle,
  Check,
  Clock,
  Compass,
  Cpu,
  GitBranch,
  History,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  UserCheck
} from 'lucide-react'

import {
  formatErrorCode,
  getLatestBlockReason,
  missionAssignees,
  type Mission,
  type MissionAssignment
} from '@/lib/mission-control/missions'

import type { Consult } from '@/lib/mission-control/consults'
import type { Memory } from '@/lib/mission-control/memories'
import { formatStamp } from '@/lib/mission-control/time'

import { ProposedMemories } from './components/agent-memory'
import { ConsultThread } from './components/consult-thread'
import { MissionGoalRunCard } from './components/mission-goal-run-card'
import { MissionTraceWaterfall } from './components/mission-trace-waterfall'
import { SaveToLibraryButton } from './components/save-to-library'
import { useConsults } from './components/use-consults'
import { useMemories } from './components/use-memories'
import { useMissionControl } from './mission-control-context'
import { MissionApprovals } from './mission-approvals'
import { PlanReview } from './plan-review'
import './agentos-uistacks.css'

type ArtifactKind = 'note' | 'document' | 'record' | 'link'
type StatusFilter = 'all' | 'needs_review' | 'blocked' | 'in_progress' | 'completed'

const display = (value: string) => value.replaceAll('_', ' ')
const formatDate = (value: string | null) => (value ? formatStamp(value) : 'Not set')

const AGENCY_TEMPLATES = new Set([
  'outbound_prospecting',
  'pre_call_brief',
  'post_call_proposal',
  'support_triage',
  'content_campaign',
  'ops_audit'
])

const statusFilters: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'needs_review', label: 'Needs Review' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' }
]

function resolveAssignmentRefs(ids: string[], assignments: MissionAssignment[]): string {
  if (!ids.length) return 'None'

  return ids
    .map(id => {
      const target = assignments.find(a => a.id === id)

      return target ? `${target.title} (${target.department})` : id
    })
    .join(', ')
}

function formatTokens(usage?: Record<string, number> | null): string | null {
  if (!usage) return null

  const total =
    usage.total_tokens ??
    ((usage.input_tokens ?? 0) + (usage.output_tokens ?? 0) || undefined)

  if (typeof total !== 'number' || total <= 0) return null

  return `${total.toLocaleString()} tok`
}

function formatCost(usage?: Record<string, number> | null): string | null {
  if (!usage || typeof usage.cost_usd !== 'number') return null

  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 4
  }).format(usage.cost_usd)
}

function dispatchOpenCreateMission() {
  window.dispatchEvent(new Event('mc-open-create-mission'))
}

function AssignmentRow({
  assignment,
  mission,
  highlighted,
  consults,
  onConsultChanged,
  memories,
  onMemoryChanged
}: {
  assignment: MissionAssignment
  mission: Mission
  highlighted: boolean
  consults: Consult[]
  onConsultChanged: () => void
  memories: Memory[]
  onMemoryChanged: () => void
}) {
  const { busy, pendingCommand, submitMissionCommand, findLatestAttempt } = useMissionControl()

  const pending = (action: string) =>
    pendingCommand?.action === action && pendingCommand.assignmentId === assignment.id

  const [note, setNote] = useState('')
  const [kind, setKind] = useState<ArtifactKind>('note')
  const [reference, setReference] = useState('')
  const [reassignTo, setReassignTo] = useState('')
  const [showReassign, setShowReassign] = useState(false)

  const attempt = findLatestAttempt(assignment.id)
  const errorLabel = formatErrorCode(attempt?.errorCode)
  const blockReason = assignment.status === 'blocked' ? getLatestBlockReason(mission, assignment.id) : null
  const tokenBadge = formatTokens(attempt?.usage as Record<string, number> | null | undefined)
  const costBadge = formatCost(attempt?.usage as Record<string, number> | null | undefined)
  const dependsOnText = resolveAssignmentRefs(assignment.dependsOn, mission.assignments)

  const isPlanStep =
    mission.template === 'custom_mission' && (assignment.key === 'route_plan' || assignment.key === 'replan')

  const canReplan =
    mission.template === 'custom_mission' &&
    assignment.status === 'blocked' &&
    /^planned_\d+$/.test(assignment.key) &&
    !mission.assignments.some(a => a.key === 'replan')

  const handoffToText = resolveAssignmentRefs(assignment.handoffTo, mission.assignments)

  const canReassign =
    mission.lifecycle === 'active' &&
    assignment.executionMode !== 'external_receipt' &&
    ['waiting', 'ready', 'returned', 'blocked'].includes(assignment.status)

  const needsInlineNote =
    assignment.status === 'in_progress' ||
    assignment.status === 'submitted' ||
    canReassign

  return (
    <article
      id={`assignment-${assignment.id}`}
      className='mc-live-assignment'
      data-status={assignment.status}
      data-highlighted={highlighted ? 'true' : undefined}
    >
      <div className='mc-assignment-header'>
        <div>
          <div className='mc-assignment-title-row'>
            <strong>{assignment.title}</strong>
            <span className='mc-pill' data-status={assignment.status}>
              {display(assignment.status)}
            </span>
            {assignment.executionMode !== 'worker' && (
              <span className='mc-pill mc-pill-subtle'>{display(assignment.executionMode)}</span>
            )}
            {errorLabel && (
              <span className='mc-pill mc-pill-error' title={`Error code: ${attempt?.errorCode}`}>
                <AlertTriangle size={12} aria-hidden='true' /> {errorLabel}
              </span>
            )}
          </div>
          <p className='mc-assignment-meta'>
            {[
              assignment.department,
              assignment.assignee ? null : 'Unassigned',
              assignment.dueAt ? `due ${formatDate(assignment.dueAt)}` : null
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {canReassign && (
          <button
            type='button'
            className='mc-btn-ghost'
            onClick={() => setShowReassign(v => !v)}
            aria-expanded={showReassign}
          >
            <UserCheck size={14} aria-hidden='true' /> Reassign
          </button>
        )}
      </div>

      <p className='mc-assignment-instructions'>{assignment.instructions}</p>

      <ConsultThread assignmentId={assignment.id} consults={consults} onChanged={onConsultChanged} />
      <ProposedMemories assignmentId={assignment.id} memories={memories} onChanged={onMemoryChanged} />

      {(assignment.dependsOn.length > 0 || assignment.handoffTo.length > 0) && (
        <div className='mc-assignment-links'>
          {assignment.dependsOn.length > 0 && (
            <span>
              <b>After:</b> {dependsOnText}
            </span>
          )}
          {assignment.handoffTo.length > 0 && (
            <span>
              <b>Then:</b> {handoffToText}
            </span>
          )}
        </div>
      )}

      {assignment.artifact && (
        <div className='mc-artifact-card'>
          <div className='mc-artifact-card-head'>
            <span className='mc-pill'>{assignment.artifact.kind}</span>
            {attempt?.modelServed && (
              <span className='mc-telemetry-badge'>
                <Cpu size={12} aria-hidden='true' /> {attempt.modelServed}
              </span>
            )}
            {tokenBadge && <span className='mc-telemetry-badge'>{tokenBadge}</span>}
            {costBadge && <span className='mc-telemetry-badge'>{costBadge}</span>}
          </div>
          <p className='mc-artifact-summary'>{assignment.artifact.summary}</p>
          {assignment.artifact.reference && (
            <p className='mc-artifact-ref'>
              <b>Reference:</b> <code>{assignment.artifact.reference}</code>
            </p>
          )}
          {['submitted', 'accepted'].includes(assignment.status) && (
            <SaveToLibraryButton mission={mission} assignment={assignment} />
          )}
        </div>
      )}

      {!assignment.artifact && (attempt?.modelServed || tokenBadge || costBadge) && (
        <div className='mc-artifact-card-head'>
          {attempt?.modelServed && (
            <span className='mc-telemetry-badge'>
              <Cpu size={12} aria-hidden='true' /> {attempt.modelServed}
            </span>
          )}
          {tokenBadge && <span className='mc-telemetry-badge'>{tokenBadge}</span>}
          {costBadge && <span className='mc-telemetry-badge'>{costBadge}</span>}
        </div>
      )}

      {assignment.executionMode === 'external_receipt' && (
        <p className='mc-note'>
          Execution: {display(assignment.executionMode)}. Evidence is recorded by the connected process.
        </p>
      )}

      {assignment.status === 'blocked' && (
        <div className='mc-block-banner' role='status'>
          <AlertTriangle size={15} aria-hidden='true' />
          <div>
            <strong>Blocked:</strong> {blockReason || 'No reason recorded'}
          </div>
        </div>
      )}

      {showReassign && canReassign && (
        <div className='mc-assignment-inline-box'>
          <div className='mc-live-form'>
            <label>
              Reassign to
              <select value={reassignTo} onChange={e => setReassignTo(e.target.value)}>
                <option value=''>Select profile</option>
                {missionAssignees.map(profile => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}, {profile.department}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Reason (required)
              <input
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder='Why are you reassigning?'
                maxLength={3000}
              />
            </label>
            <button
              type='button'
              className='mc-btn-secondary'
              disabled={busy || !reassignTo || !note.trim() || reassignTo === assignment.assignee}
              onClick={async () => {
                const res = await submitMissionCommand({
                  action: 'reassign',
                  missionId: mission.id,
                  assignmentId: assignment.id,
                  expectedVersion: assignment.version,
                  assignee: reassignTo,
                  note: note.trim()
                })

                if (res.ok) {
                  setNote('')
                  setReassignTo('')
                  setShowReassign(false)
                }
              }}
            >
              Confirm reassign
            </button>
          </div>
        </div>
      )}

      {assignment.status === 'in_progress' && assignment.executionMode !== 'external_receipt' && (
        <div className='mc-assignment-inline-box'>
          <div className='mc-live-form'>
            <label className='mc-form-span-full'>
              Handoff summary / block reason
              <textarea
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder='Enter summary to submit, or reason to mark blocked…'
                rows={2}
                maxLength={3000}
              />
            </label>
            <label>
              Evidence type
              <select value={kind} onChange={e => setKind(e.target.value as ArtifactKind)}>
                <option value='note'>Note</option>
                <option value='document'>Document</option>
                <option value='record'>Record</option>
                <option value='link'>Link</option>
              </select>
            </label>
            <label>
              Evidence reference
              <input
                value={reference}
                onChange={e => setReference(e.target.value)}
                placeholder='URL, doc ID, or record ref'
                maxLength={500}
              />
            </label>
          </div>
        </div>
      )}

      {assignment.status === 'submitted' && assignment.executionMode !== 'external_receipt' && (
        <div className='mc-assignment-inline-box'>
          <label className='mc-inline-note-label'>
            Review note (optional for accept, required for return)
            <input
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder='Feedback or return reason…'
              maxLength={3000}
            />
          </label>
        </div>
      )}

      {needsInlineNote && assignment.status !== 'in_progress' && assignment.status !== 'submitted' && !showReassign && null}

      <div className='mc-live-actions'>
        {canReplan && (
          <button
            type='button'
            className='mc-btn-secondary'
            disabled={busy}
            title='Miku may revise the steps that have not started. One replan per mission.'
            onClick={() =>
              void submitMissionCommand({
                action: 'replan',
                missionId: mission.id,
                assignmentId: assignment.id,
                expectedVersion: assignment.version
              })
            }
          >
            <Compass size={14} aria-hidden='true' /> Ask Miku to replan
          </button>
        )}

        {assignment.status === 'blocked' && assignment.executionMode === 'worker' && (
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
                  : 'Retried with agent from Missions.'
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

        {assignment.executionMode !== 'external_receipt' &&
          ['ready', 'returned', 'blocked'].includes(assignment.status) && (
            <button
              type='button'
              className='mc-btn-secondary'
              disabled={busy}
              onClick={() =>
                void submitMissionCommand({
                  action: 'start',
                  missionId: mission.id,
                  assignmentId: assignment.id,
                  expectedVersion: assignment.version
                })
              }
            >
              Start
            </button>
          )}

        {assignment.status === 'in_progress' && assignment.executionMode !== 'external_receipt' && (
          <>
            <button
              type='button'
              className='mc-btn-primary'
              disabled={busy || !note.trim() || !reference.trim()}
              onClick={async () => {
                const res = await submitMissionCommand({
                  action: 'submit',
                  missionId: mission.id,
                  assignmentId: assignment.id,
                  expectedVersion: assignment.version,
                  artifact: { kind, reference: reference.trim(), summary: note.trim() }
                })

                if (res.ok) {
                  setNote('')
                  setReference('')
                }
              }}
            >
              Submit handoff
            </button>
            <button
              type='button'
              className='mc-btn-secondary'
              disabled={busy || !note.trim()}
              onClick={async () => {
                const res = await submitMissionCommand({
                  action: 'block',
                  missionId: mission.id,
                  assignmentId: assignment.id,
                  expectedVersion: assignment.version,
                  note: note.trim()
                })

                if (res.ok) setNote('')
              }}
            >
              Mark blocked
            </button>
          </>
        )}

        {assignment.status === 'submitted' && (
          <>
            {isPlanStep ? (
              <PlanReview
                summary={assignment.artifact?.summary || ''}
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
                onReturn={async returnNote =>
                  (
                    await submitMissionCommand({
                      action: 'return',
                      missionId: mission.id,
                      assignmentId: assignment.id,
                      expectedVersion: assignment.version,
                      note: returnNote
                    })
                  ).ok
                }
              />
            ) : (
              <button
                type='button'
                className='mc-btn-primary'
                disabled={busy}
                onClick={async () => {
                  const res = await submitMissionCommand({
                    action: 'accept',
                    missionId: mission.id,
                    assignmentId: assignment.id,
                    expectedVersion: assignment.version,
                    ...(note.trim() ? { note: note.trim() } : {})
                  })

                  if (res.ok) setNote('')
                }}
              >
                {pending('accept') ? (
                  <Loader2 size={14} className='mc-spin' aria-hidden='true' />
                ) : (
                  <Check size={14} aria-hidden='true' />
                )}{' '}
                {pending('accept') ? 'Accepting…' : 'Accept'}
              </button>
            )}
            {assignment.executionMode !== 'external_receipt' && !isPlanStep && (
              <button
                type='button'
                className='mc-btn-secondary'
                disabled={busy || !note.trim()}
                onClick={async () => {
                  const res = await submitMissionCommand({
                    action: 'return',
                    missionId: mission.id,
                    assignmentId: assignment.id,
                    expectedVersion: assignment.version,
                    note: note.trim()
                  })

                  if (res.ok) setNote('')
                }}
              >
                {pending('return') ? 'Returning…' : 'Return'}
              </button>
            )}
          </>
        )}
      </div>
    </article>
  )
}

function MissionDetail({
  mission,
  onOpenWorkflow
}: {
  mission: Mission
  onOpenWorkflow?: (missionId: string) => void
}) {
  const { busy, submitMissionCommand, refreshAll, selectMission } = useMissionControl()
  const { consults, reload: reloadConsults } = useConsults(mission.id, `${mission.version}:${mission.updatedAt}`)
  const { memories, reload: reloadMemories } = useMemories(`${mission.version}:${mission.updatedAt}`)

  const [detailDue, setDetailDue] = useState('')
  const [detailPriority, setDetailPriority] = useState<string>(mission.priority)
  const [lifecycleNote, setLifecycleNote] = useState('')
  const [detailTab, setDetailTab] = useState<'steps' | 'timeline'>('steps')
  const [vizMode, setVizMode] = useState<'trace' | 'goal'>('goal')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  const events = mission.audit || []

  function openInWorkflows() {
    if (onOpenWorkflow) {
      onOpenWorkflow(mission.id)

      return
    }

    selectMission(mission.id)
    window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'workflows' }))
  }

  return (
    <section className='mc-panel mc-live-section mc-mission-detail'>
      <div className='mc-panel-heading'>
        <div>
          <h3>{mission.title}</h3>
        </div>
        <div className='mc-detail-badges'>
          {AGENCY_TEMPLATES.has(mission.template) && (
            <span className='mc-pill mc-pill-subtle'>{display(mission.template)}</span>
          )}
          <span className='mc-pill' data-status={mission.status}>
            {display(mission.status)}
          </span>
          {mission.priority !== 'normal' && <span className='mc-pill mc-pill-subtle'>{mission.priority} priority</span>}
          {mission.lifecycle === 'paused' && <span className='mc-pill mc-pill-subtle'>Paused</span>}
          <button type='button' className='mc-btn-ghost' onClick={openInWorkflows}>
            <GitBranch size={14} aria-hidden='true' /> Open in Workflows
          </button>
        </div>
      </div>

      <p className='mc-detail-objective'>{mission.objective}</p>
      <div className='mc-detail-meta-grid'>
        <div>
          <b>Definition of done</b>
          <p>{mission.definitionOfDone}</p>
        </div>
        {mission.sourceContext && (
          <div>
            <b>Source context</b>
            <p>{mission.sourceContext}</p>
          </div>
        )}
        {mission.dueAt && (
          <div>
            <b>Due</b>
            <p>{formatDate(mission.dueAt)}</p>
          </div>
        )}
      </div>

      <div className='mc-detail-tabs' role='tablist' aria-label='Mission detail sections'>
        <button
          type='button'
          role='tab'
          aria-selected={detailTab === 'steps'}
          className='mc-tab-btn'
          onClick={() => setDetailTab('steps')}
        >
          <Layers size={15} aria-hidden='true' /> Steps ({mission.assignments.length})
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={detailTab === 'timeline'}
          className='mc-tab-btn'
          onClick={() => setDetailTab('timeline')}
        >
          <History size={15} aria-hidden='true' /> Timeline ({events.length})
        </button>
      </div>

      {detailTab === 'steps' ? (
        <div className='mc-assignments-list'>
          {mission.assignments.map(a => (
            <AssignmentRow
              key={a.id}
              assignment={a}
              mission={mission}
              highlighted={highlightedId === a.id}
              consults={consults}
              onConsultChanged={() => {
                reloadConsults()
                void refreshAll()
              }}
              memories={memories}
              onMemoryChanged={reloadMemories}
            />
          ))}
          <MissionApprovals missionId={mission.id} mission={mission} />
        </div>
      ) : (
        <div className='mc-timeline-panel'>
          {events.length ? (
            events.map(e => {
              const targetAssignment = e.assignmentId
                ? mission.assignments.find(a => a.id === e.assignmentId)
                : undefined

              return (
                <div className='mc-timeline-row' key={e.id}>
                  <span className='mc-timeline-dot' aria-hidden='true'>
                    <Clock size={13} />
                  </span>
                  <div>
                    <div className='mc-timeline-head'>
                      <b>{display(e.action)}</b>
                      <span>
                        {e.actor} · {formatDate(e.createdAt)}
                        {targetAssignment ? ` · ${targetAssignment.title}` : ''}
                      </span>
                    </div>
                    {e.note && <p>{e.note}</p>}
                    {e.artifact && (
                      <p className='mc-note'>
                        {e.artifact.summary} · <code>{e.artifact.reference}</code>
                      </p>
                    )}
                  </div>
                </div>
              )
            })
          ) : (
            <p className='mc-note'>No events recorded for this mission.</p>
          )}
        </div>
      )}
      <details className='mc-fold'>
        <summary>Progress, time and cost</summary>
        <div className='mc-viz-switcher' role='tablist' aria-label='Mission execution visualizers'>
          <button type='button' role='tab' aria-selected={vizMode === 'goal'} onClick={() => setVizMode('goal')}>
            Progress
          </button>
          <button type='button' role='tab' aria-selected={vizMode === 'trace'} onClick={() => setVizMode('trace')}>
            Time and cost
          </button>
          <button type='button' className='mc-btn-ghost' onClick={openInWorkflows}>
            <GitBranch size={13} aria-hidden='true' /> Open workflow canvas
          </button>
        </div>

        <div className='mc-viz-stack'>
          {vizMode === 'goal' && (
            <MissionGoalRunCard
              mission={mission}
              onSelectAssignment={id => {
                setDetailTab('steps')
                setHighlightedId(id)
                document.getElementById(`assignment-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
            />
          )}
          {vizMode === 'trace' && <MissionTraceWaterfall mission={mission} />}
        </div>
      </details>

      {/* Finished work has nothing left to schedule, pause or cancel. */}
      {mission.status !== 'completed' && (
        <details className='mc-fold'>
          <summary>Due date, priority, pause or cancel</summary>
          <div className='mc-mission-controls-body'>
            <div className='mc-live-form'>
              <label>
                Update due date
                <input type='datetime-local' value={detailDue} onChange={e => setDetailDue(e.target.value)} />
              </label>
              <button
                type='button'
                className='mc-btn-secondary'
                disabled={busy}
                onClick={() =>
                  void submitMissionCommand({
                    action: 'set_mission_due',
                    missionId: mission.id,
                    expectedVersion: mission.version,
                    dueAt: detailDue ? new Date(detailDue).toISOString() : null
                  })
                }
              >
                Save due date
              </button>
              <label>
                Update priority
                <select value={detailPriority} onChange={e => setDetailPriority(e.target.value)}>
                  {['low', 'normal', 'high', 'urgent'].map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type='button'
                className='mc-btn-secondary'
                disabled={busy}
                onClick={() =>
                  void submitMissionCommand({
                    action: 'set_priority',
                    missionId: mission.id,
                    expectedVersion: mission.version,
                    priority: detailPriority
                  })
                }
              >
                Save priority
              </button>
            </div>

            <div className='mc-live-form mc-lifecycle-row'>
              <label>
                Reason (required to cancel or reopen)
                <input
                  value={lifecycleNote}
                  onChange={e => setLifecycleNote(e.target.value)}
                  placeholder='Enter reason…'
                  maxLength={3000}
                />
              </label>
              <div className='mc-live-actions'>
                {mission.lifecycle === 'active' && (
                  <button
                    type='button'
                    className='mc-btn-secondary'
                    disabled={busy}
                    onClick={() =>
                      void submitMissionCommand({
                        action: 'pause',
                        missionId: mission.id,
                        expectedVersion: mission.version
                      })
                    }
                  >
                    Pause mission
                  </button>
                )}
                {mission.lifecycle === 'paused' && (
                  <button
                    type='button'
                    className='mc-btn-secondary'
                    disabled={busy}
                    onClick={() =>
                      void submitMissionCommand({
                        action: 'resume',
                        missionId: mission.id,
                        expectedVersion: mission.version
                      })
                    }
                  >
                    Resume mission
                  </button>
                )}
                {mission.lifecycle !== 'canceled' && (
                  <button
                    type='button'
                    className='mc-btn-secondary'
                    disabled={busy || !lifecycleNote.trim()}
                    onClick={async () => {
                      const res = await submitMissionCommand({
                        action: 'cancel',
                        missionId: mission.id,
                        expectedVersion: mission.version,
                        note: lifecycleNote.trim()
                      })

                      if (res.ok) setLifecycleNote('')
                    }}
                  >
                    Cancel mission
                  </button>
                )}
                {mission.lifecycle === 'canceled' && (
                  <button
                    type='button'
                    className='mc-btn-secondary'
                    disabled={busy || !lifecycleNote.trim()}
                    onClick={async () => {
                      const res = await submitMissionCommand({
                        action: 'reopen',
                        missionId: mission.id,
                        expectedVersion: mission.version,
                        note: lifecycleNote.trim()
                      })

                      if (res.ok) setLifecycleNote('')
                    }}
                  >
                    Reopen mission
                  </button>
                )}
              </div>
            </div>
          </div>
        </details>
      )}
    </section>
  )
}

export function LiveMissions({
  view = 'missions',
  onOpenWorkflow
}: {
  view?: 'missions'
  onOpenWorkflow?: (missionId: string) => void
}) {
  void view

  const {
    missionsData: data,
    missionsError: error,
    selectedMissionId: selected,
    selectMission,
    refreshAll
  } = useMissionControl()

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [engagementFilter, setEngagementFilter] = useState('')

  const mission = data?.missions.find(item => item.id === selected)

  const filteredMissions = useMemo(() => {
    if (!data) return []
    const q = searchQuery.trim().toLowerCase()

    return data.missions.filter(m => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false
      if (engagementFilter && m.engagementId !== engagementFilter) return false

      if (q) {
        const eng = data.engagements.find(e => e.id === m.engagementId)
        const haystack = `${m.title} ${m.objective} ${eng?.client ?? ''} ${eng?.project ?? ''}`.toLowerCase()

        if (!haystack.includes(q)) return false
      }

      return true
    })
  }, [data, engagementFilter, searchQuery, statusFilter])

  return (
    <div className='mc-live'>
      {error && (
        <p className='mc-live-alert' role='alert'>
          {error}{' '}
          <button type='button' onClick={() => void refreshAll()}>
            Retry
          </button>
        </p>
      )}
      {!data && !error && <p className='mc-note'>Loading live missions…</p>}
      {data && (
        <>
          <div className='mc-missions-split'>
            <section className='mc-panel mc-live-section mc-missions-list-panel'>
              <div className='mc-panel-heading'>
                <div>
                  <span>LIVE WORK</span>
                  <h3>Missions</h3>
                </div>
                <button
                  type='button'
                  className='mc-btn-primary'
                  onClick={dispatchOpenCreateMission}
                >
                  <Plus size={15} aria-hidden='true' /> New mission
                </button>
              </div>

              <div className='mc-filter-pills' role='group' aria-label='Filter missions by status'>
                {statusFilters.map(f => (
                  <button
                    key={f.id}
                    type='button'
                    className='mc-filter-pill'
                    aria-pressed={statusFilter === f.id}
                    onClick={() => setStatusFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className='mc-missions-search-bar'>
                <label className='mc-search-field'>
                  <Search size={14} aria-hidden='true' />
                  <input
                    type='search'
                    placeholder='Search missions…'
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                  />
                </label>
                <select
                  aria-label='Filter by engagement'
                  value={engagementFilter}
                  onChange={e => setEngagementFilter(e.target.value)}
                >
                  <option value=''>All engagements</option>
                  {data.engagements.map(e => (
                    <option key={e.id} value={e.id}>
                      {e.client} · {e.project}
                    </option>
                  ))}
                </select>
              </div>

              <div className='mc-missions-list'>
                {filteredMissions.length ? (
                  filteredMissions.map(m => {
                    const total = m.assignments.length
                    const done = m.assignments.filter(a => a.status === 'accepted').length
                    const pct = total ? Math.round((done / total) * 100) : 0

                    return (
                      <button
                        type='button'
                        className='mc-live-choice mc-mission-list-item'
                        key={m.id}
                        onClick={() => selectMission(m.id)}
                        aria-pressed={selected === m.id}
                      >
                        <div className='mc-mission-list-top'>
                          <strong>{m.title}</strong>
                          <span className='mc-pill' data-status={m.status}>
                            {display(m.status)}
                          </span>
                        </div>
                        <span className='mc-mission-list-meta'>
                          {[
                            total > 1 ? `${done} of ${total} steps` : null,
                            m.priority === 'normal' ? null : `${m.priority} priority`,
                            m.dueAt ? `due ${formatDate(m.dueAt)}` : null
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        {total > 1 && (
                          <span className='mc-progress' aria-hidden='true'>
                            <i style={{ width: `${pct}%` }} />
                          </span>
                        )}
                      </button>
                    )
                  })
                ) : (
                  <p className='mc-note'>
                    {data.missions.length
                      ? 'No missions match these filters.'
                      : 'No live missions yet. Click "+ New mission" to start one.'}
                  </p>
                )}
              </div>
            </section>

            {mission ? (
              <MissionDetail key={mission.id} mission={mission} onOpenWorkflow={onOpenWorkflow} />
            ) : (
              <section className='mc-panel mc-live-section mc-mission-empty'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>MISSION DETAIL</span>
                    <h3>Select a mission</h3>
                  </div>
                </div>
                <p className='mc-note'>
                  Choose a mission from the list to inspect its step pipeline, agent outputs, and timeline, or click
                  &ldquo;+ New mission&rdquo; to launch a new one.
                </p>
              </section>
            )}
          </div>
        </>
      )}
    </div>
  )
}
