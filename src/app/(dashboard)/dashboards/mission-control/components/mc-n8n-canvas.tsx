'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'

import {
  Activity,
  ArrowLeft,
  Brain,
  Cpu,
  Maximize2,
  MessagesSquare,
  Minus,
  Plus,
  RotateCcw,
  ShieldCheck,
  X
} from 'lucide-react'

import type { Consult } from '@/lib/mission-control/consults'
import { proposedForAssignment, type Memory } from '@/lib/mission-control/memories'
import {
  missionAssignees,
  type Mission,
  type MissionAssignment
} from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'

import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'
import { formatErrorCode, getLatestBlockReason } from '../today-triage-card'
import { AgentAvatar } from './agent-avatar'
import { ProposedMemories } from './agent-memory'
import { ConsultThread } from './consult-thread'
import { MissionTraceWaterfall } from './mission-trace-waterfall'

import '../views/workflows.css'

const NODE_W = 248
const NODE_H = 148
const COL_GAP = 104
const ROW_GAP = 42
const PAD_X = 64
const PAD_Y = 58
const MIN_ZOOM = 0.7
const MAX_ZOOM = 1.3

type NodePos = { x: number; y: number }

type EdgeSpec = {
  id: string
  fromId: string
  toId: string
  kind: 'handoff' | 'coral' | 'consult'
}

function statusTone(status: MissionAssignment['status']): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (status === 'accepted') return 'good'
  if (status === 'blocked' || status === 'returned') return 'bad'
  if (status === 'submitted') return 'wait'
  if (status === 'in_progress') return 'accent'

  return undefined
}

function computeBasePositions(assignments: MissionAssignment[], consults: Consult[]) {
  const byId = new Map(assignments.map(a => [a.id, a]))
  const byKey = new Map(assignments.map(a => [a.key, a]))
  const resolveRef = (ref: string) => byId.get(ref) ?? byKey.get(ref)
  const askedBy = new Map(consults.map(c => [c.childAssignmentId, c.parentAssignmentId]))
  const memo = new Map<string, number>()

  function layerOf(id: string, visiting = new Set<string>()): number {
    if (memo.has(id)) return memo.get(id)!
    if (visiting.has(id)) return 0
    visiting.add(id)

    const node = byId.get(id)
    const asker = askedBy.get(id)

    if (!node || (!node.dependsOn.length && !asker)) {
      memo.set(id, 0)

      return 0
    }

    let maxParent = -1

    if (asker && byId.has(asker) && asker !== id) {
      maxParent = Math.max(maxParent, layerOf(asker, visiting))
    }

    for (const ref of node.dependsOn) {
      const parent = resolveRef(ref)

      if (parent && parent.id !== id) {
        maxParent = Math.max(maxParent, layerOf(parent.id, visiting))
      }
    }

    const layer = maxParent + 1

    memo.set(id, layer)

    return layer
  }

  const columns = new Map<number, MissionAssignment[]>()

  for (const assignment of assignments) {
    const col = layerOf(assignment.id)
    const list = columns.get(col) ?? []

    list.push(assignment)
    columns.set(col, list)
  }

  const positions: Record<string, NodePos> = {}
  const sortedCols = Array.from(columns.entries()).sort(([a], [b]) => a - b)

  for (const [colIndex, items] of sortedCols) {
    items.forEach((item, rowIndex) => {
      positions[item.id] = {
        x: PAD_X + colIndex * (NODE_W + COL_GAP),
        y: PAD_Y + rowIndex * (NODE_H + ROW_GAP)
      }
    })
  }

  return positions
}

