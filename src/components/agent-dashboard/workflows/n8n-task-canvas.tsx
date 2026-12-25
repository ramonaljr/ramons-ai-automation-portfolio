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
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  XCircle
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { placeStates, type HandOff, type Place, type PlaceState } from '@/lib/agent-run'

import { STAGE1_RUNS, TASK_RUNS, getTaskById, getTasksByDept, stripPlaceholder } from '../data'
import { useDashboard } from '../store'
import type { TaskRun, TaskStartMode } from '../types'
import { BadgePill, RunIcon, SubNodeIcon } from '../ui'

const NODE_W = 184
const NODE_H = 88
const COL_GAP = 60
const COL_STEP = NODE_W + COL_GAP
const PAD_X = 48
const NODE_Y = 128
const SUB_TOP = 264
const SUB_CHIP_W = 70
const SUB_CHIP_GAP = 6
const FRAME_TOP = 28
const FRAME_H = 330
const LOOP_Y = 398
const WORLD_H = 448

const MIN_MANUAL_ZOOM = 0.7
const MAX_MANUAL_ZOOM = 1.3
const ZOOM_STEP = 0.1
const DEFAULT_ZOOM = 0.85

type Point = { x: number; y: number }

type NodePos = {
  place: Place
  index: number
  x: number
  y: number
  cx: number
  cy: number
}

function kindLabel(kind: Place['kind']): string {
  if (kind === 'ai') return 'AI agent'
  if (kind === 'automation') return 'Fixed n8n automation'
  if (kind === 'person') return 'Owner approval'
  if (kind === 'app') return 'Output app'

  return 'Trigger'
}

function stepDurationMs(step: HandOff | undefined): number {
  if (!step) return 1200
  if (step.status === 'rejected') return 2200

  return 1350
}

function stepTimingLabel(steps: HandOff[], index: number): string {
  const step = steps[index]

  if (!step) return '1 item'
  if (step.at === undefined) return '1 item'

  const prev = index > 0 ? steps[index - 1]?.at : undefined
  const delta = prev === undefined ? step.at : Math.max(0, step.at - prev)

  return delta === 0 ? '0 s, 1 item' : `+${delta} s, 1 item`
}

