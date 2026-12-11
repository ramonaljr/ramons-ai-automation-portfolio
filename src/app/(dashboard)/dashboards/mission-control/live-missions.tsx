'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Compass,
  Cpu,
  History,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  UserCheck,
  X
} from 'lucide-react'

import { AlertBanner } from '@/components/ui/alert-banner'
import { Progress } from '@/components/ui/progress'
import {
  missionAssignees,
  missionTemplates,
  type AssignmentStatus,
  type Mission,
  type MissionAssignment,
  type MissionEngagement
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
import { TodayTriageCard, formatErrorCode, getLatestBlockReason } from './today-triage-card'
import './agentos-uistacks.css'

type ArtifactKind = 'note' | 'document' | 'record' | 'link'
type LiveView = 'today' | 'missions' | 'agents'
type StatusFilter = 'all' | 'needs_review' | 'blocked' | 'in_progress' | 'completed'

const display = (value: string) => value.replaceAll('_', ' ')
const formatDate = (value: string | null) => (value ? formatStamp(value) : 'Not set')

const allTemplates = Array.from(
  new Set([
    ...missionTemplates,
    'outbound_prospecting',
    'pre_call_brief',
    'post_call_proposal',
    'support_triage',
    'content_campaign',
    'ops_audit'
  ])
)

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

function CreateMissionModal({
  open,
  engagements,
  onClose
}: {
  open: boolean
  engagements: MissionEngagement[]
  onClose: () => void
}) {
  const { busy, submitMissionCommand, selectMission } = useMissionControl()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const requestIdRef = useRef<string | null>(null)

  const [template, setTemplate] = useState('client_kickoff')
  const [engagementId, setEngagementId] = useState('')
  const [title, setTitle] = useState('')
  const [objective, setObjective] = useState('')
  const [definitionOfDone, setDefinitionOfDone] = useState('')
  const [sourceContext, setSourceContext] = useState('')
  const [due, setDue] = useState('')
  const [priority, setPriority] = useState('normal')
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current

    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  if (!open) return null

  return (
    <dialog
      ref={dialogRef}
      className='mc-modal mc-create-modal'
      aria-labelledby='mc-create-mission-title'
      onClose={onClose}
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className='mc-modal-body'>
        <button type='button' className='mc-modal-close' aria-label='Close create mission dialog' onClick={onClose}>
          <X size={19} />
        </button>
        <span className='mc-eyebrow'>NEW MISSION</span>
        <h2 id='mc-create-mission-title'>Start a mission</h2>
        {localError && (
          <p className='mc-live-alert' role='alert'>
            {localError}
          </p>
        )}
        <form
          className='mc-live-form mc-create-form'
          onSubmit={async e => {
            e.preventDefault()
            setLocalError('')

            const res = await submitMissionCommand({
              action: 'create',
              requestId: requestIdRef.current || (requestIdRef.current = crypto.randomUUID()),
              template,
              ...(engagementId ? { engagementId } : {}),
              ...(title.trim() ? { title: title.trim() } : {}),
              ...(objective.trim() ? { objective: objective.trim() } : {}),
              ...(definitionOfDone.trim() ? { definitionOfDone: definitionOfDone.trim() } : {}),
              ...(sourceContext.trim() ? { sourceContext: sourceContext.trim() } : {}),
              ...(due ? { dueAt: new Date(due).toISOString() } : {}),
              priority
            })

            if (res.ok) {
              requestIdRef.current = null
              setTitle('')
              setObjective('')
              setDefinitionOfDone('')
              setSourceContext('')
              setDue('')
              setPriority('normal')

              if (res.data?.missions[0]?.id) {
                selectMission(res.data.missions[0].id)
              }

              onClose()
            } else if (res.error) {
              setLocalError(res.error)
            }
          }}
        >
          <label>
            Template
            <select value={template} onChange={e => setTemplate(e.target.value)}>
              {allTemplates.map(item => (
                <option key={item} value={item}>
                  {display(item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Client / project
            <select value={engagementId} onChange={e => setEngagementId(e.target.value)}>
              <option value=''>None selected</option>
              {engagements.map(eng => (
                <option key={eng.id} value={eng.id}>
                  {eng.client} · {eng.project}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title (optional)
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} />
          </label>
          <label>
            Priority
            <select value={priority} onChange={e => setPriority(e.target.value)}>
              {['low', 'normal', 'high', 'urgent'].map(p => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className='mc-form-span-full'>
            Objective {template === 'custom_mission' ? '(required)' : '(optional)'}
            <textarea
              required={template === 'custom_mission'}
              value={objective}
              onChange={e => setObjective(e.target.value)}
              maxLength={3000}
              rows={3}
            />
          </label>
          <label className='mc-form-span-full'>
            Definition of done (optional)
            <textarea
              value={definitionOfDone}
              onChange={e => setDefinitionOfDone(e.target.value)}
              maxLength={3000}
              rows={2}
            />
          </label>
          <label className='mc-form-span-full'>
            Source context (optional)
            <textarea
              value={sourceContext}
              onChange={e => setSourceContext(e.target.value)}
              maxLength={3000}
              rows={2}
            />
          </label>
          <label>
            Due (optional)
            <input type='datetime-local' value={due} onChange={e => setDue(e.target.value)} />
          </label>
          <div className='mc-live-actions mc-form-span-full'>
            <button disabled={busy} type='submit' className='mc-btn-primary'>
              Create mission
            </button>
            <button type='button' className='mc-btn-ghost' onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </dialog>
  )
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
            <span className='mc-pill mc-pill-subtle'>{display(assignment.executionMode)}</span>
            {errorLabel && (
              <span className='mc-pill mc-pill-error' title={`Error code: ${attempt?.errorCode}`}>
                <AlertTriangle size={12} aria-hidden='true' /> {errorLabel}
              </span>
            )}
          </div>
          <p className='mc-assignment-meta'>
            {assignment.department} · {assignment.assignee || 'Unassigned'} · Due {formatDate(assignment.dueAt)}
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

      <div className='mc-assignment-links'>
        <span>
          <b>Depends on:</b> {dependsOnText}
        </span>
        <span>
          <b>Handoff to:</b> {handoffToText}
        </span>
      </div>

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

function WorkflowStatusIcon({ status }: { status: AssignmentStatus }) {
  switch (status) {
    case 'accepted':
      return <CheckCircle2 size={14} aria-hidden='true' />
    case 'in_progress':
      return <Loader2 size={14} className='mc-spin' aria-hidden='true' />
    case 'blocked':
      return <AlertTriangle size={14} aria-hidden='true' />
    case 'submitted':
      return <CircleDot size={14} aria-hidden='true' />
    case 'returned':
      return <RotateCcw size={14} aria-hidden='true' />
    case 'ready':
    case 'waiting':
    default:
      return <Clock size={14} aria-hidden='true' />
  }
}

const WF_NODE_W = 216
const WF_NODE_H = 96
const WF_COL_GAP = 56
const WF_ROW_GAP = 16
const WF_PAD_X = 16
const WF_PAD_Y = 14

function MissionWorkflowCanvas({
  mission,
  consults,
  activeAssignmentId,
  onSelectAssignment
}: {
  mission: Mission
  consults: Consult[]
  activeAssignmentId: string | null
  onSelectAssignment: (assignmentId: string) => void
}) {
  const assignments = mission.assignments

  const layout = useMemo(() => {
    const byId = new Map(assignments.map(a => [a.id, a]))
    const byKey = new Map(assignments.map(a => [a.key, a]))
    const resolveDep = (ref: string) => byId.get(ref) ?? byKey.get(ref)
    const memo = new Map<string, number>()

    // A consult step sits one stage after the step that asked, joined by a consult edge.
    const consultParent = new Map(consults.map(c => [c.childAssignmentId, c]))

    function getLayer(id: string, visiting = new Set<string>()): number {
      if (memo.has(id)) return memo.get(id)!
      if (visiting.has(id)) return 0

      visiting.add(id)
      const node = byId.get(id)

      const asked = node ? consultParent.get(node.id) : undefined

      if (!node || (!node.dependsOn.length && !asked)) {
        memo.set(id, 0)

        return 0
      }

      let maxParent = -1

      for (const depRef of node.dependsOn) {
        const parent = resolveDep(depRef)

        if (parent && parent.id !== id) {
          maxParent = Math.max(maxParent, getLayer(parent.id, visiting))
        }
      }

      if (asked && byId.has(asked.parentAssignmentId)) {
        maxParent = Math.max(maxParent, getLayer(asked.parentAssignmentId, visiting))
      }

      const layer = maxParent + 1

      memo.set(id, layer)

      return layer
    }

    const grouped = new Map<number, MissionAssignment[]>()

    for (const a of assignments) {
      const layer = getLayer(a.id)
      const list = grouped.get(layer) ?? []

      list.push(a)
      grouped.set(layer, list)
    }

    const layers = Array.from(grouped.entries())
      .sort(([a], [b]) => a - b)
      .map(([, items]) => items)

    const maxRows = Math.max(1, ...layers.map(col => col.length))
    const stageW = WF_PAD_X * 2 + layers.length * WF_NODE_W + Math.max(0, layers.length - 1) * WF_COL_GAP
    const stageH = WF_PAD_Y * 2 + maxRows * WF_NODE_H + Math.max(0, maxRows - 1) * WF_ROW_GAP

    const positions = new Map<string, { x: number; y: number }>()
    const hasOutgoing = new Set<string>()
    const hasIncoming = new Set<string>()

    layers.forEach((col, colIdx) => {
      const colH = col.length * WF_NODE_H + Math.max(0, col.length - 1) * WF_ROW_GAP
      const startY = (stageH - colH) / 2
      const x = WF_PAD_X + colIdx * (WF_NODE_W + WF_COL_GAP)

      col.forEach((item, rowIdx) => {
        positions.set(item.id, { x, y: startY + rowIdx * (WF_NODE_H + WF_ROW_GAP) })
      })
    })

    const edges: { id: string; d: string; state: 'accepted' | 'in_progress' | 'blocked' | 'idle' | 'consult' }[] = []

    for (const child of assignments) {
      const cPos = positions.get(child.id)

      if (!cPos) continue

      for (const depRef of child.dependsOn) {
        const parent = resolveDep(depRef)

        if (!parent || parent.id === child.id) continue
        const pPos = positions.get(parent.id)

        if (!pPos) continue

        hasOutgoing.add(parent.id)
        hasIncoming.add(child.id)

        const x1 = pPos.x + WF_NODE_W
        const y1 = pPos.y + WF_NODE_H / 2
        const x2 = cPos.x
        const y2 = cPos.y + WF_NODE_H / 2
        const dx = Math.max(24, Math.abs(x2 - x1) * 0.55)
        const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`

        const state: 'accepted' | 'in_progress' | 'blocked' | 'idle' =
          child.status === 'blocked' || child.status === 'returned' || parent.status === 'blocked'
            ? 'blocked'
            : child.status === 'in_progress' || parent.status === 'in_progress'
              ? 'in_progress'
              : parent.status === 'accepted' && child.status === 'accepted'
                ? 'accepted'
                : 'idle'

        edges.push({ id: `${parent.id}->${child.id}`, d, state })
      }
    }

    for (const consult of consults) {
      const pPos = positions.get(consult.parentAssignmentId)
      const cPos = positions.get(consult.childAssignmentId)

      if (!pPos || !cPos) continue

      hasOutgoing.add(consult.parentAssignmentId)
      hasIncoming.add(consult.childAssignmentId)

      const x1 = pPos.x + WF_NODE_W
      const y1 = pPos.y + WF_NODE_H / 2
      const x2 = cPos.x
      const y2 = cPos.y + WF_NODE_H / 2
      const dx = Math.max(24, Math.abs(x2 - x1) * 0.55)

      edges.push({
        id: `consult:${consult.id}`,
        d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
        state: 'consult'
      })
    }

    return { layers, stageW, stageH, positions, edges, hasOutgoing, hasIncoming, consultParent }
  }, [assignments, consults])

  if (!assignments.length) return null

  const totalSteps = assignments.length
  const acceptedCount = assignments.filter(a => a.status === 'accepted').length
  const blockedAssignments = assignments.filter(a => a.status === 'blocked' || a.status === 'returned')
  const isCompleted = mission.status === 'completed' || (totalSteps > 0 && acceptedCount === totalSteps)
  const footerLabel = isCompleted ? 'Completed' : 'Running'

  const footerDotState = isCompleted
    ? 'completed'
    : blockedAssignments.length > 0
      ? 'blocked'
      : 'running'

  const progressTone = isCompleted ? 'success' : blockedAssignments.length > 0 ? 'danger' : 'accent'
  const firstBlocker = blockedAssignments[0]
  const firstBlockerReason = firstBlocker ? getLatestBlockReason(mission, firstBlocker.id) : null

  const focusNode = (id: string) => {
    onSelectAssignment(id)
    document.getElementById(`assignment-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className='mc-workflow-canvas' role='region' aria-label='Mission workflow canvas'>
      <div className='mc-wf-head'>
        <div className='mc-wf-head-title'>
          <span className='mc-wf-eyebrow'>WORKFLOW CANVAS</span>
          <strong>
            {layout.layers.length} stage{layout.layers.length === 1 ? '' : 's'} · {totalSteps} step
            {totalSteps === 1 ? '' : 's'}
          </strong>
        </div>
        <span className='mc-pill' data-status={isCompleted ? 'completed' : mission.status}>
          {footerLabel} · {acceptedCount} of {totalSteps} steps
        </span>
      </div>

      {firstBlocker && (
        <AlertBanner
          variant={firstBlocker.status === 'blocked' ? 'danger' : 'warning'}
          title={`${blockedAssignments.length} step${blockedAssignments.length === 1 ? '' : 's'} need attention: ${firstBlocker.title}`}
          action={{ label: 'Jump to step', onClick: () => focusNode(firstBlocker.id) }}
        >
          {firstBlockerReason || `${firstBlocker.department} assignment is ${display(firstBlocker.status)}.`}
        </AlertBanner>
      )}

      <div className='mc-wf-viewport'>
        <div className='mc-wf-stage' style={{ width: layout.stageW, height: layout.stageH }}>
          <svg
            className='mc-wf-svg'
            width={layout.stageW}
            height={layout.stageH}
            viewBox={`0 0 ${layout.stageW} ${layout.stageH}`}
            aria-hidden='true'
          >
            {layout.edges.map(edge => (
              <path key={edge.id} d={edge.d} className='mc-wf-edge' data-state={edge.state} />
            ))}
          </svg>

          {assignments.map(a => {
            const pos = layout.positions.get(a.id)

            if (!pos) return null

            return (
              <button
                key={a.id}
                type='button'
                className='mc-wf-node'
                data-status={a.status}
                data-active={activeAssignmentId === a.id ? 'true' : undefined}
                style={{ left: pos.x, top: pos.y, width: WF_NODE_W, height: WF_NODE_H }}
                onClick={() => focusNode(a.id)}
                title={`${a.title} (${a.department}) · ${display(a.status)}`}
              >
                {layout.hasIncoming.has(a.id) && <span className='mc-wf-port mc-wf-port-in' aria-hidden='true' />}
                {layout.hasOutgoing.has(a.id) && <span className='mc-wf-port mc-wf-port-out' aria-hidden='true' />}
                <div className='mc-wf-node-head'>
                  <span className='mc-wf-badge' data-status={a.status}>
                    <WorkflowStatusIcon status={a.status} />
                  </span>
                  <span className='mc-wf-dept'>{a.department}</span>
                </div>
                <strong className='mc-wf-title'>{a.title}</strong>
                <div className='mc-wf-meta'>
                  <span>{display(a.status)}</span>
                  <span>
                    {layout.consultParent.has(a.id)
                      ? `consult for ${layout.consultParent.get(a.id)?.askingProfile}`
                      : a.assignee || 'unassigned'}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <div className='mc-wf-footer'>
        <div className='mc-wf-footer-row'>
          <span className='mc-wf-footer-status'>
            <span className='mc-wf-footer-dot' data-state={footerDotState} aria-hidden='true' />
            <span>
              {footerLabel} · {acceptedCount} of {totalSteps} steps
            </span>
          </span>
          <span className='mc-pill mc-pill-subtle'>
            {blockedAssignments.length > 0
              ? `${blockedAssignments.length} blocker${blockedAssignments.length === 1 ? '' : 's'}`
              : mission.lifecycle}
          </span>
        </div>
        <Progress
          value={acceptedCount}
          max={Math.max(1, totalSteps)}
          tone={progressTone}
          size='sm'
          label='Mission step completion'
          valueText={`${acceptedCount} of ${totalSteps} steps`}
        />
      </div>
    </div>
  )
}

function MissionDetail({ mission }: { mission: Mission }) {
  const { busy, submitMissionCommand, refreshAll } = useMissionControl()
  const { consults, reload: reloadConsults } = useConsults(mission.id, `${mission.version}:${mission.updatedAt}`)
  const { memories, reload: reloadMemories } = useMemories(`${mission.version}:${mission.updatedAt}`)

  const [detailDue, setDetailDue] = useState('')
  const [detailPriority, setDetailPriority] = useState<string>(mission.priority)
  const [lifecycleNote, setLifecycleNote] = useState('')
  const [detailTab, setDetailTab] = useState<'steps' | 'timeline'>('steps')
  const [vizMode, setVizMode] = useState<'all' | 'canvas' | 'trace' | 'goal'>('all')
  const [highlightedId, setHighlightedId] = useState<string | null>(null)

  const events = mission.audit || []

  return (
    <section className='mc-panel mc-live-section mc-mission-detail'>
      <div className='mc-panel-heading'>
        <div>
          <span>MISSION DETAIL</span>
          <h3>{mission.title}</h3>
        </div>
        <div className='mc-detail-badges'>
          <span className='mc-pill' data-status={mission.status}>
            {display(mission.status)}
          </span>
          <span className='mc-pill mc-pill-subtle'>{mission.priority}</span>
          <span className='mc-pill mc-pill-subtle'>{mission.lifecycle}</span>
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
        <div>
          <b>Due</b>
          <p>{formatDate(mission.dueAt)}</p>
        </div>
      </div>

      <div className='mc-viz-switcher' role='tablist' aria-label='Mission execution visualizers'>
        <button type='button' role='tab' aria-selected={vizMode === 'all'} onClick={() => setVizMode('all')}>
          All
        </button>
        <button type='button' role='tab' aria-selected={vizMode === 'canvas'} onClick={() => setVizMode('canvas')}>
          Workflow Canvas
        </button>
        <button type='button' role='tab' aria-selected={vizMode === 'trace'} onClick={() => setVizMode('trace')}>
          Trace Waterfall
        </button>
        <button type='button' role='tab' aria-selected={vizMode === 'goal'} onClick={() => setVizMode('goal')}>
          Goal &amp; Run Card
        </button>
      </div>

      <div className='mc-viz-stack'>
        {(vizMode === 'all' || vizMode === 'canvas') && (
          <MissionWorkflowCanvas
            mission={mission}
            consults={consults}
            activeAssignmentId={highlightedId}
            onSelectAssignment={id => {
              setDetailTab('steps')
              setHighlightedId(id)
            }}
          />
        )}
        {(vizMode === 'all' || vizMode === 'goal') && (
          <MissionGoalRunCard
            mission={mission}
            onSelectAssignment={id => {
              setDetailTab('steps')
              setHighlightedId(id)
              document.getElementById(`assignment-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }}
          />
        )}
        {(vizMode === 'all' || vizMode === 'trace') && <MissionTraceWaterfall mission={mission} />}
      </div>

      <details className='mc-mission-controls-disclosure'>
        <summary>Mission schedule, priority &amp; lifecycle controls</summary>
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
    </section>
  )
}

export function LiveMissions({ view }: { view: LiveView }) {
  const {
    missionsData: data,
    missionsError: error,
    runtime,
    pendingActionsCount: pendingActions,
    selectedMissionId: selected,
    selectMission,
    refreshAll
  } = useMissionControl()

  const [createOpen, setCreateOpen] = useState(false)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [engagementFilter, setEngagementFilter] = useState('')
  const [showAllAttention, setShowAllAttention] = useState(false)

  useEffect(() => {
    const openCreate = () => setCreateOpen(true)

    window.addEventListener('mc-open-create-mission', openCreate)

    return () => window.removeEventListener('mc-open-create-mission', openCreate)
  }, [])

  const [boardMission, setBoardMission] = useState('')
  const [boardEngagement, setBoardEngagement] = useState('')
  const [boardDepartment, setBoardDepartment] = useState('')

  const mission = data?.missions.find(item => item.id === selected)

  const assignments = useMemo(
    () => data?.missions.flatMap(m => m.assignments.map(a => ({ ...a, mission: m }))) || [],
    [data]
  )

  const open = useMemo(
    () => data?.missions.filter(m => !['completed', 'canceled'].includes(m.status)) || [],
    [data]
  )

  const attention = useMemo(
    () =>
      assignments.filter(
        a => a.mission.lifecycle === 'active' && ['blocked', 'returned', 'submitted'].includes(a.status)
      ),
    [assignments]
  )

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

  const visibleAttention = showAllAttention ? attention : attention.slice(0, 6)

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
          {view === 'today' && (
            <>
              <section className='mc-panel mc-needs'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>TODAY</span>
                    <h3>Needs you</h3>
                  </div>
                  <b className='mc-count'>{attention.length + (pendingActions ?? 0)}</b>
                </div>
                {pendingActions ? (
                  <div className='mc-needs-row' data-status='decision'>
                    <span className='mc-dot' data-tone='accent' />
                    <div>
                      <strong>
                        {pendingActions} external decision{pendingActions === 1 ? '' : 's'} waiting
                      </strong>
                    </div>
                    <button
                      type='button'
                      className='mc-btn-primary'
                      onClick={() => {
                        window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                        window.location.hash = 'missions'
                      }}
                    >
                      Review
                    </button>
                  </div>
                ) : null}
                {visibleAttention.map(a => (
                  <TodayTriageCard
                    key={a.id}
                    assignment={a}
                    mission={a.mission}
                    onOpenMission={missionId => {
                      selectMission(missionId)
                      window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                    }}
                  />
                ))}
                {attention.length > 6 && (
                  <button
                    type='button'
                    className='mc-btn-ghost mc-show-more-btn'
                    onClick={() => setShowAllAttention(v => !v)}
                  >
                    {showAllAttention ? 'Show fewer' : `Show all (${attention.length})`}
                  </button>
                )}
                {!attention.length && !pendingActions && (
                  <p className='mc-note'>
                    <Sparkles size={14} aria-hidden='true' /> Nothing needs you right now.
                  </p>
                )}
              </section>

              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>TODAY</span>
                    <h3>Live missions</h3>
                  </div>
                </div>
                {open.length ? (
                  open.map(m => {
                    const total = m.assignments.length
                    const done = m.assignments.filter(a => a.status === 'accepted').length
                    const pct = total ? Math.round((done / total) * 100) : 0
                    const lead = m.assignments.find(a => a.status !== 'accepted') || m.assignments[0]

                    return (
                      <button
                        key={m.id}
                        type='button'
                        className='mc-mission-row'
                        onClick={() => {
                          selectMission(m.id)
                          window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                        }}
                      >
                        <strong>{m.title}</strong>
                        <span>{lead ? `${lead.department} · ${display(m.status)}` : 'Unassigned'}</span>
                        <span className='mc-progress' aria-label={`${done} of ${total} accepted`}>
                          <i style={{ width: pct + '%' }} />
                        </span>
                        <span>{m.dueAt ? `Due ${formatDate(m.dueAt)}` : 'No due date'}</span>
                      </button>
                    )
                  })
                ) : (
                  <p className='mc-note'>No open missions.</p>
                )}
              </section>
            </>
          )}

          {view === 'agents' && (
            <>
              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>LIVE WORK</span>
                    <h3>Department queues</h3>
                  </div>
                </div>
                <p className='mc-note'>
                  Worker diagnostics: {runtime ? display(runtime.status) : 'unavailable'}
                  {runtime?.lastPollAt ? ` · Last poll ${formatDate(runtime.lastPollAt)}` : ''}. Assignment readiness is
                  separate from worker health.
                </p>
                {runtime?.profiles.map(profile => {
                  const found = missionAssignees.find(a => a.id === profile.profile)
                  const dept = found ? `${found.name}, ${found.department}` : profile.profile

                  return (
                    <div className='mc-live-row' key={profile.profile}>
                      <strong>{dept}</strong>
                      <span>
                        Health: {profile.lastCheck ? display(profile.lastCheck) : 'unknown'} · Active runs:{' '}
                        {profile.active.length}
                      </span>
                    </div>
                  )
                })}
                {assignments.length ? (
                  Object.entries(Object.groupBy(assignments, a => a.department)).map(([name, queue]) => (
                    <div className='mc-live-row' key={name}>
                      <strong>{name}</strong>
                      <span>
                        {queue?.filter(a => a.status === 'ready').length || 0} ready ·{' '}
                        {queue?.filter(a => a.status === 'blocked').length || 0} blocked ·{' '}
                        {queue?.filter(a => a.status === 'submitted').length || 0} awaiting acceptance ·{' '}
                        {queue?.length || 0} total
                      </span>
                    </div>
                  ))
                ) : (
                  <p className='mc-note'>
                    No live assignments yet. Readiness reflects assignment status, not agent availability.
                  </p>
                )}
              </section>

              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>LIVE MISSIONS</span>
                    <h3>Mission assignments</h3>
                  </div>
                </div>
                <div className='mc-live-form'>
                  <label>
                    Mission
                    <select value={boardMission} onChange={e => setBoardMission(e.target.value)}>
                      <option value=''>All missions</option>
                      {data.missions.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Client / project
                    <select value={boardEngagement} onChange={e => setBoardEngagement(e.target.value)}>
                      <option value=''>All engagements</option>
                      {data.engagements.map(e => (
                        <option key={e.id} value={e.id}>
                          {e.client} · {e.project}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Department
                    <select value={boardDepartment} onChange={e => setBoardDepartment(e.target.value)}>
                      <option value=''>All departments</option>
                      {Array.from(new Set(assignments.map(a => a.department)))
                        .sort()
                        .map(d => (
                          <option key={d}>{d}</option>
                        ))}
                    </select>
                  </label>
                </div>
                {assignments
                  .filter(
                    a =>
                      (!boardMission || a.mission.id === boardMission) &&
                      (!boardEngagement || a.mission.engagementId === boardEngagement) &&
                      (!boardDepartment || a.department === boardDepartment)
                  )
                  .map(a => (
                    <button
                      key={a.id}
                      type='button'
                      className='mc-live-choice'
                      onClick={() => {
                        selectMission(a.mission.id)
                        window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                      }}
                    >
                      <strong>{a.title}</strong>
                      <span>
                        {a.mission.title} · {a.department} · {display(a.status)} · Due {formatDate(a.dueAt)}
                      </span>
                    </button>
                  ))}
                {!assignments.length && <p className='mc-note'>No live mission assignments.</p>}
              </section>
            </>
          )}

          {view === 'missions' && (
            <>
              <CreateMissionModal
                open={createOpen}
                engagements={data.engagements}
                onClose={() => setCreateOpen(false)}
              />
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
                      onClick={() => setCreateOpen(true)}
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
                              {done}/{total} steps · {m.priority} · {m.dueAt ? `Due ${formatDate(m.dueAt)}` : 'No due date'}
                            </span>
                            <span className='mc-progress' aria-hidden='true'>
                              <i style={{ width: `${pct}%` }} />
                            </span>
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
                  <MissionDetail key={mission.id} mission={mission} />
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
        </>
      )}
    </div>
  )
}