function buildEdges(assignments: MissionAssignment[], consults: Consult[]): EdgeSpec[] {
  const byId = new Map(assignments.map(a => [a.id, a]))
  const byKey = new Map(assignments.map(a => [a.key, a]))
  const resolveRef = (ref: string) => byId.get(ref) ?? byKey.get(ref)
  const edges: EdgeSpec[] = []
  const seen = new Set<string>()

  const pushEdge = (from: MissionAssignment, to: MissionAssignment, kind: EdgeSpec['kind']) => {
    if (from.id === to.id) return
    const key = `${kind}:${from.id}->${to.id}`

    if (seen.has(key)) return
    seen.add(key)
    edges.push({ id: key, fromId: from.id, toId: to.id, kind })
  }

  for (const assignment of assignments) {
    for (const depRef of assignment.dependsOn) {
      const parent = resolveRef(depRef)

      if (!parent) continue

      const isCoral =
        assignment.status === 'returned' ||
        assignment.status === 'blocked' ||
        parent.status === 'returned' ||
        parent.status === 'blocked'

      pushEdge(parent, assignment, isCoral ? 'coral' : 'handoff')
    }

    for (const targetRef of assignment.handoffTo) {
      const child = resolveRef(targetRef)

      if (!child) continue

      const isCoral =
        assignment.status === 'returned' ||
        assignment.status === 'blocked' ||
        child.status === 'returned' ||
        child.status === 'blocked'

      pushEdge(assignment, child, isCoral ? 'coral' : 'handoff')
    }
  }

  for (const consult of consults) {
    const parent = byId.get(consult.parentAssignmentId)
    const child = byId.get(consult.childAssignmentId)

    if (parent && child) pushEdge(parent, child, 'consult')
  }

  return edges
}