function roundedPolylinePath(points: Point[], radius = 14): string {
  if (points.length === 0) return ''
  let d = `M ${points[0].x} ${points[0].y}`

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    const next = points[i + 1]
    const inLen = Math.hypot(curr.x - prev.x, curr.y - prev.y)
    const outLen = Math.hypot(next.x - curr.x, next.y - curr.y)
    const r = Math.min(radius, inLen / 2, outLen / 2)

    const p1x = curr.x - ((curr.x - prev.x) / inLen) * r
    const p1y = curr.y - ((curr.y - prev.y) / inLen) * r
    const p2x = curr.x + ((next.x - curr.x) / outLen) * r
    const p2y = curr.y + ((next.y - curr.y) / outLen) * r

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`
  }

  const last = points[points.length - 1]

  return `${d} L ${last.x} ${last.y}`
}

function forwardWirePath(from: NodePos, to: NodePos): string {
  if (to.index - from.index > 1) {
    const archY = Math.max(FRAME_TOP + 38, NODE_Y - 24)
    const sx = from.cx
    const sy = from.y
    const tx = to.cx
    const ty = to.y

    return roundedPolylinePath(
      [
        { x: sx, y: sy },
        { x: sx, y: archY },
        { x: tx, y: archY },
        { x: tx, y: ty }
      ],
      12
    )
  }

  const sx = from.x + NODE_W
  const sy = from.cy
  const tx = to.x
  const ty = to.cy
  const dx = Math.max(26, (tx - sx) / 2)

  return `M ${sx} ${sy} C ${sx + dx} ${sy} ${tx - dx} ${ty} ${tx} ${ty}`
}

function feedbackWirePath(from: NodePos, to: NodePos, laneY: number): { d: string; labelX: number; labelY: number } {
  const sx = from.x + NODE_W / 2
  const sy = from.y + NODE_H
  const laneLeftX = to.x - COL_GAP / 2
  const tx = to.x
  const ty = to.cy + 8

  const d = roundedPolylinePath(
    [
      { x: sx, y: sy },
      { x: sx, y: laneY },
      { x: laneLeftX, y: laneY },
      { x: laneLeftX, y: ty },
      { x: tx, y: ty }
    ],
    16
  )

  return {
    d,
    labelX: (sx + laneLeftX) / 2,
    labelY: laneY
  }
}

function subNodeWirePath(parentCx: number, parentBottomY: number, chipCx: number, chipTopY: number): string {
  const midY = (parentBottomY + chipTopY) / 2

  return `M ${parentCx} ${parentBottomY} C ${parentCx} ${midY} ${chipCx} ${midY} ${chipCx} ${chipTopY}`
}

function frameColors(tone: 'swarm' | 'checks' | 'approval') {
  if (tone === 'swarm') {
    return {
      bg: 'rgba(243, 248, 228, 0.72)',
      border: '#c7db94',
      title: '#364715',
      sub: '#5b6640'
    }
  }

  if (tone === 'approval') {
    return {
      bg: 'rgba(255, 247, 228, 0.78)',
      border: '#ebd296',
      title: '#6a4405',
      sub: '#806839'
    }
  }

  return {
    bg: 'rgba(247, 245, 240, 0.85)',
    border: '#d4d0c5',
    title: '#252523',
    sub: '#66645e'
  }
}

export function N8nTaskCanvas() {
  const { activeTaskId, taskStartMode } = useDashboard()

  const task = useMemo(
    () => getTaskById(activeTaskId ?? TASK_RUNS[0].id) ?? TASK_RUNS[0],
    [activeTaskId]
  )

  return <N8nTaskCanvasInner key={`${task.id}-${taskStartMode}`} task={task} taskStartMode={taskStartMode} />
}

function N8nTaskCanvasInner({ task, taskStartMode }: { task: TaskRun; taskStartMode: TaskStartMode }) {
  const {
    openSwarm,
    openTaskCanvas,
    approveTask,
    isApproved,
    goView,
    showToast
  } = useDashboard()

  const reduceMotion = useReducedMotion()

  const run = task.run
  const approved = isApproved(task.id)
  const lastIndex = run.steps.length - 1

  const waitingIndex = Math.max(
    0,
    run.steps.findIndex(step => step.status === 'waiting')
  )

  const initialStep = taskStartMode === 'waiting' ? (approved ? lastIndex : waitingIndex) : 0

  const [stepIndex, setStepIndex] = useState<number>(initialStep)
  const [playing, setPlaying] = useState<boolean>(taskStartMode === 'play')

  const [selectedPlaceId, setSelectedPlaceId] = useState<string>(
    run.steps[initialStep]?.to ?? run.places[0].id
  )

  const [selectedSubNodeId, setSelectedSubNodeId] = useState<string | null>(null)

  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM)
  const [speed, setSpeed] = useState<1 | 1.5>(1)
  const [isFitMode, setIsFitMode] = useState<boolean>(false)
  const [manualPan, setManualPan] = useState<Point>({ x: 16, y: 12 })
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 860, h: 480 })
  const [isDragging, setIsDragging] = useState<boolean>(false)
  const [followActive, setFollowActive] = useState<boolean>(true)

  const viewportRef = useRef<HTMLDivElement | null>(null)
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null)

  // Track canvas viewport dimensions for auto-centering, Fit zoom, and minimap
  useEffect(() => {
    const el = viewportRef.current

    if (!el) return

    const update = () => {
      const rect = el.getBoundingClientRect()

      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: rect.width, h: rect.height })
      }
    }

    update()

    const observer = new ResizeObserver(update)

    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  const currentStep = run.steps[stepIndex]
  const isAtWaiting = currentStep?.status === 'waiting' && !approved
  const isAtFinal = stepIndex === lastIndex
  const isAutoAdvancing = playing && !isAtFinal && !isAtWaiting && Boolean(currentStep)

  // Autoplay progression (stops at waiting step unless approved, stops at end)
  useEffect(() => {
    if (!isAutoAdvancing || !currentStep) return

    const timer = window.setTimeout(() => {
      const nextIndex = Math.min(lastIndex, stepIndex + 1)
      const nextStep = run.steps[nextIndex]

      setStepIndex(nextIndex)
      setSelectedPlaceId(nextStep?.to ?? run.places[0].id)
      setSelectedSubNodeId(null)
      setFollowActive(true)

      if (nextIndex >= lastIndex || (nextStep?.status === 'waiting' && !approved)) {
        setPlaying(false)
      }
    }, Math.round(stepDurationMs(currentStep) / speed))

    return () => window.clearTimeout(timer)
  }, [approved, currentStep, isAutoAdvancing, lastIndex, run.places, run.steps, speed, stepIndex])

  const positions = useMemo<NodePos[]>(() => {
    return run.places.map((place, index) => {
      const x = PAD_X + index * COL_STEP

      return {
        place,
        index,
        x,
        y: NODE_Y,
        cx: x + NODE_W / 2,
        cy: NODE_Y + NODE_H / 2
      }
    })
  }, [run.places])

  const posById = useMemo(() => {
    const map = new Map<string, NodePos>()

    for (const pos of positions) {
      map.set(pos.place.id, pos)
    }

    return map
  }, [positions])

  const worldW = useMemo(
    () => PAD_X * 2 + Math.max(0, run.places.length - 1) * COL_STEP + NODE_W,
    [run.places.length]
  )

  const states = useMemo<Partial<Record<string, PlaceState>>>(() => {
    return placeStates(run, stepIndex)
  }, [run, stepIndex])

  // Unique forward edges & rejected feedback edges derived from steps
  const forwardEdges = useMemo(() => {
    const seen = new Set<string>()
    const edges: { key: string; from: string; to: string; firstStep: number }[] = []

    run.steps.forEach((step, idx) => {
      const fromPos = posById.get(step.from)
      const toPos = posById.get(step.to)

      if (!fromPos || !toPos || toPos.index <= fromPos.index) return
      const key = `${step.from}->${step.to}`

      if (!seen.has(key)) {
        seen.add(key)
        edges.push({ key, from: step.from, to: step.to, firstStep: idx })
      }
    })

    return edges
  }, [posById, run.steps])

  const rejectedEdges = useMemo(() => {
    const byPair = new Map<string, { key: string; from: string; to: string; idx: number; count: number; note: string }>()

    run.steps.forEach((step, idx) => {
      if (step.status !== 'rejected') return
      const pairKey = `${step.from}->${step.to}`
      const existing = byPair.get(pairKey)

      if (existing) {
        existing.count += 1
        existing.idx = idx

        return
      }

      const failed = step.checks?.find(check => !check.ok)
      const pricePair = failed?.note?.match(/(\$[\d,]+).*?(\$[\d,]+)/)
      const rawNote = pricePair ? `${pricePair[1]} vs ${pricePair[2]}` : (failed?.note ?? 'fix requested')

      byPair.set(pairKey, {
        key: `back-${step.from}-${step.to}-${idx}`,
        from: step.from,
        to: step.to,
        idx,
        count: 1,
        note: rawNote
      })
    })

    return [...byPair.values()].map(edge => {
      const prefix = edge.count > 1 ? `Sent back (${edge.count}x): ` : 'Sent back: '
      const maxNoteLen = Math.max(12, 38 - prefix.length)
      const shortNote = edge.note.length > maxNoteLen ? `${edge.note.slice(0, maxNoteLen - 3)}...` : edge.note

      return {
        key: edge.key,
        from: edge.from,
        to: edge.to,
        idx: edge.idx,
        note: `${prefix}${shortNote}`
      }
    })
  }, [run.steps])

  // Clamp pan cleanly so the canvas stays easy to find
  const clampPan = useCallback(
    (nextX: number, nextY: number, scale: number): Point => {
      const scaledW = worldW * scale
      const scaledH = WORLD_H * scale
      const minX = scaledW <= viewportSize.w ? (viewportSize.w - scaledW) / 2 : viewportSize.w - scaledW - 36
      const maxX = scaledW <= viewportSize.w ? (viewportSize.w - scaledW) / 2 : 36
      const minY = scaledH <= viewportSize.h ? Math.max(12, (viewportSize.h - scaledH) / 2) : viewportSize.h - scaledH - 40
      const maxY = scaledH <= viewportSize.h ? Math.max(12, (viewportSize.h - scaledH) / 2) : 24

      return {
        x: Math.min(maxX, Math.max(minX, nextX)),
        y: Math.min(maxY, Math.max(minY, nextY))
      }
    },
    [viewportSize.h, viewportSize.w, worldW]
  )

  const effectivePan = useMemo<Point>(() => {
    if (followActive && !isFitMode) {
      const activePos = posById.get(currentStep?.to ?? run.places[0].id)

      if (activePos) {
        const targetX = viewportSize.w / 2 - activePos.cx * zoom
        const targetY = Math.max(10, (viewportSize.h - WORLD_H * zoom) / 2 - 8)

        return clampPan(targetX, targetY, zoom)
      }
    }

    return manualPan
  }, [clampPan, currentStep?.to, followActive, isFitMode, manualPan, posById, run.places, viewportSize.h, viewportSize.w, zoom])

  const handleStepTo = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(lastIndex, nextIdx))

    setPlaying(false)
    setStepIndex(clamped)
    setSelectedPlaceId(run.steps[clamped]?.to ?? run.places[0].id)
    setSelectedSubNodeId(null)
    setFollowActive(true)
  }

  const handleTogglePlay = () => {
    if (playing) {
      setPlaying(false)

      return
    }

    if (isAtFinal) {
      setStepIndex(0)
      setSelectedPlaceId(run.steps[0]?.to ?? run.places[0].id)
      setSelectedSubNodeId(null)
      setFollowActive(true)
      setPlaying(true)

      return
    }

    if (isAtWaiting) {
      showToast(`Review the check below and click "${run.approve}" to continue.`)

      return
    }

    setFollowActive(true)
    setPlaying(true)
  }

  const handlePlayAgain = () => {
    setStepIndex(0)
    setSelectedPlaceId(run.steps[0]?.to ?? run.places[0].id)
    setSelectedSubNodeId(null)
    setIsFitMode(false)
    setZoom(DEFAULT_ZOOM)
    setFollowActive(true)
    setPlaying(true)
  }

  const handleApprove = () => {
    approveTask(task.id)
    setPlaying(false)
    setStepIndex(lastIndex)
    setSelectedPlaceId(run.steps[lastIndex]?.to ?? run.places[run.places.length - 1].id)
    setSelectedSubNodeId(null)
    setFollowActive(true)

    const appName = run.places[run.places.length - 1]?.name ?? 'app'

    showToast(
      appName === 'Gmail'
        ? 'Approved in this sample. Reply saved as a draft in Gmail.'
        : `Approved in this sample. Added to ${appName.toLowerCase()}.`
    )
  }

  const handleZoomChange = (nextZoom: number) => {
    const clamped = Math.round(Math.max(MIN_MANUAL_ZOOM, Math.min(MAX_MANUAL_ZOOM, nextZoom)) * 100) / 100

    setIsFitMode(false)
    setZoom(clamped)
    setFollowActive(true)
  }

  const handleFitView = () => {
    const fitScale = Math.min(1, Math.max(0.4, (viewportSize.w - 36) / worldW))
    const rounded = Math.round(fitScale * 100) / 100

    setIsFitMode(true)
    setZoom(rounded)
    setFollowActive(false)
    setManualPan({
      x: (viewportSize.w - worldW * rounded) / 2,
      y: Math.max(12, (viewportSize.h - WORLD_H * rounded) / 2 - 10)
    })
  }

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement

    if (target.closest('button, [data-no-pan]')) return

    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: effectivePan.x,
      originY: effectivePan.y
    }
    setManualPan(effectivePan)
    setIsDragging(true)
    setFollowActive(false)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current

    if (!drag || drag.pointerId !== event.pointerId) return

    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY

    setManualPan(clampPan(drag.originX + dx, drag.originY + dy, zoom))
  }

  const onCanvasPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null
      setIsDragging(false)
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleMinimapClick = (event: ReactPointerEvent<SVGSVGElement>) => {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    const ratioX = (event.clientX - rect.left) / rect.width
    const worldTargetX = ratioX * worldW
    const targetPanX = viewportSize.w / 2 - worldTargetX * zoom

    setFollowActive(false)
    setManualPan(clampPan(targetPanX, effectivePan.y, zoom))
  }

  // Mouse-wheel zoom (with Ctrl/Meta) and smooth wheel pan on the canvas viewport
  useEffect(() => {
    const el = viewportRef.current

    if (!el) return

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const delta = event.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP

        setIsFitMode(false)
        setFollowActive(false)
        setZoom(prev => {
          const next = Math.round(Math.max(MIN_MANUAL_ZOOM, Math.min(MAX_MANUAL_ZOOM, prev + delta)) * 100) / 100

          return next
        })

        return
      }

      if (Math.abs(event.deltaX) > 0 || Math.abs(event.deltaY) > 0) {
        event.preventDefault()
        setFollowActive(false)
        setManualPan(prev => clampPan(prev.x - event.deltaX, prev.y - event.deltaY, zoom))
      }
    }

    el.addEventListener('wheel', onWheel, { passive: false })

    return () => el.removeEventListener('wheel', onWheel)
  }, [clampPan, zoom])

  const handleCanvasKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement

    if (target.closest('input, textarea, select')) return

    if (event.key === 'ArrowRight') {
      event.preventDefault()

      if (!isAtFinal && !isAtWaiting) {
        handleStepTo(stepIndex + 1)
      }
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()

      if (stepIndex > 0) {
        handleStepTo(stepIndex - 1)
      }
    } else if (event.key === ' ' && !target.closest('button')) {
      event.preventDefault()
      handleTogglePlay()
    }
  }

  const focusNodeInViewport = (placeId: string) => {
    const targetPos = posById.get(placeId)

    if (!targetPos) return

    const targetPanX = viewportSize.w / 2 - targetPos.cx * zoom

    setSelectedPlaceId(placeId)
    setSelectedSubNodeId(null)
    setFollowActive(false)
    setManualPan(clampPan(targetPanX, effectivePan.y, zoom))
  }

  const selectedPlace = run.places.find(place => place.id === selectedPlaceId) ?? run.places[0]
  const selectedPlaceSubNodes = task.subNodes[selectedPlace.id] ?? []
  const selectedNextStep = run.steps.find(step => step.from === selectedPlace.id)
  const selectedNextPlace = selectedNextStep ? run.places.find(place => place.id === selectedNextStep.to) : undefined
  const activeTimingText = stepTimingLabel(run.steps, stepIndex)
  const progressPct = Math.round(((stepIndex + 1) / run.steps.length) * 100)

  const miniW = 148
  const miniH = Math.max(46, Math.round((WORLD_H / worldW) * miniW) + 12)
  const miniScaleX = miniW / worldW
  const miniScaleY = miniH / WORLD_H
  const viewBoxLeft = Math.max(0, Math.min(worldW, -effectivePan.x / zoom))
  const viewBoxWidth = Math.min(worldW - viewBoxLeft, viewportSize.w / zoom)

  return (
    <div
      ref={wrapperRef}
      role="region"
      aria-label="Workflow task canvas"
      tabIndex={0}
      onKeyDown={handleCanvasKeyDown}
      className="flex min-w-0 flex-col gap-4 rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#252523]/40 focus-visible:ring-offset-2"
    >
      {/* Header + Breadcrumb + Quick Switcher + Replay Toolbar */}
      <section className="bfs-card min-w-0 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <nav aria-label="Workflow breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1.5 text-[0.84rem] text-[#66645e]">
            <button
              type="button"
              onClick={() => openSwarm(task.deptSlug)}
              className="rounded-full px-2 py-0.5 font-medium text-[#252523] hover:bg-[#f1f0eb]"
            >
              Workflows
            </button>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9e9b93]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => openSwarm(task.deptSlug)}
              className="rounded-full px-2 py-0.5 font-medium text-[#252523] hover:bg-[#f1f0eb]"
            >
              {run.department} Swarm
            </button>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#9e9b93]" aria-hidden="true" />
            <span className="truncate font-medium text-[#252523]">{task.title}</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <span className="bfs-tag px-3 py-1.5 text-[0.78rem]">Sample data</span>
            <button
              type="button"
              onClick={() => openSwarm(task.deptSlug)}
              className="bfs-sm"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to Swarm
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-[#e9e7e1] pt-3">
          <div className="min-w-0">
            <h1 className="text-[clamp(1.35rem,2.4vw,1.75rem)] leading-tight tracking-[-0.025em]">{task.title}</h1>
            <p className="mt-0.5 text-[0.88rem] text-[#66645e]">
              {task.customer} ({run.title.toLowerCase()})
            </p>
          </div>

          {/* Replay Toolbar */}
          <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Workflow replay controls">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#252523] px-4 text-[0.86rem] font-medium text-white transition-colors hover:bg-[#3d3c39]"
            >
              {playing ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-[#d0ee7e]" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-[#d0ee7e]" aria-hidden="true" />
                  {isAtFinal ? 'Replay' : 'Play'}
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleStepTo(stepIndex - 1)}
              disabled={stepIndex <= 0}
              className="bfs-sm disabled:pointer-events-none disabled:opacity-35"
              aria-label="Previous step"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back
            </button>
            <button
              type="button"
              onClick={() => handleStepTo(stepIndex + 1)}
              disabled={isAtFinal || isAtWaiting}
              className="bfs-sm disabled:pointer-events-none disabled:opacity-35"
            >
              Next step
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handlePlayAgain}
              className="bfs-sm"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Play again
            </button>
            <button
              type="button"
              onClick={() => goView('audit')}
              className="bfs-sm"
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              History
            </button>
            <div
              className="inline-flex items-center rounded-full border border-[#dcd9cf] bg-[#faf9f6] p-0.5"
              role="group"
              aria-label="Playback speed"
            >
              {([1, 1.5] as const).map(mult => (
                <button
                  key={mult}
                  type="button"
                  onClick={() => setSpeed(mult)}
                  aria-pressed={speed === mult}
                  className={`min-h-[30px] rounded-full px-2.5 text-[0.76rem] font-medium tabular-nums transition-colors ${
                    speed === mult
                      ? 'bg-[#d0ee7e] text-[#252523]'
                      : 'text-[#66645e] hover:text-[#252523]'
                  }`}
                >
                  {mult}x
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quick Task Switcher Pills (Current department + jump across all 5 departments) */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2" aria-label="Switch task workflow">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[0.76rem] font-medium text-[#66645e]">{run.department}:</span>
            {getTasksByDept(task.deptSlug).map(item => {
              const active = item.id === task.id
              const itemApproved = isApproved(item.id)
              const needsYou = !itemApproved && item.status === 'waiting'

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openTaskCanvas(item.id, 'play')}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[0.78rem] font-medium transition-colors ${
                    active
                      ? 'border-[#252523] bg-[#d0ee7e] text-[#252523]'
                      : 'border-[#e2dfd7] bg-[#faf9f6] text-[#4c4a44] hover:bg-[#f1f0eb]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      needsYou ? 'bg-[#e0a63a]' : 'bg-[#2c6b39]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{item.customer}</span>
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-[0.74rem] text-[#66645e]">Departments:</span>
            {STAGE1_RUNS.map(deptRun => {
              const deptPrimary = getTasksByDept(deptRun.slug).find(item => item.isPrimary) ?? getTasksByDept(deptRun.slug)[0]
              const isCurrentDept = deptRun.slug === task.deptSlug

              if (!deptPrimary) return null

              return (
                <button
                  key={deptRun.slug}
                  type="button"
                  onClick={() => openTaskCanvas(deptPrimary.id, 'play')}
                  className={`min-h-[28px] rounded-full border px-2.5 text-[0.74rem] font-medium transition-colors ${
                    isCurrentDept
                      ? 'border-[#252523] bg-[#252523] text-white'
                      : 'border-[#e2dfd7] bg-white text-[#66645e] hover:bg-[#f1f0eb] hover:text-[#252523]'
                  }`}
                >
                  {deptRun.department}
                </button>
              )
            })}
          </div>
        </div>
      </section>

      {/* Main Split: Canvas (Left) + Node Inspector (Right) */}
      <div className="grid min-w-0 grid-cols-1 gap-3.5 min-[1140px]:grid-cols-[minmax(0,1fr)_332px]">
        {/* DESKTOP & TABLET (> 800px): Horizontal Left-to-Right n8n Canvas */}
        <section
          aria-label="Horizontal n8n workflow canvas"
          className="hidden min-w-0 flex-col overflow-hidden rounded-[24px] border border-[#e3e0d8] bg-[#f1f0eb] shadow-[0_1px_2px_rgba(37,37,35,0.04)] min-[801px]:flex"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#e5e2da] bg-white/85 px-4 py-2.5 text-[0.8rem] text-[#66645e]">
            <span>Drag to pan, Ctrl+scroll to zoom, Space play/pause, Arrow keys step.</span>
            <span className="font-medium text-[#252523]">
              Step {stepIndex + 1} of {run.steps.length}
            </span>
          </div>

          <div
            ref={viewportRef}
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            onPointerCancel={onCanvasPointerUp}
            className={`relative h-[476px] w-full select-none overflow-hidden ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
            style={{
              backgroundColor: '#f1f0eb',
              backgroundImage: 'radial-gradient(#c9c6bc 1.15px, transparent 1.35px)',
              backgroundSize: '20px 20px',
              touchAction: 'none'
            }}
          >
            {/* Transformed World */}
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: worldW,
                height: WORLD_H,
                transformOrigin: '0 0',
                transform: `translate3d(${effectivePan.x}px, ${effectivePan.y}px, 0) scale(${zoom})`,
                transition: isDragging || reduceMotion ? 'none' : 'transform 380ms cubic-bezier(0.2, 0.8, 0.2, 1)'
              }}
            >
              {/* Soft Tokari Sticky-Note Group Frames */}
              {task.groupFrames.map(frame => {
                const framePositions = frame.placeIds
                  .map(id => posById.get(id))
                  .filter((pos): pos is NodePos => Boolean(pos))

                if (framePositions.length === 0) return null
                const minX = Math.min(...framePositions.map(pos => pos.x)) - 22
                const maxX = Math.max(...framePositions.map(pos => pos.x + NODE_W)) + 22
                const colors = frameColors(frame.tone)

                return (
                  <div
                    key={frame.id}
                    className="pointer-events-none absolute rounded-[22px] border border-dashed p-3.5"
                    style={{
                      left: minX,
                      top: FRAME_TOP,
                      width: maxX - minX,
                      height: FRAME_H,
                      backgroundColor: colors.bg,
                      borderColor: colors.border
                    }}
                  >
                    <div className="flex flex-col gap-0.5">
                      <b className="text-[0.86rem] leading-tight" style={{ color: colors.title }}>
                        {frame.title}
                      </b>
                      <span className="text-[0.74rem] leading-snug" style={{ color: colors.sub }}>
                        {frame.subtitle}
                      </span>
                    </div>
                  </div>
                )
              })}

              {/* SVG Wires Layer: main cubic beziers, dashed sub-node curves, coral feedback loop */}
              <svg
                width={worldW}
                height={WORLD_H}
                className="pointer-events-none absolute inset-0 overflow-visible"
                aria-hidden="true"
              >
                {/* Main horizontal bezier wires */}
                {forwardEdges.map(edge => {
                  const fromPos = posById.get(edge.from)
                  const toPos = posById.get(edge.to)

                  if (!fromPos || !toPos) return null
                  const d = forwardWirePath(fromPos, toPos)
                  const isActiveWire = currentStep?.from === edge.from && currentStep?.to === edge.to

                  const isPassed =
                    !isActiveWire &&
                    run.steps.slice(0, stepIndex).some(step => step.from === edge.from && step.to === edge.to)

                  return (
                    <g key={edge.key}>
                      <path
                        d={d}
                        fill="none"
                        stroke={isActiveWire ? '#252523' : isPassed ? '#252523' : '#cfccc4'}
                        strokeWidth={isActiveWire ? 3 : isPassed ? 2.4 : 2}
                        strokeLinecap="round"
                      />
                      {isActiveWire && !reduceMotion && (
                        <circle r="6" fill="#d0ee7e" stroke="#252523" strokeWidth="2.5">
                          <animateMotion dur="1.1s" repeatCount="indefinite" path={d} />
                        </circle>
                      )}
                      {isActiveWire && reduceMotion && (
                        <circle
                          cx={(fromPos.x + NODE_W + toPos.x) / 2}
                          cy={fromPos.cy}
                          r="6"
                          fill="#d0ee7e"
                          stroke="#252523"
                          strokeWidth="2.5"
                        />
                      )}
                    </g>
                  )
                })}

                {/* Dashed sub-node connectors hanging underneath AI Agent nodes */}
                {positions.map(pos => {
                  const subs = task.subNodes[pos.place.id] ?? []

                  if (subs.length === 0) return null
                  const nodeState = states[pos.place.id]
                  const lit = nodeState === 'active' || nodeState === 'done'
                  const totalW = subs.length * SUB_CHIP_W + (subs.length - 1) * SUB_CHIP_GAP
                  const startX = pos.cx - totalW / 2

                  return subs.map((sub, subIdx) => {
                    const chipCx = startX + subIdx * (SUB_CHIP_W + SUB_CHIP_GAP) + SUB_CHIP_W / 2
                    const d = subNodeWirePath(pos.cx, pos.y + NODE_H + 5, chipCx, SUB_TOP)

                    return (
                      <path
                        key={sub.id}
                        d={d}
                        fill="none"
                        stroke={lit ? '#7d9242' : '#c6c3ba'}
                        strokeWidth={lit ? 1.8 : 1.5}
                        strokeDasharray="4 4"
                      />
                    )
                  })
                })}

                {/* Coral feedback curve looping cleanly underneath */}
                {rejectedEdges.map(edge => {
                  const fromPos = posById.get(edge.from)
                  const toPos = posById.get(edge.to)

                  if (!fromPos || !toPos) return null
                  const { d, labelX, labelY } = feedbackWirePath(fromPos, toPos, LOOP_Y)
                  const isActiveBack = currentStep?.status === 'rejected' && currentStep.from === edge.from && currentStep.to === edge.to
                  const hasOccurred = stepIndex >= edge.idx

                  return (
                    <g key={edge.key}>
                      <path
                        d={d}
                        fill="none"
                        stroke={isActiveBack ? '#a3341c' : hasOccurred ? '#e07a56' : '#e7bba9'}
                        strokeWidth={isActiveBack ? 3 : 2.2}
                        strokeDasharray={hasOccurred ? undefined : '5 5'}
                        strokeLinecap="round"
                      />
                      {isActiveBack && !reduceMotion && (
                        <circle r="6" fill="#fde2d8" stroke="#a3341c" strokeWidth="2.5">
                          <animateMotion dur="1.3s" repeatCount="indefinite" path={d} />
                        </circle>
                      )}
                      <g transform={`translate(${labelX}, ${labelY})`}>
                        <rect
                          x={-Math.max(96, Math.round(edge.note.length * 3.5) + 16)}
                          y="-13"
                          width={Math.max(192, Math.round(edge.note.length * 7) + 32)}
                          height="26"
                          rx="13"
                          fill={isActiveBack ? '#a3341c' : '#fde2d8'}
                          stroke={isActiveBack ? '#a3341c' : '#f59a73'}
                          strokeWidth="1.2"
                        />
                        <text
                          textAnchor="middle"
                          dominantBaseline="central"
                          fill={isActiveBack ? '#ffffff' : '#a3341c'}
                          fontSize="11"
                          fontWeight="600"
                        >
                          {edge.note}
                        </text>
                      </g>
                    </g>
                  )
                })}
              </svg>

              {/* Main n8n Node Cards */}
              {positions.map(pos => {
                const { place, index } = pos
                const nodeState = states[place.id]
                const isSelected = selectedPlaceId === place.id
                const isSource = index === 0
                const isApp = index === positions.length - 1
                const subs = task.subNodes[place.id] ?? []
                const isAi = place.kind === 'ai'
                const isYou = place.kind === 'person'
                const isActiveTarget = currentStep?.to === place.id

                const stateBadge =
                  nodeState === 'done'
                    ? 'Done'
                    : nodeState === 'active'
                      ? 'Running'
                      : nodeState === 'waiting'
                        ? 'Needs you'
                        : nodeState === 'rejected'
                          ? 'Sent back'
                          : null

                return (
                  <div key={place.id}>
                    <motion.button
                      type="button"
                      data-no-pan="true"
                      onClick={() => {
                        setSelectedPlaceId(place.id)
                        setSelectedSubNodeId(null)
                      }}
                      aria-pressed={isSelected}
                      animate={
                        nodeState === 'rejected' && !reduceMotion
                          ? { x: [0, -6, 5, -2, 0] }
                          : { x: 0 }
                      }
                      transition={{ duration: 0.4 }}
                      style={{
                        position: 'absolute',
                        left: pos.x,
                        top: pos.y,
                        width: NODE_W,
                        height: NODE_H
                      }}
                      className={`group flex cursor-pointer flex-col justify-between rounded-[18px] border p-3 text-left transition-shadow ${
                        nodeState === 'rejected'
                          ? 'border-[#a3341c] bg-[#fde2d8] shadow-[0_12px_24px_-16px_rgba(163,52,28,0.55)]'
                          : nodeState === 'waiting'
                            ? 'border-[#e0a63a] bg-[#fff8e6] shadow-[0_0_0_4px_rgba(243,207,109,0.42)]'
                            : nodeState === 'active'
                              ? 'border-[#252523] bg-[#f7fce8] shadow-[0_14px_26px_-18px_rgba(37,37,35,0.65)]'
                              : isAi
                                ? 'border-[#cfe49a] bg-[#f7fce8] shadow-[0_6px_14px_-12px_rgba(37,37,35,0.3)]'
                                : isYou
                                  ? 'border-[#efd08a] bg-[#fff8e6] shadow-[0_6px_14px_-12px_rgba(37,37,35,0.3)]'
                                  : 'border-[#dedbd3] bg-white shadow-[0_6px_14px_-12px_rgba(37,37,35,0.3)]'
                      } ${isSelected ? 'ring-2 ring-[#252523] ring-offset-2 ring-offset-[#f1f0eb]' : ''}`}
                    >
                      {/* Pulsing amber halo on waiting You node */}
                      {nodeState === 'waiting' && !reduceMotion && (
                        <motion.span
                          className="pointer-events-none absolute -inset-1 rounded-[22px] border-2 border-[#e0a63a]"
                          animate={{ opacity: [0.8, 0.15, 0.8], scale: [1, 1.03, 1] }}
                          transition={{ duration: 1.8, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' }}
                          aria-hidden="true"
                        />
                      )}

                      {/* Left circular input port */}
                      {!isSource && (
                        <span
                          className={`pointer-events-none absolute -left-[7px] top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 ${
                            nodeState ? 'border-[#252523] bg-[#d0ee7e]' : 'border-[#9e9b93] bg-white'
                          }`}
                          aria-hidden="true"
                        />
                      )}

                      {/* Right circular output port */}
                      {!isApp && (
                        <span
                          className={`pointer-events-none absolute -right-[7px] top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full border-2 ${
                            nodeState === 'done' ? 'border-[#252523] bg-[#252523]' : 'border-[#9e9b93] bg-white'
                          }`}
                          aria-hidden="true"
                        />
                      )}

                      {/* Bottom diamond port for sub-node connectors */}
                      {subs.length > 0 && (
                        <span
                          className={`pointer-events-none absolute -bottom-[6px] left-1/2 h-3 w-3 -translate-x-1/2 rotate-45 border-[1.5px] ${
                            nodeState === 'active' || nodeState === 'done'
                              ? 'border-[#5e7328] bg-[#d0ee7e]'
                              : 'border-[#9e9b93] bg-white'
                          }`}
                          aria-hidden="true"
                        />
                      )}

                      {/* Top status badge */}
                      {stateBadge && (
                        <span
                          className={`absolute -top-3 right-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.68rem] font-semibold shadow-sm ${
                            nodeState === 'done'
                              ? 'bg-[#e4f3e5] text-[#2c6b39]'
                              : nodeState === 'active'
                                ? 'bg-[#252523] text-[#d0ee7e]'
                                : nodeState === 'waiting'
                                  ? 'bg-[#f3cf6d] text-[#252523]'
                                  : 'bg-[#a3341c] text-white'
                          }`}
                        >
                          {nodeState === 'done' && <Check className="h-3 w-3" aria-hidden="true" />}
                          {stateBadge}
                        </span>
                      )}

                      <div className="flex items-center gap-2.5">
                        <span
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                            nodeState === 'rejected'
                              ? 'bg-[#a3341c] text-white'
                              : nodeState === 'waiting'
                                ? 'bg-[#f3cf6d] text-[#252523]'
                                : nodeState === 'active'
                                  ? 'bg-[#252523] text-[#d0ee7e]'
                                  : nodeState === 'done'
                                    ? 'bg-[#252523] text-white'
                                    : isAi
                                      ? 'bg-[#d0ee7e] text-[#252523]'
                                      : 'bg-[#efeee9] text-[#252523]'
                          }`}
                        >
                          <RunIcon name={place.icon} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <b className="block truncate text-[0.9rem] leading-tight text-[#252523]">
                            {place.name}
                          </b>
                          <span className="block truncate text-[0.75rem] leading-snug text-[#66645e]">
                            {place.does}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1 text-[0.68rem] text-[#66645e]">
                        <span className="font-medium">
                          {isAi ? 'AI Agent' : isYou ? 'Approval' : place.kind === 'automation' ? 'n8n Rule' : place.kind === 'app' ? 'App' : 'Source'}
                        </span>
                        {(isActiveTarget || nodeState === 'done') && (
                          <span className="rounded-full bg-[#252523]/[0.06] px-1.5 py-0.5 font-medium text-[#252523]">
                            {isActiveTarget ? activeTimingText : '1 item'}
                          </span>
                        )}
                      </div>
                    </motion.button>

                    {/* Live Approve action directly under the waiting You node */}
                    {isYou && nodeState === 'waiting' && !approved && (
                      <button
                        type="button"
                        data-no-pan="true"
                        onClick={handleApprove}
                        style={{
                          position: 'absolute',
                          left: pos.x,
                          top: pos.y + NODE_H + 14,
                          width: NODE_W
                        }}
                        className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-full bg-[#252523] px-3 text-[0.8rem] font-medium text-white shadow-[0_12px_22px_-12px_rgba(37,37,35,0.65)] transition-colors hover:bg-[#3d3c39]"
                      >
                        <Check className="h-3.5 w-3.5 text-[#d0ee7e]" aria-hidden="true" />
                        <span className="truncate">{run.approve}</span>
                      </button>
                    )}

                    {/* Compact Bottom Sub-Node Chips */}
                    {subs.length > 0 && (() => {
                      const totalW = subs.length * SUB_CHIP_W + (subs.length - 1) * SUB_CHIP_GAP
                      const startX = pos.cx - totalW / 2

                      return subs.map((sub, subIdx) => {
                        const subSelected = selectedSubNodeId === sub.id

                        return (
                          <button
                            key={sub.id}
                            type="button"
                            data-no-pan="true"
                            onClick={() => {
                              setSelectedPlaceId(place.id)
                              setSelectedSubNodeId(sub.id)
                            }}
                            style={{
                              position: 'absolute',
                              left: startX + subIdx * (SUB_CHIP_W + SUB_CHIP_GAP),
                              top: SUB_TOP,
                              width: SUB_CHIP_W
                            }}
                            className={`flex cursor-pointer flex-col items-center gap-1 rounded-[14px] border px-1.5 py-2 text-center shadow-[0_4px_10px_-8px_rgba(37,37,35,0.3)] transition-colors ${
                              subSelected
                                ? 'border-[#252523] bg-[#d0ee7e] text-[#252523]'
                                : 'border-[#dcd9cf] bg-white text-[#252523] hover:border-[#93a955]'
                            }`}
                          >
                            <span
                              className={`grid h-6 w-6 place-items-center rounded-full ${
                                subSelected ? 'bg-[#252523] text-[#d0ee7e]' : 'bg-[#f1f0eb] text-[#4c4a44]'
                              }`}
                            >
                              <SubNodeIcon name={sub.icon} className="h-3.5 w-3.5" />
                            </span>
                            <span className="text-[0.63rem] font-medium leading-[1.15]">
                              {sub.label}
                            </span>
                          </button>
                        )
                      })
                    })()}
                  </div>
                )
              })}
            </div>

            {/* Bottom-Left Zoom Controls (70% to 130% + Fit) */}
            <div
              data-no-pan="true"
              className="absolute bottom-3.5 left-3.5 z-10 inline-flex items-center gap-1 rounded-full border border-[#e3e0d8] bg-white/95 p-1 shadow-[0_8px_20px_-14px_rgba(37,37,35,0.45)] backdrop-blur"
            >
              <button
                type="button"
                onClick={() => handleZoomChange(zoom - ZOOM_STEP)}
                disabled={!isFitMode && zoom <= MIN_MANUAL_ZOOM}
                aria-label="Zoom out"
                className="grid h-8 w-8 place-items-center rounded-full text-[#252523] hover:bg-[#f1f0eb] disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="min-w-[44px] text-center text-[0.76rem] font-medium tabular-nums text-[#252523]">
                {isFitMode ? 'Fit' : `${Math.round(zoom * 100)}%`}
              </span>
              <button
                type="button"
                onClick={() => handleZoomChange(zoom + ZOOM_STEP)}
                disabled={!isFitMode && zoom >= MAX_MANUAL_ZOOM}
                aria-label="Zoom in"
                className="grid h-8 w-8 place-items-center rounded-full text-[#252523] hover:bg-[#f1f0eb] disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="h-4 w-[1px] bg-[#e3e0d8]" aria-hidden="true" />
              <button
                type="button"
                onClick={handleFitView}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[0.76rem] font-medium text-[#252523] hover:bg-[#f1f0eb]"
              >
                <Maximize2 className="h-3 w-3" aria-hidden="true" />
                Fit
              </button>
            </div>

            {/* Bottom-Right Live Synced Minimap */}
            <div
              data-no-pan="true"
              className="absolute bottom-3.5 right-3.5 z-10 rounded-[14px] border border-[#e3e0d8] bg-white/95 p-1.5 shadow-[0_8px_20px_-14px_rgba(37,37,35,0.45)] backdrop-blur"
              aria-label="Workflow minimap"
            >
              <svg
                width={miniW}
                height={miniH}
                viewBox={`0 0 ${miniW} ${miniH}`}
                onPointerDown={handleMinimapClick}
                className="block cursor-pointer"
              >
                {/* Minimap background frames */}
                {task.groupFrames.map(frame => {
                  const fPos = frame.placeIds
                    .map(id => posById.get(id))
                    .filter((pos): pos is NodePos => Boolean(pos))

                  if (fPos.length === 0) return null
                  const minX = Math.min(...fPos.map(pos => pos.x)) - 16
                  const maxX = Math.max(...fPos.map(pos => pos.x + NODE_W)) + 16

                  return (
                    <rect
                      key={frame.id}
                      x={minX * miniScaleX}
                      y={FRAME_TOP * miniScaleY}
                      width={(maxX - minX) * miniScaleX}
                      height={FRAME_H * miniScaleY}
                      rx={3}
                      fill={frame.tone === 'swarm' ? '#eef5dc' : frame.tone === 'approval' ? '#fdf3da' : '#f0eee8'}
                    />
                  )
                })}

                {/* Minimap nodes colored by live state */}
                {positions.map(pos => {
                  const st = states[pos.place.id]

                  const fill =
                    st === 'done'
                      ? '#252523'
                      : st === 'active'
                        ? '#93a955'
                        : st === 'waiting'
                          ? '#e0a63a'
                          : st === 'rejected'
                            ? '#a3341c'
                            : '#d4d1c8'

                  return (
                    <rect
                      key={pos.place.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Focus ${pos.place.name}`}
                      x={pos.x * miniScaleX}
                      y={pos.y * miniScaleY}
                      width={Math.max(8, NODE_W * miniScaleX)}
                      height={Math.max(7, NODE_H * miniScaleY)}
                      rx={2}
                      fill={fill}
                      className="cursor-pointer transition-opacity hover:opacity-80"
                      onPointerDown={event => {
                        event.stopPropagation()
                        focusNodeInViewport(pos.place.id)
                      }}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          focusNodeInViewport(pos.place.id)
                        }
                      }}
                    />
                  )
                })}

                {/* Live viewport window indicator */}
                <rect
                  x={viewBoxLeft * miniScaleX}
                  y={2}
                  width={Math.max(18, Math.min(miniW - 4, viewBoxWidth * miniScaleX))}
                  height={miniH - 4}
                  rx={4}
                  fill="rgba(208, 238, 126, 0.16)"
                  stroke="#252523"
                  strokeWidth="1.2"
                />
              </svg>
            </div>
          </div>
        </section>

        {/* MOBILE (<= 800px): Clean Vertical Step Flow (Zero horizontal overflow) */}
        <section
          aria-label="Vertical workflow steps"
          className="flex min-w-0 flex-col gap-2 rounded-[24px] border border-[#e3e0d8] bg-[#f7f6f1] p-3.5 min-[801px]:hidden"
        >
          <div className="mb-1 flex items-center justify-between gap-2 px-1">
            <b className="text-[0.9rem]">Workflow steps</b>
            <span className="text-[0.78rem] text-[#66645e]">
              Step {stepIndex + 1} of {run.steps.length}
            </span>
          </div>

          {positions.map((pos, idx) => {
            const { place } = pos
            const nodeState = states[place.id]
            const isSelected = selectedPlaceId === place.id
            const subs = task.subNodes[place.id] ?? []
            const isActiveTarget = currentStep?.to === place.id
            const rejectedHere = rejectedEdges.find(edge => edge.from === place.id)

            return (
              <div key={place.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPlaceId(place.id)
                    setSelectedSubNodeId(null)
                  }}
                  className={`flex w-full min-w-0 flex-col gap-2 rounded-[18px] border p-3 text-left ${
                    nodeState === 'rejected'
                      ? 'border-[#a3341c] bg-[#fde2d8]'
                      : nodeState === 'waiting'
                        ? 'border-[#e0a63a] bg-[#fff8e6]'
                        : nodeState === 'active'
                          ? 'border-[#252523] bg-[#f7fce8]'
                          : place.kind === 'ai'
                            ? 'border-[#cfe49a] bg-[#f7fce8]'
                            : 'border-[#dedbd3] bg-white'
                  } ${isSelected ? 'ring-2 ring-[#252523]' : ''}`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${
                        nodeState === 'rejected'
                          ? 'bg-[#a3341c] text-white'
                          : nodeState === 'waiting'
                            ? 'bg-[#f3cf6d] text-[#252523]'
                            : nodeState === 'active'
                              ? 'bg-[#252523] text-[#d0ee7e]'
                              : nodeState === 'done'
                                ? 'bg-[#252523] text-white'
                                : place.kind === 'ai'
                                  ? 'bg-[#d0ee7e] text-[#252523]'
                                  : 'bg-[#efeee9] text-[#252523]'
                      }`}
                    >
                      <RunIcon name={place.icon} className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <b className="block truncate text-[0.92rem]">{place.name}</b>
                      <span className="block text-[0.78rem] text-[#66645e]">{place.does}</span>
                    </div>
                    {nodeState && (
                      <BadgePill
                        tone={
                          nodeState === 'rejected'
                            ? 'w'
                            : nodeState === 'waiting'
                              ? 'k'
                              : nodeState === 'active'
                                ? 'g'
                                : 'g'
                        }
                      >
                        {nodeState === 'done'
                          ? 'Done'
                          : nodeState === 'active'
                            ? 'Running'
                            : nodeState === 'waiting'
                              ? 'Needs you'
                              : 'Sent back'}
                      </BadgePill>
                    )}
                  </div>

                  {isActiveTarget && (
                    <span className="inline-flex w-fit items-center gap-1 rounded-full bg-[#252523]/[0.06] px-2 py-0.5 text-[0.72rem] font-medium text-[#252523]">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {activeTimingText}
                    </span>
                  )}

                  {subs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 border-t border-dashed border-[#d9e2c1] pt-2">
                      {subs.map(sub => (
                        <span
                          key={sub.id}
                          className="inline-flex items-center gap-1 rounded-full border border-[#dcd9cf] bg-white px-2.5 py-0.5 text-[0.72rem] font-medium text-[#252523]"
                        >
                          <SubNodeIcon name={sub.icon} className="h-3 w-3 shrink-0" />
                          {sub.label}
                        </span>
                      ))}
                    </div>
                  )}

                  {rejectedHere && (
                    <p className="rounded-[12px] bg-[#fde2d8] px-2.5 py-1.5 text-[0.78rem] font-medium text-[#a3341c]">
                      Loop back to {posById.get(rejectedHere.to)?.place.name ?? 'previous step'}: {rejectedHere.note}
                    </p>
                  )}
                </button>

                {place.kind === 'person' && nodeState === 'waiting' && !approved && (
                  <button
                    type="button"
                    onClick={handleApprove}
                    className="bfs-btn mt-2 w-full bg-[#252523] text-white hover:bg-[#3d3c39]"
                  >
                    <Check className="h-4 w-4 text-[#d0ee7e]" aria-hidden="true" />
                    {run.approve}
                  </button>
                )}

                {idx < positions.length - 1 && (
                  <div className="mx-auto my-1 h-4 w-[2px] rounded-full bg-[#cfccc4]" aria-hidden="true" />
                )}
              </div>
            )
          })}
        </section>

        {/* Right-Hand Node Inspector (Input / Checks / Output / Approve) */}
        <aside
          aria-label="Step and node inspector"
          className="bfs-card flex min-w-0 flex-col gap-3.5"
        >
          {/* Progress header */}
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[0.8rem]">
              <span className="font-medium text-[#252523]">
                Step {stepIndex + 1} of {run.steps.length}
              </span>
              <span className="text-[#66645e]">
                {currentStep?.at !== undefined ? `+${currentStep.at} s` : 'Final step'}
              </span>
            </div>
            <div className="bfs-bar">
              <motion.i
                animate={{ width: `${progressPct}%` }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.35 }}
                style={{ background: '#93a955' }}
              />
            </div>
          </div>

          {/* Current step story */}
          {currentStep && (
            <div className="border-b border-[#e9e7e1] pb-3.5">
              <BadgePill
                tone={
                  currentStep.status === 'rejected'
                    ? 'w'
                    : currentStep.status === 'waiting' && !approved
                      ? 'k'
                      : 'g'
                }
              >
                {currentStep.status === 'rejected'
                  ? 'Sent back'
                  : currentStep.status === 'waiting' && !approved
                    ? 'Waiting for you'
                    : isAtFinal
                      ? 'Saved'
                      : 'Passed'}
              </BadgePill>
              <h2 className="mt-2 text-[1.08rem] leading-snug">{stripPlaceholder(currentStep.title)}</h2>
              <p className="mt-1 text-[0.88rem] leading-relaxed text-[#66645e]">
                {stripPlaceholder(currentStep.detail)}
              </p>

              {/* Approve CTA when paused at You */}
              {isAtWaiting && (
                <button
                  type="button"
                  onClick={handleApprove}
                  className="bfs-btn mt-3 w-full bg-[#252523] text-white hover:bg-[#3d3c39]"
                >
                  <Check className="h-4 w-4 text-[#d0ee7e]" aria-hidden="true" />
                  {run.approve}
                </button>
              )}

              {approved && (isAtFinal || currentStep.status === 'waiting') && (
                <div className="mt-3 flex items-center gap-2 rounded-[14px] bg-[#e4f3e5] px-3 py-2 text-[0.84rem] font-medium text-[#2c6b39]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Approved in this sample run
                </div>
              )}
            </div>
          )}

          {/* Input block */}
          <div className="rounded-[16px] bg-[#f7f6f1] p-3">
            <span className="text-[0.72rem] font-semibold uppercase tracking-[0.04em] text-[#66645e]">
              Input (sample request)
            </span>
            <p className="mt-1 text-[0.86rem] font-medium text-[#252523]">{run.request.name}</p>
            <p className="mt-0.5 text-[0.84rem] leading-snug text-[#66645e]">
              {stripPlaceholder(run.request.message)}
            </p>
          </div>

          {/* Checks block */}
          {currentStep?.checks && currentStep.checks.length > 0 && (
            <div>
              <span className="mb-1.5 block text-[0.72rem] font-semibold uppercase tracking-[0.04em] text-[#66645e]">
                Checks
              </span>
              <ul className="grid gap-1.5">
                {currentStep.checks.map((check, idx) => (
                  <li
                    key={`${check.label}-${idx}`}
                    className={`flex items-start gap-2 rounded-[12px] px-2.5 py-2 text-[0.82rem] leading-snug ${
                      check.ok ? 'bg-[#e4f3e5]/70 text-[#2c6b39]' : 'bg-[#fde2d8] text-[#a3341c]'
                    }`}
                  >
                    {check.ok ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="min-w-0">
                      <span className="block font-medium">{check.label}</span>
                      {check.note && <span className="mt-0.5 block opacity-90">{check.note}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Output block when waiting or done */}
          {(currentStep?.status === 'waiting' || isAtFinal || approved) && (
            <div className="rounded-[16px] border border-[#e3e0d8] bg-[#faf9f6] p-3">
              <span className="text-[0.72rem] font-semibold uppercase tracking-[0.04em] text-[#66645e]">
                Output (sample draft)
              </span>
              <p className="mt-1 text-[0.86rem] font-medium text-[#252523]">
                {stripPlaceholder(run.reply.subject)}
              </p>
              <p className="mt-0.5 text-[0.82rem] leading-snug text-[#66645e]">
                {stripPlaceholder(run.reply.body)}
              </p>
            </div>
          )}

          {/* Selected Node Details */}
          <div className="border-t border-[#e9e7e1] pt-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#f1f0eb] text-[#252523]">
                <RunIcon name={selectedPlace.icon} className="h-3.5 w-3.5" />
              </span>
              <b className="text-[0.92rem]">{selectedPlace.name}</b>
            </div>

            <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-[0.82rem]">
              <dt className="border-t border-[#e9e7e1] py-1.5 text-[#66645e]">Kind</dt>
              <dd className="border-t border-[#e9e7e1] py-1.5 text-right font-medium text-[#252523]">
                {kindLabel(selectedPlace.kind)}
              </dd>

              <dt className="border-t border-[#e9e7e1] py-1.5 text-[#66645e]">Job</dt>
              <dd className="border-t border-[#e9e7e1] py-1.5 text-right font-medium text-[#252523]">
                {selectedPlace.does}
              </dd>

              <dt className="border-t border-[#e9e7e1] py-1.5 text-[#66645e]">Hands on to</dt>
              <dd className="border-t border-[#e9e7e1] py-1.5 text-right font-medium text-[#252523]">
                {selectedNextPlace ? selectedNextPlace.name : 'End of flow'}
              </dd>
            </dl>

            {selectedPlaceSubNodes.length > 0 && (
              <div className="mt-2.5">
                <span className="mb-1.5 block text-[0.72rem] font-semibold uppercase tracking-[0.04em] text-[#66645e]">
                  Connected sub-nodes
                </span>
                <div className="flex flex-col gap-1.5">
                  {selectedPlaceSubNodes.map(sub => {
                    const active = selectedSubNodeId === sub.id

                    return (
                      <div
                        key={sub.id}
                        className={`flex items-center gap-2 rounded-[12px] border px-2.5 py-1.5 text-[0.78rem] ${
                          active
                            ? 'border-[#252523] bg-[#eef7d6] text-[#252523]'
                            : 'border-[#e9e7e1] bg-[#faf9f6] text-[#252523]'
                        }`}
                      >
                        <SubNodeIcon name={sub.icon} className="h-3.5 w-3.5 shrink-0 text-[#5e7328]" />
                        <span className="min-w-0 flex-1">
                          <b className="block truncate leading-tight">{sub.label}</b>
                          <span className="block truncate text-[0.72rem] text-[#66645e]">{sub.detail}</span>
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
