'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent
} from 'react'

import {
  Activity,
  ArrowDown,
  ArrowLeft,
  Brain,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  History,
  Maximize2,
  MessagesSquare,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Square,
  X
} from 'lucide-react'

import type { Consult } from '@/lib/mission-control/consults'
import { proposedForAssignment, type Memory } from '@/lib/mission-control/memories'
import {
  ASSIGNMENT_STATUS_LABELS,
  formatErrorCode,
  getLatestBlockReason,
  missionAssignees,
  type Mission,
  type MissionArtifact,
  type MissionAssignment
} from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'

import {
  useActionDecision,
  useMissionControl,
  type ExtendedAttempt,
  type ExtendedMissionAction
} from '../mission-control-context'
import { AgentAvatar } from './agent-avatar'
import { ProposedMemories } from './agent-memory'
import { ConsultThread } from './consult-thread'
import { MissionTraceWaterfall } from './mission-trace-waterfall'
import { emitMcToast, McModal } from './tokari-ui'

import '../views/workflows.css'

const NODE_W = 248
const NODE_H_FALLBACK = 168
const NODE_SUB_EST = 42
const PORT_Y = 48
const COL_GAP = 104
const ROW_GAP = 56
const PAD_X = 64
const PAD_Y = 58
const MIN_ZOOM = 0.55
const MAX_ZOOM = 1.45

type NodePos = { x: number; y: number }

type EdgeSpec = {
  id: string
  fromId: string
  toId: string
  kind: 'handoff' | 'coral' | 'consult'
}

type InspectorTab = 'overview' | 'controls' | 'memory' | 'consults'

type ReplayStep = {
  id: string
  assignmentId: string | null
  fromId: string | null
  toId: string | null
  edgeId: string | null
  action: string
  actor: string
  note: string | null
  createdAt: string
  title: string
}

function statusTone(status: MissionAssignment['status']): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (status === 'accepted') return 'good'
  if (status === 'blocked' || status === 'returned') return 'bad'
  if (status === 'submitted' || status === 'waiting_owner') return 'wait'
  if (status === 'in_progress') return 'accent'

  return undefined
}

function statusLabel(status: MissionAssignment['status']): string {
  return ASSIGNMENT_STATUS_LABELS[status] ?? status.replaceAll('_', ' ')
}

function formatTokens(attempt: ExtendedAttempt | null): string | null {
  const usage = (attempt?.usage ?? null) as Record<string, unknown> | null

  if (!usage) return null

  const total = typeof usage.total_tokens === 'number'
    ? usage.total_tokens
    : (typeof usage.input_tokens === 'number' ? usage.input_tokens : 0) +
      (typeof usage.output_tokens === 'number' ? usage.output_tokens : 0)

  if (!total || total <= 0) return null
  if (total >= 1000) return `${(total / 1000).toFixed(1)}k tok`

  return `${total} tok`
}