function bezierPath(from: NodePos, to: NodePos): string {
  const sx = from.x + NODE_W
  const sy = from.y + 49
  const tx = to.x
  const ty = to.y + 49
  const dx = Math.max(48, Math.abs(tx - sx) * 0.52)

  return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`
}

export function McN8nCanvas({
  mission,
  consults,
  memories,
  onConsultsChanged,
  onMemoriesChanged,
  onBack,
  allMissions = [],
  onSelectMission,
  missionActions = [],
  onApproveAction,
  approvingActionId,
  reducedMotion = false
}: {
  mission: Mission
  consults: Consult[]
  memories: Memory[]
  onConsultsChanged: () => void
  onMemoriesChanged: () => void
  onBack?: () => void
  allMissions?: Mission[]
  onSelectMission?: (missionId: string) => void
  missionActions?: ExtendedMissionAction[]
  onApproveAction?: (action: ExtendedMissionAction) => Promise<string | null>
  approvingActionId?: string | null
  reducedMotion?: boolean
}) {
  const { busy, pendingCommand, submitMissionCommand, findLatestAttempt } = useMissionControl()

  const viewportRef = useRef<HTMLDivElement>(null)
  const [showTrace, setShowTrace] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [overrides, setOverrides] = useState<Record<string, NodePos>>({})
  const [isPanning, setIsPanning] = useState(false)
  const [viewportSize, setViewportSize] = useState({ width: 800, height: 540 })

  // Node inspector form states
  const [actionNote, setActionNote] = useState('')
  const [reassignTo, setReassignTo] = useState('')
  const [inspectorFeedback, setInspectorFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const nodeDragRef = useRef<{
    id: string
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  const basePositions = useMemo(
    () => computeBasePositions(mission.assignments, consults),
    [mission.assignments, consults]
  )

  const positions = useMemo(() => {
    const merged: Record<string, NodePos> = { ...basePositions }

    for (const [id, pos] of Object.entries(overrides)) {
      if (merged[id]) merged[id] = pos
    }

    return merged
  }, [basePositions, overrides])

  const edges = useMemo(() => buildEdges(mission.assignments, consults), [mission.assignments, consults])

  const stageBounds = useMemo(() => {
    const coords = Object.values(positions)

    if (!coords.length) return { width: 960, height: 520 }
    const maxX = Math.max(...coords.map(c => c.x + NODE_W + PAD_X))
    const maxY = Math.max(...coords.map(c => c.y + NODE_H + PAD_Y))

    return { width: Math.max(960, maxX), height: Math.max(520, maxY) }
  }, [positions])

  const fitCanvas = useCallback(() => {
    const el = viewportRef.current

    if (!el) return

    const rect = el.getBoundingClientRect()

    if (rect.width > 0 && rect.height > 0) {
      setViewportSize({ width: rect.width, height: rect.height })
    }

    const scaleX = rect.width / stageBounds.width
    const scaleY = rect.height / stageBounds.height
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(Math.min(scaleX, scaleY, 1).toFixed(2))))

    const offsetX = Math.max(0, (rect.width - stageBounds.width * nextZoom) / 2)
    const offsetY = Math.max(0, (rect.height - stageBounds.height * nextZoom) / 2)

    setZoom(nextZoom)
    setPan({ x: offsetX, y: offsetY })
  }, [stageBounds.height, stageBounds.width])

  const selectAssignment = useCallback((assignment: MissionAssignment | null) => {
    setSelectedId(assignment?.id ?? null)
    setReassignTo(assignment?.assignee ?? '')
    setActionNote('')
    setInspectorFeedback(null)
  }, [])

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => fitCanvas())

    return () => window.cancelAnimationFrame(frame)
  }, [fitCanvas])

  useEffect(() => {
    const el = viewportRef.current

    if (!el || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(entries => {
      const entry = entries[0]

      if (entry && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
        setViewportSize({ width: entry.contentRect.width, height: entry.contentRect.height })
      }
    })

    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') selectAssignment(null)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectAssignment])

  const selectedAssignment = useMemo(
    () => mission.assignments.find(item => item.id === selectedId) ?? null,
    [mission.assignments, selectedId]
  )

  const pendingMissionActions = useMemo(
    () => missionActions.filter(action => action.status === 'pending'),
    [missionActions]
  )

  const handleViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget && !(event.target as HTMLElement).classList.contains('mc-n8n-stage')) {
      return
    }

    panDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: pan.x,
      origY: pan.y
    }

    setIsPanning(true)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handleViewportPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current
      const dx = (event.clientX - drag.startX) / zoom
      const dy = (event.clientY - drag.startY) / zoom

      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true

      setOverrides(prev => ({
        ...prev,
        [drag.id]: {
          x: Math.max(20, Math.round(drag.origX + dx)),
          y: Math.max(20, Math.round(drag.origY + dy))
        }
      }))

      return
    }

    if (panDragRef.current) {
      const drag = panDragRef.current

      setPan({
        x: drag.origX + (event.clientX - drag.startX),
        y: drag.origY + (event.clientY - drag.startY)
      })
    }
  }

  const handleViewportPointerUp = () => {
    if (nodeDragRef.current && !nodeDragRef.current.moved) {
      const hit = mission.assignments.find(item => item.id === nodeDragRef.current?.id) ?? null

      selectAssignment(hit)
    }

    nodeDragRef.current = null
    panDragRef.current = null
    setIsPanning(false)
  }

  const startNodeDrag = (event: ReactPointerEvent<HTMLButtonElement>, assignment: MissionAssignment) => {
    event.stopPropagation()
    const pos = positions[assignment.id] ?? { x: PAD_X, y: PAD_Y }

    nodeDragRef.current = {
      id: assignment.id,
      startX: event.clientX,
      startY: event.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false
    }

    viewportRef.current?.setPointerCapture(event.pointerId)
  }

  async function runInspectorCommand(body: object, successText: string) {
    setInspectorFeedback(null)
    const result = await submitMissionCommand(body)

    if (result.ok) {
      setInspectorFeedback({ tone: 'ok', text: successText })
      setActionNote('')
    } else {
      setInspectorFeedback({ tone: 'error', text: result.error ?? 'Could not apply change.' })
    }
  }

  const attemptForSelected = selectedAssignment ? findLatestAttempt(selectedAssignment.id) : null
  const blockReasonForSelected = selectedAssignment ? getLatestBlockReason(mission, selectedAssignment.id) : null

  const miniScaleX = 168 / stageBounds.width
  const miniScaleY = 102 / stageBounds.height
  const miniScale = Math.min(miniScaleX, miniScaleY)

  return (
    <div className='mc-n8n-wrap'>
      <div className='mc-n8n-toolbar'>
        <div className='mc-n8n-toolbar-group'>
          {onBack && (
            <button type='button' className='mc-v2-btn is-sm' onClick={onBack}>
              <ArrowLeft size={14} aria-hidden='true' />
              Swarms
            </button>
          )}

          {allMissions.length > 0 && onSelectMission ? (
            <select
              className='mc-n8n-mission-select'
              aria-label='Select mission workflow'
              value={mission.id}
              onChange={event => onSelectMission(event.target.value)}
            >
              {allMissions.map(item => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          ) : (
            <strong>{mission.title}</strong>
          )}

          <span
            className='mc-v2-pill'
            data-tone={
              mission.status === 'completed'
                ? 'good'
                : mission.status === 'blocked'
                  ? 'bad'
                  : mission.status === 'needs_review'
                    ? 'wait'
                    : 'accent'
            }
          >
            {mission.status.replaceAll('_', ' ')}
          </span>
          <span className='mc-v2-pill'>{mission.priority}</span>
          {pendingMissionActions.length > 0 && (
            <span className='mc-v2-pill' data-tone='wait'>
              <ShieldCheck size={12} aria-hidden='true' />
              {pendingMissionActions.length} staged
            </span>
          )}
        </div>

        <div className='mc-n8n-toolbar-group'>
          <button
            type='button'
            className={`mc-v2-btn is-sm${showTrace ? ' is-primary' : ''}`}
            onClick={() => setShowTrace(prev => !prev)}
          >
            <Activity size={13} aria-hidden='true' />
            {showTrace ? 'Show Canvas' : 'Trace Waterfall'}
          </button>

          {!showTrace && (
            <>
              <button
                type='button'
                className='mc-v2-btn is-sm'
                aria-label='Zoom out'
                onClick={() => setZoom(z => Math.max(MIN_ZOOM, Number((z - 0.1).toFixed(2))))}
              >
                <Minus size={13} aria-hidden='true' />
              </button>
              <span className='mc-n8n-zoom-pct'>{Math.round(zoom * 100)}%</span>
              <button
                type='button'
                className='mc-v2-btn is-sm'
                aria-label='Zoom in'
                onClick={() => setZoom(z => Math.min(MAX_ZOOM, Number((z + 0.1).toFixed(2))))}
              >
                <Plus size={13} aria-hidden='true' />
              </button>
              <button type='button' className='mc-v2-btn is-sm' onClick={fitCanvas}>
                <Maximize2 size={13} aria-hidden='true' />
                Fit
              </button>
            </>
          )}
        </div>
      </div>

      {showTrace ? (
        <div className='mc-n8n-trace-wrap'>
          <MissionTraceWaterfall mission={mission} />
        </div>
      ) : (
        <div className='mc-n8n-shell'>
          <div
            ref={viewportRef}
            className={`mc-n8n-viewport${isPanning ? ' is-panning' : ''}`}
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerUp}
            onPointerCancel={handleViewportPointerUp}
            aria-label='Interactive mission workflow canvas'
          >
            <div
              className='mc-n8n-stage'
              style={{
                width: stageBounds.width,
                height: stageBounds.height,
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`
              }}
            >
              <svg className='mc-n8n-wires' width={stageBounds.width} height={stageBounds.height} aria-hidden='true'>
                {edges.map(edge => {
                  const from = positions[edge.fromId]
                  const to = positions[edge.toId]

                  if (!from || !to) return null
                  const d = bezierPath(from, to)

                  const className =
                    edge.kind === 'coral'
                      ? 'mc-n8n-edge is-coral'
                      : edge.kind === 'consult'
                        ? 'mc-n8n-edge is-consult'
                        : `mc-n8n-edge${reducedMotion ? '' : ' is-flow'}`

                  return <path key={edge.id} d={d} className={className} />
                })}
              </svg>

              {mission.assignments.map(assignment => {
                const pos = positions[assignment.id] ?? { x: PAD_X, y: PAD_Y }
                const attempt = findLatestAttempt(assignment.id)
                const proposedCount = proposedForAssignment(memories, assignment.id).length

                const consultCount = consults.filter(
                  c => c.parentAssignmentId === assignment.id || c.childAssignmentId === assignment.id
                ).length

                const assigneeMeta = missionAssignees.find(a => a.id === assignment.assignee)
                const selected = selectedId === assignment.id

                return (
                  <button
                    key={assignment.id}
                    type='button'
                    className={`mc-n8n-node${selected ? ' is-selected' : ''}`}
                    data-status={assignment.status}
                    style={{ left: pos.x, top: pos.y }}
                    onPointerDown={event => startNodeDrag(event, assignment)}
                    onClick={() => selectAssignment(assignment)}
                  >
                    {assignment.dependsOn.length > 0 && <span className='mc-n8n-port is-in' aria-hidden='true' />}
                    <span className='mc-n8n-port is-out' aria-hidden='true' />

                    <div className='mc-n8n-node-head'>
                      <span className='mc-n8n-node-dept'>{assignment.department}</span>
                      <span className='mc-v2-pill' data-tone={statusTone(assignment.status)}>
                        {assignment.status.replaceAll('_', ' ')}
                      </span>
                    </div>

                    <strong className='mc-n8n-node-title'>{assignment.title}</strong>

                    <div className='mc-n8n-node-agent'>
                      <AgentAvatar id={assignment.assignee} size={22} />
                      <span>{assigneeMeta?.name ?? assignment.assignee}</span>
                    </div>

                    {(attempt?.modelServed || proposedCount > 0 || consultCount > 0) && (
                      <div className='mc-n8n-subnodes'>
                        {attempt?.modelServed && (
                          <span className='mc-n8n-subchip'>
                            <Cpu size={10} aria-hidden='true' />
                            {attempt.modelServed}
                          </span>
                        )}
                        {proposedCount > 0 && (
                          <span className='mc-n8n-subchip' data-tone='warn'>
                            <Brain size={10} aria-hidden='true' />
                            {proposedCount} mem
                          </span>
                        )}
                        {consultCount > 0 && (
                          <span className='mc-n8n-subchip' data-tone='warn'>
                            <MessagesSquare size={10} aria-hidden='true' />
                            {consultCount} consult
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          <div className='mc-n8n-legend' aria-hidden='true'>
            <span className='mc-n8n-legend-item'>
              <span className='mc-n8n-legend-line' />
              Hand-off
            </span>
            <span className='mc-n8n-legend-item'>
              <span className='mc-n8n-legend-line is-coral' />
              Returned / blocked
            </span>
            <span className='mc-n8n-legend-item'>
              <span className='mc-n8n-legend-line is-consult' />
              Consult
            </span>
          </div>

          <div className='mc-n8n-minimap' aria-label='Workflow minimap'>
            {mission.assignments.map(assignment => {
              const pos = positions[assignment.id] ?? { x: PAD_X, y: PAD_Y }

              return (
                <span
                  key={`mini-${assignment.id}`}
                  className='mc-n8n-mini-node'
                  data-status={assignment.status}
                  style={{
                    left: Math.round(pos.x * miniScale),
                    top: Math.round(pos.y * miniScale),
                    width: Math.max(10, Math.round(NODE_W * miniScale)),
                    height: Math.max(6, Math.round(NODE_H * miniScale))
                  }}
                />
              )
            })}
            <span
              className='mc-n8n-mini-view'
              style={{
                left: Math.max(0, Math.round((-pan.x / zoom) * miniScale)),
                top: Math.max(0, Math.round((-pan.y / zoom) * miniScale)),
                width: Math.min(168, Math.round((viewportSize.width / zoom) * miniScale)),
                height: Math.min(102, Math.round((viewportSize.height / zoom) * miniScale))
              }}
            />
          </div>

          {selectedAssignment && (
            <aside className='mc-n8n-inspector' aria-label='Node inspector'>
              <div className='mc-n8n-inspector-head'>
                <div style={{ minWidth: 0 }}>
                  <span className='mc-v2-eyebrow'>{selectedAssignment.department}</span>
                  <h3 style={{ marginTop: 2 }}>{selectedAssignment.title}</h3>
                </div>
                <button
                  type='button'
                  className='mc-v2-btn is-sm is-ghost'
                  aria-label='Close inspector'
                  onClick={() => selectAssignment(null)}
                >
                  <X size={15} aria-hidden='true' />
                </button>
              </div>

              <div className='mc-n8n-inspector-body'>
                <dl className='mc-n8n-dl'>
                  <div>
                    <dt>Status</dt>
                    <dd>{selectedAssignment.status.replaceAll('_', ' ')}</dd>
                  </div>
                  <div>
                    <dt>Assignee</dt>
                    <dd>
                      {missionAssignees.find(a => a.id === selectedAssignment.assignee)?.name ??
                        selectedAssignment.assignee}
                    </dd>
                  </div>
                  <div>
                    <dt>Execution</dt>
                    <dd>{selectedAssignment.executionMode.replaceAll('_', ' ')}</dd>
                  </div>
                  <div>
                    <dt>Model served</dt>
                    <dd>{attemptForSelected?.modelServed || 'Pending run'}</dd>
                  </div>
                  <div>
                    <dt>Due</dt>
                    <dd>{selectedAssignment.dueAt ? formatStamp(selectedAssignment.dueAt) : 'Not set'}</dd>
                  </div>
                  <div>
                    <dt>Version</dt>
                    <dd>v{selectedAssignment.version}</dd>
                  </div>
                </dl>

                {(blockReasonForSelected || attemptForSelected?.errorCode) && (
                  <div className='mc-n8n-control-box'>
                    <strong style={{ fontSize: '0.78rem', color: 'var(--mc-bad)' }}>Latest issue</strong>
                    <p className='mc-v2-note'>
                      {[formatErrorCode(attemptForSelected?.errorCode), blockReasonForSelected]
                        .filter(Boolean)
                        .join(': ')}
                    </p>
                  </div>
                )}

                <div className='mc-n8n-control-box'>
                  <strong style={{ fontSize: '0.78rem' }}>Instructions</strong>
                  <p className='mc-v2-note'>{selectedAssignment.instructions}</p>
                  {selectedAssignment.artifact && (
                    <>
                      <strong style={{ fontSize: '0.78rem', marginTop: 4 }}>
                        Artifact ({selectedAssignment.artifact.kind})
                      </strong>
                      <p className='mc-v2-note'>{selectedAssignment.artifact.summary}</p>
                    </>
                  )}
                </div>

                <div className='mc-n8n-control-box'>
                  <strong style={{ fontSize: '0.78rem' }}>Owner controls</strong>
                  <label>
                    Note (required for Return or Reassign)
                    <textarea
                      rows={2}
                      value={actionNote}
                      onChange={event => setActionNote(event.target.value)}
                      placeholder='Add context for the agent or reason for return'
                      maxLength={3000}
                    />
                  </label>

                  <div className='mc-n8n-control-row'>
                    {selectedAssignment.status === 'submitted' && (
                      <button
                        type='button'
                        className='mc-v2-btn is-sm is-primary'
                        disabled={busy}
                        onClick={() =>
                          void runInspectorCommand(
                            {
                              action: 'accept',
                              missionId: mission.id,
                              assignmentId: selectedAssignment.id,
                              expectedVersion: selectedAssignment.version,
                              ...(actionNote.trim() ? { note: actionNote.trim() } : {})
                            },
                            'Step accepted.'
                          )
                        }
                      >
                        {pendingCommand?.action === 'accept' && pendingCommand.assignmentId === selectedAssignment.id
                          ? 'Accepting...'
                          : 'Accept'}
                      </button>
                    )}

                    {(selectedAssignment.status === 'submitted' || selectedAssignment.status === 'accepted') && (
                      <button
                        type='button'
                        className='mc-v2-btn is-sm'
                        disabled={busy || !actionNote.trim()}
                        onClick={() =>
                          void runInspectorCommand(
                            {
                              action: 'return',
                              missionId: mission.id,
                              assignmentId: selectedAssignment.id,
                              expectedVersion: selectedAssignment.version,
                              note: actionNote.trim()
                            },
                            'Step returned with feedback.'
                          )
                        }
                      >
                        Return
                      </button>
                    )}

                    {selectedAssignment.status === 'blocked' && selectedAssignment.executionMode === 'worker' && (
                      <button
                        type='button'
                        className='mc-v2-btn is-sm is-primary'
                        disabled={busy}
                        onClick={() =>
                          void runInspectorCommand(
                            {
                              action: 'retry',
                              missionId: mission.id,
                              assignmentId: selectedAssignment.id,
                              expectedVersion: selectedAssignment.version,
                              note:
                                actionNote.trim() ||
                                (blockReasonForSelected
                                  ? `Retried from canvas after: ${blockReasonForSelected}`.slice(0, 3000)
                                  : 'Retried from workflow canvas.')
                            },
                            'Retry queued.'
                          )
                        }
                      >
                        <RotateCcw size={12} aria-hidden='true' />
                        Retry
                      </button>
                    )}
                  </div>

                  <label>
                    Reassign to
                    <select value={reassignTo} onChange={event => setReassignTo(event.target.value)}>
                      {missionAssignees.map(agent => (
                        <option key={agent.id} value={agent.id}>
                          {agent.name} ({agent.department})
                        </option>
                      ))}
                    </select>
                  </label>

                  <button
                    type='button'
                    className='mc-v2-btn is-sm'
                    disabled={busy || !reassignTo || !actionNote.trim() || reassignTo === selectedAssignment.assignee}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'reassign',
                          missionId: mission.id,
                          assignmentId: selectedAssignment.id,
                          expectedVersion: selectedAssignment.version,
                          assignee: reassignTo,
                          note: actionNote.trim()
                        },
                        'Step reassigned.'
                      )
                    }
                  >
                    Reassign step
                  </button>

                  {inspectorFeedback && (
                    <p
                      className='mc-v2-note'
                      role='status'
                      style={{
                        color: inspectorFeedback.tone === 'ok' ? 'var(--mc-ok)' : 'var(--mc-bad)'
                      }}
                    >
                      {inspectorFeedback.text}
                    </p>
                  )}
                </div>

                {pendingMissionActions.length > 0 && onApproveAction && (
                  <div className='mc-n8n-control-box'>
                    <strong style={{ fontSize: '0.78rem' }}>Staged actions awaiting approval</strong>
                    {pendingMissionActions.map(action => (
                      <div
                        key={action.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8
                        }}
                      >
                        <span className='mc-v2-note' style={{ color: 'var(--mc-ink)' }}>
                          {action.title}
                        </span>
                        <button
                          type='button'
                          className='mc-v2-btn is-sm is-primary'
                          disabled={Boolean(approvingActionId)}
                          onClick={() => {
                            void onApproveAction(action).then(error => {
                              setInspectorFeedback(
                                error
                                  ? { tone: 'error', text: error }
                                  : { tone: 'ok', text: `Approved: ${action.title}` }
                              )
                            })
                          }}
                        >
                          {approvingActionId === action.id ? 'Approving...' : 'Approve'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <ProposedMemories
                  assignmentId={selectedAssignment.id}
                  memories={memories}
                  onChanged={onMemoriesChanged}
                />

                <ConsultThread
                  assignmentId={selectedAssignment.id}
                  consults={consults}
                  onChanged={onConsultsChanged}
                />
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  )
}