function computeBasePositions(
  assignments: MissionAssignment[],
  consults: Consult[],
  heights: Record<string, number>,
  subCounts: Record<string, boolean>
) {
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
    let cursorY = PAD_Y

    items.forEach(item => {
      positions[item.id] = {
        x: PAD_X + colIndex * (NODE_W + COL_GAP),
        y: cursorY
      }
      const measured = heights[item.id]
      const extraSub = subCounts[item.id] ? NODE_SUB_EST : 0
      const effectiveH = measured && measured > 0 ? measured : NODE_H_FALLBACK + extraSub

      cursorY += effectiveH + ROW_GAP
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
  const sy = from.y + PORT_Y
  const tx = to.x
  const ty = to.y + PORT_Y
  const dx = Math.max(48, Math.abs(tx - sx) * 0.52)

  return `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`
}

function buildReplaySteps(mission: Mission, edges: EdgeSpec[]): ReplayStep[] {
  const byId = new Map(mission.assignments.map(a => [a.id, a]))

  const findIncomingEdge = (targetId: string | null) => {
    if (!targetId) return null

    return edges.find(e => e.toId === targetId) ?? edges.find(e => e.fromId === targetId) ?? null
  }

  if (mission.audit.length > 0) {
    const sorted = [...mission.audit].sort(
      (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
    )

    return sorted.map(event => {
      const step = event.assignmentId ? byId.get(event.assignmentId) ?? null : null
      const edge = findIncomingEdge(event.assignmentId)

      return {
        id: event.id,
        assignmentId: event.assignmentId,
        fromId: edge?.fromId ?? null,
        toId: event.assignmentId ?? edge?.toId ?? null,
        edgeId: edge?.id ?? null,
        action: event.action.replaceAll('_', ' '),
        actor: event.actor,
        note: event.note,
        createdAt: event.createdAt,
        title: step?.title ?? mission.title
      }
    })
  }

  // Fallback synthesis from assignment sequence when no audit events are recorded yet.
  return mission.assignments.map(step => {
    const edge = findIncomingEdge(step.id)

    return {
      id: `synth-${step.id}`,
      assignmentId: step.id,
      fromId: edge?.fromId ?? null,
      toId: step.id,
      edgeId: edge?.id ?? null,
      action: statusLabel(step.status),
      actor: step.assignee,
      note: step.artifact?.summary ?? null,
      createdAt: mission.updatedAt,
      title: step.title
    }
  })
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
  const decideAction = useActionDecision()

  const viewportRef = useRef<HTMLDivElement>(null)
  const minimapRef = useRef<SVGSVGElement>(null)
  const nodeElsRef = useRef<Map<string, HTMLDivElement>>(new Map())

  const [isMobile, setIsMobile] = useState(false)
  const [showTrace, setShowTrace] = useState(false)
  const [showReplay, setShowReplay] = useState(false)
  const [replayIndex, setReplayIndex] = useState(0)
  const [replayPlaying, setReplayPlaying] = useState(false)
  const [replaySpeed, setReplaySpeed] = useState<1 | 1.5>(1)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('overview')
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [overrides, setOverrides] = useState<Record<string, NodePos>>({})
  const [nodeHeights, setNodeHeights] = useState<Record<string, number>>({})
  const [isPanning, setIsPanning] = useState(false)
  const [viewportSize, setViewportSize] = useState({ width: 800, height: 560 })
  const [localApprovingId, setLocalApprovingId] = useState<string | null>(null)

  // Node inspector form states
  const [actionNote, setActionNote] = useState('')
  const [reassignTo, setReassignTo] = useState('')
  const [showSubmitForm, setShowSubmitForm] = useState(false)
  const [artifactKind, setArtifactKind] = useState<Exclude<MissionArtifact['kind'], 'receipt'>>('note')
  const [artifactRef, setArtifactRef] = useState('')
  const [artifactSummary, setArtifactSummary] = useState('')
  const [inspectorFeedback, setInspectorFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  // Mission-level cancel confirmation dialog
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false)
  const [cancelNote, setCancelNote] = useState('')

  const panDragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null)
  const minimapDragRef = useRef(false)

  const nodeDragRef = useRef<{
    id: string
    startX: number
    startY: number
    origX: number
    origY: number
    moved: boolean
  } | null>(null)

  const suppressNextClickRef = useRef(false)

  // Track mobile breakpoint (<= 800px) for clean vertical step-flow fallback
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 800px)')
    const sync = () => setIsMobile(mq.matches)

    sync()
    mq.addEventListener('change', sync)

    return () => mq.removeEventListener('change', sync)
  }, [])

  const subMetaById = useMemo(() => {
    const map: Record<string, { attempt: ExtendedAttempt | null; tokens: string | null; memCount: number; consultCount: number; hasSubs: boolean }> = {}

    for (const assignment of mission.assignments) {
      const attempt = findLatestAttempt(assignment.id)
      const tokens = formatTokens(attempt)
      const memCount = proposedForAssignment(memories, assignment.id).length

      const consultCount = consults.filter(
        c => c.parentAssignmentId === assignment.id || c.childAssignmentId === assignment.id
      ).length

      map[assignment.id] = {
        attempt,
        tokens,
        memCount,
        consultCount,
        hasSubs: Boolean(attempt?.modelServed || tokens || memCount > 0 || consultCount > 0)
      }
    }

    return map
  }, [consults, findLatestAttempt, memories, mission.assignments])

  const subFlagMap = useMemo(() => {
    const out: Record<string, boolean> = {}

    for (const [id, meta] of Object.entries(subMetaById)) out[id] = meta.hasSubs

    return out
  }, [subMetaById])

  const basePositions = useMemo(
    () => computeBasePositions(mission.assignments, consults, nodeHeights, subFlagMap),
    [mission.assignments, consults, nodeHeights, subFlagMap]
  )

  const positions = useMemo(() => {
    const merged: Record<string, NodePos> = { ...basePositions }

    for (const [id, pos] of Object.entries(overrides)) {
      if (merged[id]) merged[id] = pos
    }

    return merged
  }, [basePositions, overrides])

  const edges = useMemo(() => buildEdges(mission.assignments, consults), [mission.assignments, consults])

  const incomingNodeIds = useMemo(() => {
    const set = new Set<string>()

    for (const edge of edges) {
      if (edge.kind !== 'consult') set.add(edge.toId)
    }

    return set
  }, [edges])

  const outgoingNodeIds = useMemo(() => {
    const set = new Set<string>()

    for (const edge of edges) {
      if (edge.kind !== 'consult') set.add(edge.fromId)
    }

    return set
  }, [edges])

  const replaySteps = useMemo(() => buildReplaySteps(mission, edges), [edges, mission])
  const safeReplayIndex = Math.min(replayIndex, Math.max(0, replaySteps.length - 1))
  const currentReplay = showReplay ? replaySteps[safeReplayIndex] ?? null : null

  const stageBounds = useMemo(() => {
    const coords = mission.assignments.map(a => {
      const pos = positions[a.id] ?? { x: PAD_X, y: PAD_Y }
      const h = nodeHeights[a.id] ?? (NODE_H_FALLBACK + (subFlagMap[a.id] ? NODE_SUB_EST : 0))

      return { right: pos.x + NODE_W + PAD_X, bottom: pos.y + h + PAD_Y }
    })

    if (!coords.length) return { width: 960, height: 540 }

    return {
      width: Math.max(960, ...coords.map(c => c.right)),
      height: Math.max(540, ...coords.map(c => c.bottom))
    }
  }, [mission.assignments, nodeHeights, positions, subFlagMap])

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

    const offsetX = Math.max(12, (rect.width - stageBounds.width * nextZoom) / 2)
    const offsetY = Math.max(12, (rect.height - stageBounds.height * nextZoom) / 2)

    setZoom(nextZoom)
    setPan({ x: offsetX, y: offsetY })
  }, [stageBounds.height, stageBounds.width])

  const resetCanvas = useCallback(() => {
    setOverrides({})
    window.requestAnimationFrame(() => fitCanvas())
  }, [fitCanvas])

  const selectAssignment = useCallback((assignment: MissionAssignment | null, tab: InspectorTab = 'overview') => {
    setSelectedId(assignment?.id ?? null)
    setInspectorTab(tab)
    setReassignTo(assignment?.assignee ?? '')
    setActionNote('')
    setShowSubmitForm(false)
    setArtifactRef(assignment ? `step:${assignment.key}` : '')
    setArtifactSummary('')
    setInspectorFeedback(null)
  }, [])

  // Measure actual rendered node heights so multi-line titles & sub-nodes never collide
  useEffect(() => {
    if (isMobile || showTrace || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(entries => {
      setNodeHeights(prev => {
        let changed = false
        const next = { ...prev }

        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.nodeId

          if (!id) continue
          const h = Math.ceil(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height)

          if (h > 0 && Math.abs((prev[id] ?? 0) - h) > 2) {
            next[id] = h
            changed = true
          }
        }

        return changed ? next : prev
      })
    })

    for (const el of nodeElsRef.current.values()) {
      observer.observe(el)
    }

    return () => observer.disconnect()
  }, [isMobile, mission.assignments, showTrace])

  // Auto-fit once on initial mount or layout toggle
  useEffect(() => {
    if (isMobile || showTrace) return
    const frame = window.requestAnimationFrame(() => fitCanvas())

    return () => window.cancelAnimationFrame(frame)
  }, [fitCanvas, isMobile, showTrace])

  // Track viewport size cleanly for minimap viewport rectangle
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
  }, [isMobile, showTrace])

  // Native non-passive wheel listener: Ctrl/Meta+wheel zooms around cursor; wheel pans canvas
  useEffect(() => {
    const el = viewportRef.current

    if (!el || isMobile || showTrace) return

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const rect = el.getBoundingClientRect()
        const cx = event.clientX - rect.left
        const cy = event.clientY - rect.top
        const factor = event.deltaY < 0 ? 1.08 : 0.92

        setZoom(prevZoom => {
          const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number((prevZoom * factor).toFixed(3))))

          if (nextZoom === prevZoom) return prevZoom
          const ratio = nextZoom / prevZoom

          setPan(prevPan => ({
            x: cx - (cx - prevPan.x) * ratio,
            y: cy - (cy - prevPan.y) * ratio
          }))

          return nextZoom
        })

        return
      }

      if (Math.abs(event.deltaX) > 0 || Math.abs(event.deltaY) > 0) {
        event.preventDefault()
        setPan(prev => ({
          x: prev.x - event.deltaX,
          y: prev.y - event.deltaY
        }))
      }
    }

    el.addEventListener('wheel', onWheel, { passive: false })

    return () => el.removeEventListener('wheel', onWheel)
  }, [isMobile, showTrace])

  // Replay playback timer
  useEffect(() => {
    if (!showReplay || !replayPlaying || replaySteps.length <= 1) return

    const delay = Math.round(1500 / replaySpeed)

    const timer = window.setTimeout(() => {
      setReplayIndex(prev => {
        if (prev >= replaySteps.length - 1) {
          setReplayPlaying(false)

          return prev
        }

        return prev + 1
      })
    }, delay)

    return () => window.clearTimeout(timer)
  }, [replayPlaying, replaySpeed, replaySteps.length, showReplay, safeReplayIndex])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (cancelDialogOpen) setCancelDialogOpen(false)
        else selectAssignment(null)

        return
      }

      if (!showReplay || showTrace || replaySteps.length === 0) return

      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()

      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return

      if (event.key === 'ArrowRight') {
        event.preventDefault()
        setReplayPlaying(false)
        setReplayIndex(i => Math.min(replaySteps.length - 1, i + 1))
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        setReplayPlaying(false)
        setReplayIndex(i => Math.max(0, i - 1))
      } else if (event.key === ' ' && tag !== 'button') {
        event.preventDefault()
        setReplayPlaying(playing => {
          if (!playing && safeReplayIndex >= replaySteps.length - 1) setReplayIndex(0)

          return !playing
        })
      }
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [cancelDialogOpen, selectAssignment, showReplay, showTrace, replaySteps.length, safeReplayIndex])

  const selectedAssignment = useMemo(
    () => mission.assignments.find(item => item.id === selectedId) ?? null,
    [mission.assignments, selectedId]
  )

  const pendingMissionActions = useMemo(
    () => missionActions.filter(action => action.status === 'pending'),
    [missionActions]
  )

  const handleViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement

    if (event.target !== event.currentTarget && !target.classList.contains('mc-n8n-stage')) {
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

      if (drag.moved) {
        setOverrides(prev => ({
          ...prev,
          [drag.id]: {
            x: Math.max(20, Math.round(drag.origX + dx)),
            y: Math.max(20, Math.round(drag.origY + dy))
          }
        }))
      }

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
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current

      if (drag.moved) {
        suppressNextClickRef.current = true
      } else {
        const hit = mission.assignments.find(item => item.id === drag.id) ?? null

        suppressNextClickRef.current = true
        selectAssignment(hit, 'overview')
      }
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

  // Minimap click/drag pans the main canvas smoothly to the clicked world coordinate
  const panFromMinimap = (clientX: number, clientY: number) => {
    const svg = minimapRef.current

    if (!svg) return
    const rect = svg.getBoundingClientRect()

    if (rect.width <= 0 || rect.height <= 0) return

    const worldX = ((clientX - rect.left) / rect.width) * stageBounds.width
    const worldY = ((clientY - rect.top) / rect.height) * stageBounds.height

    setPan({
      x: viewportSize.width / 2 - worldX * zoom,
      y: viewportSize.height / 2 - worldY * zoom
    })
  }

  const handleMinimapPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.stopPropagation()
    minimapDragRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    panFromMinimap(event.clientX, event.clientY)
  }

  const handleMinimapPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!minimapDragRef.current) return
    panFromMinimap(event.clientX, event.clientY)
  }

  const handleMinimapPointerUp = () => {
    minimapDragRef.current = false
  }

  async function runInspectorCommand(body: object, successText: string): Promise<boolean> {
    setInspectorFeedback(null)
    const result = await submitMissionCommand(body)

    if (result.ok) {
      setInspectorFeedback({ tone: 'ok', text: successText })
      emitMcToast(successText, 'ok')
      setActionNote('')
      setShowSubmitForm(false)
      setArtifactSummary('')

      return true
    }

    const errorText = result.error ?? 'Could not apply change.'

    setInspectorFeedback({ tone: 'error', text: errorText })
    emitMcToast(errorText, 'bad')

    return false
  }

  async function approveFromInspector(action: ExtendedMissionAction) {
    if (onApproveAction) {
      const error = await onApproveAction(action)

      setInspectorFeedback(
        error
          ? { tone: 'error', text: error }
          : { tone: 'ok', text: `Approved: ${action.title}` }
      )

      return
    }

    if (localApprovingId) return
    setLocalApprovingId(action.id)

    try {
      const result = await decideAction({
        command: 'approve',
        missionId: action.mission_id,
        actionId: action.id,
        title: action.title,
        checklist: action.checklist ?? []
      })

      if (!result.ok) {
        const msg = result.error ?? 'The approval did not go through.'

        setInspectorFeedback({ tone: 'error', text: msg })
        emitMcToast(msg, 'bad')
      } else {
        const msg = `Approved: ${action.title}`

        setInspectorFeedback({ tone: 'ok', text: msg })
        emitMcToast(msg, 'ok')
      }
    } finally {
      setLocalApprovingId(null)
    }
  }

  const activeApprovingId = approvingActionId ?? localApprovingId
  const activeStep = selectedAssignment
  const activeSubMeta = activeStep ? subMetaById[activeStep.id] : null
  const attemptForSelected = activeSubMeta?.attempt ?? null
  const blockReasonForSelected = activeStep ? getLatestBlockReason(mission, activeStep.id) : null

  const canAccept = (step: MissionAssignment) =>
    step.status === 'submitted' && mission.lifecycle === 'active'

  const canReturn = (step: MissionAssignment) =>
    step.status === 'submitted' && step.executionMode !== 'external_receipt'

  const canReassign = (step: MissionAssignment) =>
    mission.lifecycle === 'active' &&
    step.executionMode !== 'external_receipt' &&
    ['waiting', 'ready', 'returned', 'blocked'].includes(step.status)

  const canStart = (step: MissionAssignment) =>
    mission.lifecycle === 'active' &&
    step.executionMode !== 'external_receipt' &&
    ['ready', 'returned'].includes(step.status)

  const canSubmit = (step: MissionAssignment) =>
    mission.lifecycle === 'active' &&
    step.executionMode !== 'external_receipt' &&
    ['ready', 'in_progress', 'returned', 'waiting_owner'].includes(step.status)

  const canBlock = (step: MissionAssignment) =>
    mission.lifecycle === 'active' &&
    step.executionMode !== 'external_receipt' &&
    ['ready', 'in_progress', 'waiting_owner', 'submitted'].includes(step.status)

  const canRetry = (step: MissionAssignment) =>
    step.status === 'blocked' && step.executionMode === 'worker'

  const canPauseMission =
    mission.lifecycle === 'active' && mission.status !== 'completed' && mission.status !== 'canceled'

  const canResumeMission = mission.lifecycle === 'paused'
  const canCancelMission = mission.lifecycle !== 'canceled' && mission.status !== 'completed'

  const renderInspectorBody = (step: MissionAssignment, compact = false) => {
    const subMeta = subMetaById[step.id]
    const attempt = subMeta?.attempt ?? null
    const blockReason = getLatestBlockReason(mission, step.id)

    return (
      <>
        <div className='mc-n8n-inspector-tabs' role='tablist' aria-label='Inspector sections'>
          {(['overview', 'controls', 'memory', 'consults'] as const).map(tab => {
            const count =
              tab === 'memory'
                ? subMeta?.memCount ?? 0
                : tab === 'consults'
                  ? subMeta?.consultCount ?? 0
                  : 0

            return (
              <button
                key={tab}
                type='button'
                role='tab'
                aria-selected={inspectorTab === tab}
                className={`mc-n8n-inspector-tab${inspectorTab === tab ? ' is-active' : ''}`}
                onClick={() => setInspectorTab(tab)}
              >
                {tab === 'overview'
                  ? 'Overview'
                  : tab === 'controls'
                    ? 'Controls'
                    : tab === 'memory'
                      ? 'Memory'
                      : 'Consults'}
                {count > 0 && <small>{count}</small>}
              </button>
            )
          })}
        </div>

        <div className={compact ? 'mc-n8n-mobile-body' : 'mc-n8n-inspector-body'}>
          {inspectorTab === 'overview' && (
            <>
              <dl className='mc-n8n-dl'>
                <div>
                  <dt>Status</dt>
                  <dd>{statusLabel(step.status)}</dd>
                </div>
                <div>
                  <dt>Assignee</dt>
                  <dd>
                    {missionAssignees.find(a => a.id === step.assignee)?.name ?? step.assignee}
                  </dd>
                </div>
                <div>
                  <dt>Execution</dt>
                  <dd>{step.executionMode.replaceAll('_', ' ')}</dd>
                </div>
                <div>
                  <dt>Model served</dt>
                  <dd>{attempt?.modelServed || 'Pending run'}</dd>
                </div>
                <div>
                  <dt>Tokens</dt>
                  <dd>{subMeta?.tokens || '—'}</dd>
                </div>
                <div>
                  <dt>Due</dt>
                  <dd>{step.dueAt ? formatStamp(step.dueAt) : 'Not set'}</dd>
                </div>
                <div>
                  <dt>Version</dt>
                  <dd>v{step.version}</dd>
                </div>
                <div>
                  <dt>Handoffs</dt>
                  <dd>{step.handoffTo.length || step.dependsOn.length ? `${step.dependsOn.length} in / ${step.handoffTo.length} out` : 'Standalone'}</dd>
                </div>
              </dl>

              {(blockReason || attempt?.errorCode) && (
                <div className='mc-n8n-control-box'>
                  <strong className='mc-n8n-box-title is-bad'>Latest issue</strong>
                  <p className='mc-v2-note'>
                    {[formatErrorCode(attempt?.errorCode), blockReason].filter(Boolean).join(': ')}
                  </p>
                </div>
              )}

              <div className='mc-n8n-control-box'>
                <strong className='mc-n8n-box-title'>Instructions</strong>
                <p className='mc-v2-note'>{step.instructions}</p>
                {step.artifact && (
                  <>
                    <strong className='mc-n8n-box-title'>Artifact ({step.artifact.kind})</strong>
                    <p className='mc-v2-note'>{step.artifact.summary}</p>
                  </>
                )}
              </div>

              {pendingMissionActions.length > 0 && (
                <div className='mc-n8n-control-box'>
                  <strong className='mc-n8n-box-title'>Staged actions awaiting approval</strong>
                  {pendingMissionActions.map(action => (
                    <div key={action.id} className='mc-n8n-staged-row'>
                      <span className='mc-v2-note'>{action.title}</span>
                      <button
                        type='button'
                        className='mc-v2-btn is-sm is-primary'
                        disabled={Boolean(activeApprovingId)}
                        onClick={() => void approveFromInspector(action)}
                      >
                        {activeApprovingId === action.id ? 'Approving...' : 'Approve'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {inspectorTab === 'controls' && (
            <div className='mc-n8n-control-box'>
              <strong className='mc-n8n-box-title'>Owner &amp; manual controls</strong>
              <p className='mc-v2-note'>
                Operate steps manually even when the Hermes VPS is asleep.
              </p>

              <label>
                Note (required for Return, Block, or Reassign)
                <textarea
                  rows={2}
                  value={actionNote}
                  onChange={event => setActionNote(event.target.value)}
                  placeholder='Add context, feedback, or block reason'
                  maxLength={3000}
                />
              </label>

              <div className='mc-n8n-control-row'>
                {canStart(step) && (
                  <button
                    type='button'
                    className='mc-v2-btn is-sm'
                    disabled={busy}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'start',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          ...(actionNote.trim() ? { note: actionNote.trim() } : {})
                        },
                        'Step started.'
                      )
                    }
                  >
                    <Play size={12} aria-hidden='true' />
                    Start
                  </button>
                )}

                {canSubmit(step) && (
                  <button
                    type='button'
                    className='mc-v2-btn is-sm is-primary'
                    disabled={busy}
                    onClick={() => setShowSubmitForm(prev => !prev)}
                  >
                    <Send size={12} aria-hidden='true' />
                    Submit handoff
                  </button>
                )}

                {canAccept(step) && (
                  <button
                    type='button'
                    className='mc-v2-btn is-sm is-primary'
                    disabled={busy}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'accept',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          ...(actionNote.trim() ? { note: actionNote.trim() } : {})
                        },
                        'Step accepted.'
                      )
                    }
                  >
                    {pendingCommand?.action === 'accept' && pendingCommand.assignmentId === step.id
                      ? 'Accepting...'
                      : 'Accept'}
                  </button>
                )}

                {canReturn(step) && (
                  <button
                    type='button'
                    className='mc-v2-btn is-sm'
                    disabled={busy || !actionNote.trim()}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'return',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          note: actionNote.trim()
                        },
                        'Step returned with feedback.'
                      )
                    }
                  >
                    Return
                  </button>
                )}

                {canBlock(step) && (
                  <button
                    type='button'
                    className='mc-v2-btn is-sm is-danger'
                    disabled={busy || !actionNote.trim()}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'block',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          note: actionNote.trim()
                        },
                        'Step marked blocked.'
                      )
                    }
                  >
                    Block
                  </button>
                )}

                {canRetry(step) && (
                  <button
                    type='button'
                    className='mc-v2-btn is-sm is-primary'
                    disabled={busy}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'retry',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          note:
                            actionNote.trim() ||
                            (blockReason
                              ? `Retried from canvas after: ${blockReason}`.slice(0, 3000)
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

              {showSubmitForm && canSubmit(step) && (
                <div className='mc-n8n-submit-box'>
                  <label>
                    Artifact kind
                    <select
                      value={artifactKind}
                      onChange={event =>
                        setArtifactKind(event.target.value as Exclude<MissionArtifact['kind'], 'receipt'>)
                      }
                    >
                      <option value='note'>Note</option>
                      <option value='document'>Document</option>
                      <option value='record'>Record</option>
                      <option value='link'>HTTPS link</option>
                    </select>
                  </label>
                  <label>
                    Reference
                    <input
                      type='text'
                      value={artifactRef}
                      onChange={event => setArtifactRef(event.target.value)}
                      placeholder={artifactKind === 'link' ? 'https://...' : 'step:key or doc ID'}
                      maxLength={500}
                    />
                  </label>
                  <label>
                    Summary
                    <textarea
                      rows={3}
                      value={artifactSummary}
                      onChange={event => setArtifactSummary(event.target.value)}
                      placeholder='Summarize what was completed for the next step'
                      maxLength={16000}
                    />
                  </label>
                  <button
                    type='button'
                    className='mc-v2-btn is-sm is-primary'
                    disabled={busy || !artifactRef.trim() || !artifactSummary.trim()}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'submit',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          artifact: {
                            kind: artifactKind,
                            reference: artifactRef.trim(),
                            summary: artifactSummary.trim()
                          },
                          ...(actionNote.trim() ? { note: actionNote.trim() } : {})
                        },
                        'Handoff submitted.'
                      )
                    }
                  >
                    Confirm handoff
                  </button>
                </div>
              )}

              {canReassign(step) ? (
                <>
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
                    disabled={busy || !reassignTo || !actionNote.trim() || reassignTo === step.assignee}
                    onClick={() =>
                      void runInspectorCommand(
                        {
                          action: 'reassign',
                          missionId: mission.id,
                          assignmentId: step.id,
                          expectedVersion: step.version,
                          assignee: reassignTo,
                          note: actionNote.trim()
                        },
                        'Step reassigned.'
                      )
                    }
                  >
                    Reassign step
                  </button>
                </>
              ) : (
                <p className='mc-v2-note'>
                  Reassign is locked for {step.executionMode.replaceAll('_', ' ')} or active-run steps.
                </p>
              )}

              {inspectorFeedback && (
                <p
                  className='mc-v2-note'
                  role='status'
                  data-tone={inspectorFeedback.tone}
                >
                  {inspectorFeedback.text}
                </p>
              )}
            </div>
          )}

          {inspectorTab === 'memory' && (
            <ProposedMemories
              assignmentId={step.id}
              memories={memories}
              onChanged={onMemoriesChanged}
            />
          )}

          {inspectorTab === 'consults' && (
            <ConsultThread
              assignmentId={step.id}
              consults={consults}
              onChanged={onConsultsChanged}
            />
          )}
        </div>
      </>
    )
  }

  const miniViewX = Math.max(0, Math.min(stageBounds.width, -pan.x / zoom))
  const miniViewY = Math.max(0, Math.min(stageBounds.height, -pan.y / zoom))
  const miniViewW = Math.min(stageBounds.width - miniViewX, viewportSize.width / zoom)
  const miniViewH = Math.min(stageBounds.height - miniViewY, viewportSize.height / zoom)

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
                  : mission.status === 'needs_review' || mission.status === 'paused'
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
          {canPauseMission && (
            <button
              type='button'
              className='mc-v2-btn is-sm'
              disabled={busy}
              onClick={() =>
                void runInspectorCommand(
                  { action: 'pause', missionId: mission.id, expectedVersion: mission.version },
                  'Mission paused.'
                )
              }
            >
              <Pause size={12} aria-hidden='true' />
              Pause
            </button>
          )}
          {canResumeMission && (
            <button
              type='button'
              className='mc-v2-btn is-sm is-primary'
              disabled={busy}
              onClick={() =>
                void runInspectorCommand(
                  { action: 'resume', missionId: mission.id, expectedVersion: mission.version },
                  'Mission resumed.'
                )
              }
            >
              <Play size={12} aria-hidden='true' />
              Resume
            </button>
          )}
          {canCancelMission && (
            <button
              type='button'
              className='mc-v2-btn is-sm'
              disabled={busy}
              onClick={() => setCancelDialogOpen(true)}
            >
              <Square size={11} aria-hidden='true' />
              Cancel
            </button>
          )}

          <button
            type='button'
            className={`mc-v2-btn is-sm${showReplay ? ' is-primary' : ''}`}
            onClick={() => {
              setShowTrace(false)
              setShowReplay(prev => {
                const next = !prev

                if (!next) setReplayPlaying(false)

                return next
              })
            }}
          >
            <History size={13} aria-hidden='true' />
            Replay
          </button>

          <button
            type='button'
            className={`mc-v2-btn is-sm${showTrace ? ' is-primary' : ''}`}
            onClick={() => {
              setReplayPlaying(false)
              setShowTrace(prev => !prev)
            }}
          >
            <Activity size={13} aria-hidden='true' />
            {showTrace ? 'Show Canvas' : 'Trace'}
          </button>

          {!showTrace && !isMobile && (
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
              <button
                type='button'
                className='mc-v2-btn is-sm'
                aria-label='Reset layout'
                onClick={resetCanvas}
              >
                <RotateCcw size={13} aria-hidden='true' />
                Reset
              </button>
            </>
          )}
        </div>
      </div>

      {/* Time-Machine Audit Replay Toolbar */}
      {showReplay && !showTrace && replaySteps.length > 0 && (
        <div className='mc-n8n-replay-bar' role='region' aria-label='Audit timeline replay'>
          <div className='mc-n8n-replay-controls'>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              aria-label='Reset replay'
              onClick={() => {
                setReplayPlaying(false)
                setReplayIndex(0)
              }}
            >
              <SkipBack size={12} aria-hidden='true' />
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              aria-label='Previous event'
              disabled={safeReplayIndex <= 0}
              onClick={() => {
                setReplayPlaying(false)
                setReplayIndex(i => Math.max(0, i - 1))
              }}
            >
              <ChevronLeft size={13} aria-hidden='true' />
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm is-primary'
              aria-label={replayPlaying ? 'Pause replay' : 'Play replay'}
              onClick={() => {
                if (safeReplayIndex >= replaySteps.length - 1) setReplayIndex(0)
                setReplayPlaying(p => !p)
              }}
            >
              {replayPlaying ? <Pause size={12} aria-hidden='true' /> : <Play size={12} aria-hidden='true' />}
              {replayPlaying ? 'Pause' : 'Play'}
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              aria-label='Next event'
              disabled={safeReplayIndex >= replaySteps.length - 1}
              onClick={() => {
                setReplayPlaying(false)
                setReplayIndex(i => Math.min(replaySteps.length - 1, i + 1))
              }}
            >
              <ChevronRight size={13} aria-hidden='true' />
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              aria-label='Skip to end'
              onClick={() => {
                setReplayPlaying(false)
                setReplayIndex(replaySteps.length - 1)
              }}
            >
              <SkipForward size={12} aria-hidden='true' />
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              aria-label='Toggle replay speed'
              onClick={() => setReplaySpeed(s => (s === 1 ? 1.5 : 1))}
            >
              {replaySpeed}x
            </button>
          </div>

          <input
            type='range'
            className='mc-n8n-replay-scrubber'
            min={0}
            max={Math.max(0, replaySteps.length - 1)}
            value={safeReplayIndex}
            aria-label='Replay event position'
            onChange={event => {
              setReplayPlaying(false)
              setReplayIndex(Number(event.target.value))
            }}
          />

          {currentReplay && (
            <div className='mc-n8n-replay-caption' role='status'>
              <span className='mc-v2-pill'>
                {safeReplayIndex + 1} / {replaySteps.length}
              </span>
              <strong>{currentReplay.action}</strong>
              <span>{currentReplay.title}</span>
              <small>
                {currentReplay.actor} · {formatStamp(currentReplay.createdAt, true)}
              </small>
              {currentReplay.note && <small className='mc-n8n-replay-note'>— {currentReplay.note}</small>}
            </div>
          )}
        </div>
      )}

      {showTrace ? (
        <div className='mc-n8n-trace-wrap'>
          <MissionTraceWaterfall mission={mission} />
        </div>
      ) : isMobile ? (
        <div className='mc-n8n-mobile-list' role='list' aria-label='Mission workflow steps'>
          {mission.assignments.map((step, index) => {
            const expanded = selectedId === step.id
            const subMeta = subMetaById[step.id]

            return (
              <div key={step.id} className='mc-n8n-mobile-item' role='listitem'>
                <div className='mc-n8n-mobile-card' data-status={step.status} data-expanded={expanded ? 'true' : undefined}>
                  <button
                    type='button'
                    className='mc-n8n-mobile-head'
                    aria-expanded={expanded}
                    onClick={() => selectAssignment(expanded ? null : step, 'overview')}
                  >
                    <div className='mc-n8n-mobile-title-row'>
                      <span className='mc-n8n-node-dept'>
                        {index + 1}. {step.department}
                      </span>
                      <span className='mc-v2-pill' data-tone={statusTone(step.status)}>
                        {statusLabel(step.status)}
                      </span>
                    </div>
                    <strong>{step.title}</strong>
                    <div className='mc-n8n-mobile-meta'>
                      <span className='mc-n8n-node-agent'>
                        <AgentAvatar id={step.assignee} size={20} />
                        {missionAssignees.find(a => a.id === step.assignee)?.name ?? step.assignee}
                      </span>
                      <ChevronDown className={`mc-n8n-chevron${expanded ? ' is-open' : ''}`} size={16} aria-hidden='true' />
                    </div>
                    {subMeta?.hasSubs && (
                      <div className='mc-n8n-subnodes'>
                        {subMeta.attempt?.modelServed && (
                          <span className='mc-n8n-subchip'>
                            <Cpu size={10} aria-hidden='true' />
                            {subMeta.attempt.modelServed}
                            {subMeta.tokens ? ` · ${subMeta.tokens}` : ''}
                          </span>
                        )}
                        {subMeta.memCount > 0 && (
                          <span className='mc-n8n-subchip' data-tone='warn'>
                            <Brain size={10} aria-hidden='true' />
                            {subMeta.memCount} mem
                          </span>
                        )}
                        {subMeta.consultCount > 0 && (
                          <span className='mc-n8n-subchip' data-tone='warn'>
                            <MessagesSquare size={10} aria-hidden='true' />
                            {subMeta.consultCount} consult
                          </span>
                        )}
                      </div>
                    )}
                  </button>

                  {expanded && renderInspectorBody(step, true)}
                </div>

                {index < mission.assignments.length - 1 && (
                  <div className='mc-n8n-mobile-arrow' aria-hidden='true'>
                    <ArrowDown size={16} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className={`mc-n8n-shell${selectedAssignment ? ' has-inspector' : ''}`}>
          <div className='mc-n8n-canvas-pane'>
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
                    const fromNode = mission.assignments.find(a => a.id === edge.fromId)
                    const toNode = mission.assignments.find(a => a.id === edge.toId)

                    const isReplayEdge = Boolean(currentReplay && currentReplay.edgeId === edge.id)

                    const isActiveFlow =
                      isReplayEdge ||
                      fromNode?.status === 'in_progress' ||
                      toNode?.status === 'in_progress' ||
                      toNode?.status === 'submitted'

                    const isDoneEdge =
                      fromNode?.status === 'accepted' && edge.kind === 'handoff' && !isActiveFlow

                    const className =
                      edge.kind === 'coral'
                        ? `mc-n8n-edge is-coral${!reducedMotion && isActiveFlow ? ' is-animated' : ''}`
                        : edge.kind === 'consult'
                          ? 'mc-n8n-edge is-consult'
                          : isReplayEdge
                            ? 'mc-n8n-edge is-replay'
                            : isActiveFlow
                              ? `mc-n8n-edge is-flow${reducedMotion ? '' : ' is-animated'}`
                              : isDoneEdge
                                ? 'mc-n8n-edge is-done'
                                : 'mc-n8n-edge'

                    return (
                      <g key={edge.id}>
                        <path d={d} className={className} />
                        {isReplayEdge && !reducedMotion && (
                          <circle r='5' className='mc-n8n-comet'>
                            <animateMotion
                              dur={`${Math.max(0.8, 1.35 / replaySpeed).toFixed(2)}s`}
                              repeatCount={replayPlaying ? 'indefinite' : '1'}
                              fill='freeze'
                              path={d}
                            />
                          </circle>
                        )}
                      </g>
                    )
                  })}
                </svg>

                {mission.assignments.map(assignment => {
                  const pos = positions[assignment.id] ?? { x: PAD_X, y: PAD_Y }
                  const subMeta = subMetaById[assignment.id]
                  const assigneeMeta = missionAssignees.find(a => a.id === assignment.assignee)
                  const selected = selectedId === assignment.id
                  const isReplayNode = Boolean(currentReplay && currentReplay.assignmentId === assignment.id)
                  const hasIn = incomingNodeIds.has(assignment.id)
                  const hasOut = outgoingNodeIds.has(assignment.id)

                  return (
                    <div
                      key={assignment.id}
                      ref={el => {
                        if (el) nodeElsRef.current.set(assignment.id, el)
                        else nodeElsRef.current.delete(assignment.id)
                      }}
                      data-node-id={assignment.id}
                      className={`mc-n8n-node-group${isReplayNode ? ' is-replay-active' : ''}`}
                      style={{ left: pos.x, top: pos.y }}
                    >
                      <button
                        type='button'
                        className={`mc-n8n-node${selected ? ' is-selected' : ''}`}
                        data-status={assignment.status}
                        onPointerDown={event => startNodeDrag(event, assignment)}
                        onClick={() => {
                          if (suppressNextClickRef.current) {
                            suppressNextClickRef.current = false

                            return
                          }

                          selectAssignment(assignment, 'overview')
                        }}
                      >
                        {hasIn && <span className='mc-n8n-port is-in' aria-hidden='true' />}
                        {hasOut && <span className='mc-n8n-port is-out' aria-hidden='true' />}

                        <div className='mc-n8n-node-head'>
                          <span className='mc-n8n-node-dept'>{assignment.department}</span>
                          <span className='mc-v2-pill' data-tone={statusTone(assignment.status)}>
                            {statusLabel(assignment.status)}
                          </span>
                        </div>

                        <strong className='mc-n8n-node-title'>{assignment.title}</strong>

                        <div className='mc-n8n-node-agent'>
                          <AgentAvatar id={assignment.assignee} size={22} />
                          <span>{assigneeMeta?.name ?? assignment.assignee}</span>
                        </div>
                      </button>

                      {/* n8n Bottom-Port Sub-Nodes */}
                      {subMeta?.hasSubs && (
                        <div className='mc-n8n-subnode-dock'>
                          <span className='mc-n8n-subnode-stem' aria-hidden='true' />
                          <div className='mc-n8n-subnodes'>
                            {(subMeta.attempt?.modelServed || subMeta.tokens) && (
                              <button
                                type='button'
                                className='mc-n8n-subchip'
                                onClick={() => selectAssignment(assignment, 'overview')}
                              >
                                <Cpu size={10} aria-hidden='true' />
                                {subMeta.attempt?.modelServed ?? 'model'}
                                {subMeta.tokens ? ` · ${subMeta.tokens}` : ''}
                              </button>
                            )}
                            {subMeta.memCount > 0 && (
                              <button
                                type='button'
                                className='mc-n8n-subchip'
                                data-tone='warn'
                                onClick={() => selectAssignment(assignment, 'memory')}
                              >
                                <Brain size={10} aria-hidden='true' />
                                {subMeta.memCount} mem
                              </button>
                            )}
                            {subMeta.consultCount > 0 && (
                              <button
                                type='button'
                                className='mc-n8n-subchip'
                                data-tone='warn'
                                onClick={() => selectAssignment(assignment, 'consults')}
                              >
                                <MessagesSquare size={10} aria-hidden='true' />
                                {subMeta.consultCount} consult
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className='mc-n8n-legend' aria-hidden='true'>
              <span className='mc-n8n-legend-item'>
                <span className='mc-n8n-legend-line' />
                Active hand-off
              </span>
              <span className='mc-n8n-legend-item'>
                <span className='mc-n8n-legend-line is-ok' />
                Completed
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

            <div className='mc-n8n-minimap' aria-label='Interactive workflow minimap'>
              <svg
                ref={minimapRef}
                className='mc-n8n-minimap-svg'
                viewBox={`0 0 ${stageBounds.width} ${stageBounds.height}`}
                preserveAspectRatio='xMidYMid meet'
                onPointerDown={handleMinimapPointerDown}
                onPointerMove={handleMinimapPointerMove}
                onPointerUp={handleMinimapPointerUp}
                onPointerCancel={handleMinimapPointerUp}
              >
                {edges.map(edge => {
                  const from = positions[edge.fromId]
                  const to = positions[edge.toId]

                  if (!from || !to) return null

                  return (
                    <path
                      key={`mini-e-${edge.id}`}
                      d={bezierPath(from, to)}
                      className='mc-n8n-mini-edge'
                      data-kind={edge.kind}
                    />
                  )
                })}

                {mission.assignments.map(assignment => {
                  const pos = positions[assignment.id] ?? { x: PAD_X, y: PAD_Y }
                  const h = nodeHeights[assignment.id] ?? NODE_H_FALLBACK

                  return (
                    <rect
                      key={`mini-${assignment.id}`}
                      x={pos.x}
                      y={pos.y}
                      width={NODE_W}
                      height={h}
                      rx={22}
                      className='mc-n8n-mini-node'
                      data-status={assignment.status}
                    />
                  )
                })}

                <rect
                  x={miniViewX}
                  y={miniViewY}
                  width={Math.max(40, miniViewW)}
                  height={Math.max(30, miniViewH)}
                  rx={16}
                  className='mc-n8n-mini-view'
                />
              </svg>
            </div>
          </div>

          {selectedAssignment && (
            <aside className='mc-n8n-inspector' aria-label='Node inspector'>
              <div className='mc-n8n-inspector-head'>
                <div className='mc-n8n-inspector-title'>
                  <span className='mc-v2-eyebrow'>{selectedAssignment.department}</span>
                  <h3>{selectedAssignment.title}</h3>
                  <small className='mc-v2-note'>
                    {statusLabel(selectedAssignment.status)}
                    {attemptForSelected?.modelServed ? ` · ${attemptForSelected.modelServed}` : ''}
                    {blockReasonForSelected ? ' · issue logged' : ''}
                  </small>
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

              {renderInspectorBody(selectedAssignment, false)}
            </aside>
          )}
        </div>
      )}

      <McModal
        open={cancelDialogOpen}
        title='Cancel mission'
        eyebrow='Confirm action'
        size='sm'
        onClose={() => {
          setCancelDialogOpen(false)
          setCancelNote('')
        }}
      >
        <p className='mc-v2-note'>
          Provide a short reason. Canceling stops active dispatch and keeps the audit history intact.
        </p>
        <div className='mc-n8n-control-box'>
          <label>
            Reason for canceling
            <textarea
              rows={3}
              value={cancelNote}
              onChange={event => setCancelNote(event.target.value)}
              placeholder='Why is this mission being canceled?'
              maxLength={3000}
            />
          </label>
        </div>
        <div className='mc-n8n-control-row mc-n8n-modal-actions'>
          <button
            type='button'
            className='mc-v2-btn is-sm'
            disabled={busy}
            onClick={() => {
              setCancelDialogOpen(false)
              setCancelNote('')
            }}
          >
            Keep running
          </button>
          <button
            type='button'
            className='mc-v2-btn is-sm is-danger'
            disabled={busy || !cancelNote.trim()}
            onClick={() => {
              if (!cancelNote.trim()) return

              void runInspectorCommand(
                {
                  action: 'cancel',
                  missionId: mission.id,
                  expectedVersion: mission.version,
                  note: cancelNote.trim()
                },
                'Mission canceled.'
              ).then(ok => {
                if (!ok) return
                setCancelDialogOpen(false)
                setCancelNote('')
              })
            }}
          >
            Cancel mission
          </button>
        </div>
      </McModal>
    </div>
  )
}
