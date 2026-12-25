'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'

import Link from 'next/link'

import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  CalendarCheck,
  ExternalLink,
  Kanban,
  LayoutDashboard,
  Loader2,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Monitor,
  PenLine,
  Play,
  Receipt,
  ShieldCheck,
  UserCheck,
  Workflow,
  type LucideIcon
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { countRoles, type AgentRun } from '@/lib/agent-run'

type ShowcaseTabId = 'overview' | 'swarms' | 'canvas' | 'kanban' | 'conversations' | 'analytics'

type ShowcaseTab = {
  id: ShowcaseTabId
  label: string
  shortLabel: string
  hash: string
  image: string
  alt: string
  title: string
  caption: string
  icon: LucideIcon
}

const SHOWCASE_TABS: readonly ShowcaseTab[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    hash: 'home',
    image: '/images/agent-dashboard/home.webp',
    alt: 'Brightfold Solar agent dashboard overview showing 20 roles, weekly hand-offs chart, conversations, and approvals',
    title: 'Command overview',
    caption:
      'One calm home screen tracking all 20 sample roles (10 AI agents, 10 automations), weekly hand-offs, top-scoring roles, and pending owner approvals.',
    icon: LayoutDashboard
  },
  {
    id: 'swarms',
    label: 'Swarms',
    shortLabel: 'Swarms',
    hash: 'flows',
    image: '/images/agent-dashboard/workflows.webp',
    alt: 'Brightfold Solar Sales department agent swarm diagram showing AI agents, fixed Price check automation, owner approval gate, and Gmail draft output',
    title: 'Department swarms',
    caption:
      'Switch between Sales, Operations, Finance, Marketing, and Customer care to inspect how AI agents pair with fixed n8n rule checks before every approval gate.',
    icon: Workflow
  },
  {
    id: 'canvas',
    label: 'n8n Canvas',
    shortLabel: 'Canvas',
    hash: 'task:sales-dana',
    image: '/images/agent-dashboard/canvas.webp',
    alt: 'Brightfold Solar per-task n8n workflow canvas paused at Step 5 where Price check catches the $8,200 vs $9,800 battery price mismatch',
    title: 'Real send-backs & $8,200 catch',
    caption:
      'Replay Dana Whitlock’s real Sales quote run step by step. Checking sends back unsupported claims twice, and Price check flags the stray $8,200 figure at the 2-fix limit before you review the draft.',
    icon: Play
  },
  {
    id: 'kanban',
    label: 'Task Board',
    shortLabel: 'Tasks',
    hash: 'kanban',
    image: '/images/agent-dashboard/kanban.webp',
    alt: 'Brightfold Solar task board showing who is busy and a five-column task pipeline ending with owner approvals',
    title: 'Task pipeline & approval queue',
    caption:
      'See who is busy right now and follow every solar quote, site visit, deposit invoice, spotlight post, and warranty reply from Queued to Needs you.',
    icon: Kanban
  },
  {
    id: 'conversations',
    label: 'Conversations',
    shortLabel: 'Inbox',
    hash: 'chat',
    image: '/images/agent-dashboard/conversations.webp',
    alt: 'Brightfold Solar customer conversations inbox showing sample homeowner threads and agent hand-offs',
    title: 'Customer conversations',
    caption:
      'Read incoming homeowner threads alongside the draft prepared by each department role, add a note, or take over any conversation yourself.',
    icon: MessagesSquare
  },
  {
    id: 'analytics',
    label: 'Analytics',
    shortLabel: 'Analytics',
    hash: 'numbers',
    image: '/images/agent-dashboard/analytics.webp',
    alt: 'Brightfold Solar analytics view with weekly hand-offs comparison, average step times, department share donut chart, and message channels',
    title: 'Weekly analytics',
    caption:
      'Compare hand-offs against the prior period, inspect average step time by department, and track how many mistakes checks caught before you.',
    icon: BarChart3
  }
]

const DEPT_STYLE: Record<string, { bg: string; color: string }> = {
  sales: { bg: '#d0ee7e', color: '#252523' },
  operations: { bg: '#252523', color: '#d0ee7e' },
  finance: { bg: '#fde2d8', color: '#a3341c' },
  marketing: { bg: '#fde7bd', color: '#7a4d06' },
  'customer-care': { bg: '#e4f3e5', color: '#2c6b39' }
}

function DeptGlyph({ slug }: { slug: string }) {
  switch (slug) {
    case 'operations':
      return <CalendarCheck className="h-4 w-4" aria-hidden="true" />
    case 'finance':
      return <Receipt className="h-4 w-4" aria-hidden="true" />
    case 'marketing':
      return <Megaphone className="h-4 w-4" aria-hidden="true" />
    case 'customer-care':
      return <MessageCircle className="h-4 w-4" aria-hidden="true" />
    default:
      return <PenLine className="h-4 w-4" aria-hidden="true" />
  }
}

let previewImagesWarmed = false

/** Warms all six dashboard preview WebPs so switching tabs never flashes blank. */
export function warmDashboardPreviewImages() {
  if (previewImagesWarmed || typeof window === 'undefined') return
  previewImagesWarmed = true

  for (const tab of SHOWCASE_TABS) {
    const img = new window.Image()

    img.decoding = 'async'
    img.src = tab.image
  }
}

const LOGICAL_W = 1440
const LOGICAL_H = 900

function DashboardSkeletonUnderlay() {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 z-0 grid grid-cols-[18%_1fr] gap-3 bg-[#f1f0eb] p-3 sm:gap-4 sm:p-4"
    >
      <div className="flex flex-col gap-2 rounded-xl bg-[#e7e5de] p-2.5 sm:p-3">
        <div className="h-4 w-3/4 rounded bg-[#d9d6ce]" />
        <div className="mt-2 h-2.5 w-full rounded bg-[#dfdcd5]" />
        <div className="h-2.5 w-5/6 rounded bg-[#dfdcd5]" />
        <div className="h-2.5 w-4/5 rounded bg-[#dfdcd5]" />
        <div className="h-2.5 w-2/3 rounded bg-[#dfdcd5]" />
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="h-5 w-1/3 rounded bg-[#e2dfd7]" />
          <div className="h-5 w-1/5 rounded-full bg-[#e2dfd7]" />
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className="h-16 rounded-xl bg-[#e9e7e1] sm:h-20" />
          <div className="h-16 rounded-xl bg-[#e9e7e1] sm:h-20" />
          <div className="h-16 rounded-xl bg-[#e9e7e1] sm:h-20" />
        </div>
        <div className="min-h-0 flex-1 rounded-xl bg-[#e9e7e1]" />
      </div>
    </div>
  )
}

function ScaledDashboardFrame({
  basePath,
  hash,
  title
}: {
  basePath: string
  hash: string
  title: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const bridgeReadyRef = useRef(false)
  const latestHashRef = useRef(hash)
  const [initialSrc] = useState(() => `${basePath}#${hash}`)
  const [iframeSrc, setIframeSrc] = useState(initialSrc)
  const [scale, setScale] = useState(1)
  const [measured, setMeasured] = useState(false)
  const [frameReady, setFrameReady] = useState(false)

  useEffect(() => {
    latestHashRef.current = hash
  }, [hash])

  useEffect(() => {
    const el = hostRef.current

    if (!el) return

    const update = () => {
      const width = el.clientWidth

      if (width > 0) {
        setScale(width / LOGICAL_W)
        setMeasured(true)
      }
    }

    update()
    const observer = new ResizeObserver(update)

    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return
      if (event.source !== iframeRef.current?.contentWindow) return

      const data = event.data

      if (typeof data === 'object' && data !== null && (data as { type?: unknown }).type === 'bfs:ready') {
        bridgeReadyRef.current = true
        setFrameReady(true)
        iframeRef.current?.contentWindow?.postMessage(
          { type: 'bfs:navigate', hash: latestHashRef.current },
          window.location.origin
        )
      }
    }

    window.addEventListener('message', onMessage)

    return () => window.removeEventListener('message', onMessage)
  }, [])

  useEffect(() => {
    if (bridgeReadyRef.current) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'bfs:navigate', hash },
        window.location.origin
      )

      return
    }

    if (frameReady) {
      Promise.resolve().then(() => {
        setIframeSrc(`${basePath}#${hash}`)
      })
    }
  }, [basePath, frameReady, hash])

  const handleLoad = () => {
    setFrameReady(true)

    if (bridgeReadyRef.current) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'bfs:navigate', hash: latestHashRef.current },
        window.location.origin
      )
    }
  }

  const visible = frameReady && measured

  return (
    <div ref={hostRef} className="pointer-events-auto absolute inset-0 z-20 overflow-hidden">
      <iframe
        ref={iframeRef}
        src={iframeSrc}
        title={title}
        onLoad={handleLoad}
        className={`border-0 bg-[#f1f0eb] transition-opacity duration-200 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          width: `${LOGICAL_W}px`,
          height: `${LOGICAL_H}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left'
        }}
      />

      {!visible && (
        <div className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-2 rounded-full bg-[#252523]/92 px-3.5 py-2 text-xs font-medium text-white shadow-[0_12px_26px_-12px_rgba(0,0,0,0.5)] backdrop-blur-sm sm:right-4 sm:bottom-4">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d0ee7e]" aria-hidden="true" />
          Loading live dashboard...
        </div>
      )}
    </div>
  )
}

export function AgentDashboardTeaser({ runs }: { runs: AgentRun[] }) {
  const { ai, automation } = countRoles(runs)
  const totalBuilt = ai + automation
  const reduced = useReducedMotion()
  const tabListId = useId()

  const [activeTabId, setActiveTabId] = useState<ShowcaseTabId>('overview')
  const [liveMode, setLiveMode] = useState(false)
  const [loadedIds, setLoadedIds] = useState<Partial<Record<ShowcaseTabId, boolean>>>({})
  const [lastLoadedId, setLastLoadedId] = useState<ShowcaseTabId | null>(null)
  const [underlayId, setUnderlayId] = useState<ShowcaseTabId | null>(null)

  const imgRefs = useRef<Partial<Record<ShowcaseTabId, HTMLImageElement | null>>>({})
  const activeTabIdRef = useRef<ShowcaseTabId>('overview')

  useEffect(() => {
    activeTabIdRef.current = activeTabId
  }, [activeTabId])

  const markLoaded = useCallback((id: ShowcaseTabId) => {
    setLoadedIds(prev => (prev[id] ? prev : { ...prev, [id]: true }))

    if (id === activeTabIdRef.current) {
      setLastLoadedId(prev => (prev === id ? prev : id))
    }
  }, [])

  useEffect(() => {
    warmDashboardPreviewImages()

    const alreadyComplete: ShowcaseTabId[] = []

    for (const tab of SHOWCASE_TABS) {
      const el = imgRefs.current[tab.id]

      if (el && el.complete && el.naturalWidth > 0) {
        alreadyComplete.push(tab.id)
      }
    }

    if (alreadyComplete.length === 0) return

    let cancelled = false

    Promise.resolve().then(() => {
      if (cancelled) return

      for (const id of alreadyComplete) {
        markLoaded(id)
      }
    })

    return () => {
      cancelled = true
    }
  }, [markLoaded])

  const handleSelectTab = (id: ShowcaseTabId) => {
    if (id === activeTabId) return

    if (loadedIds[activeTabId]) {
      setUnderlayId(activeTabId)
    } else if (lastLoadedId) {
      setUnderlayId(lastLoadedId)
    }

    activeTabIdRef.current = id
    setActiveTabId(id)

    if (loadedIds[id]) {
      setLastLoadedId(id)
    }
  }

  const activeTab = SHOWCASE_TABS.find(item => item.id === activeTabId) ?? SHOWCASE_TABS[0]
  const activeHref = `/agent-demo#${activeTab.hash}`
  const activeLoaded = Boolean(loadedIds[activeTab.id])

  const stats = [
    { value: String(totalBuilt), label: 'Built roles', note: `All ${runs.length} solar departments` },
    { value: String(ai), label: 'AI agents', note: 'Read, research, draft, and check' },
    { value: String(automation), label: 'Automations', note: 'Prices, parts, permits, and dates' },
    { value: '14', label: 'Dashboard pages', note: 'Swarms, n8n canvases, tasks, inbox' }
  ]

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0.01, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.24, ease: [0.2, 0.8, 0.2, 1] }}
      className="mx-auto w-full max-w-6xl space-y-5 rounded-[28px] border border-[#e5e2d9] bg-[#f1f0eb] p-4 text-[#252523] shadow-[0_18px_48px_-30px_rgba(37,37,35,0.28)] sm:p-7"
    >
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#252523] px-3 py-1 text-xs font-medium text-[#d0ee7e]">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Brightfold Solar
            </span>
            <span className="inline-flex items-center rounded-full bg-white px-3 py-1 text-xs font-medium text-[#66645e] shadow-[0_0_0_1px_#e9e7e1]">
              Sample data
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e4f3e5] px-3 py-1 text-xs font-medium text-[#2c6b39]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Nothing sends without your yes
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-[0.12em] text-[#66645e] uppercase">
              Multi-AI Agentic Workflow System
            </p>
            <h3 className="text-[clamp(1.55rem,3vw,2.25rem)] leading-[1.12] font-medium tracking-[-0.03em] text-[#252523]">
              Explore the {totalBuilt}-role company dashboard
            </h3>
            <p className="max-w-[64ch] text-[0.95rem] leading-relaxed text-[#66645e]">
              Built by an AI Automation Specialist as a sample residential solar setup. Preview six screens below
              or switch to live mode to click through all 14 dashboard pages right here.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/agent-demo"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#252523] px-5 text-sm font-medium text-white transition-colors hover:bg-[#3d3c39] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523]"
          >
            Open full dashboard
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href="/agent-demo#task:sales-dana"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#d0ee7e] px-5 text-sm font-medium text-[#252523] transition-colors hover:bg-[#c5e669] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523]"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Watch Dana&apos;s quote get fixed
          </Link>
        </div>
      </div>

      {/* 4-stat scope bar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(stat => (
          <div
            key={stat.label}
            className="rounded-2xl border border-[#e5e2d9] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(37,37,35,0.04)]"
          >
            <p className="text-[1.9rem] leading-none font-medium tracking-[-0.04em] text-[#252523] tabular-nums">
              {stat.value}
            </p>
            <p className="mt-1.5 text-sm font-medium text-[#252523]">{stat.label}</p>
            <p className="mt-0.5 text-xs leading-snug text-[#66645e]">{stat.note}</p>
          </div>
        ))}
      </div>

      {/* 6-screen view switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Dashboard screens"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-[#e2dfd7] bg-[#e7e5de] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {SHOWCASE_TABS.map(item => {
            const Icon = item.icon
            const selected = item.id === activeTab.id

            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`${tabListId}-${item.id}`}
                aria-selected={selected}
                onClick={() => handleSelectTab(item.id)}
                className={`relative inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[0.84rem] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523] ${
                  selected ? 'text-[#252523]' : 'text-[#5c5a54] hover:text-[#252523]'
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId="portfolio-dashboard-tab"
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 460, damping: 36 }
                    }
                    className="absolute inset-0 rounded-full bg-white shadow-[0_1px_3px_rgba(37,37,35,0.12)]"
                    aria-hidden="true"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="relative z-10 sm:hidden">{item.shortLabel}</span>
                <span className="relative z-10 hidden sm:inline">{item.label}</span>
              </button>
            )
          })}
        </div>

        <span className="hidden items-center gap-1.5 text-xs text-[#66645e] sm:inline-flex">
          <Bot className="h-3.5 w-3.5 text-[#93a955]" aria-hidden="true" />
          {liveMode ? 'Interactive mode active' : '6 crisp preview views · 14 pages live'}
        </span>
      </div>

      {/* Browser-framed dashboard showcase */}
      <div className="overflow-hidden rounded-[22px] border border-[#dcd9d0] bg-white shadow-[0_24px_60px_-34px_rgba(37,37,35,0.42)]">
        {/* Window Chrome Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-[#e5e2d9] bg-[#f8f7f3] px-3.5 py-2.5 sm:px-4">
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#e39b92]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#e8cc7c]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#9cc486]" />
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-center">
            <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-[#e5e2d9] bg-white px-3 py-1 font-mono text-[11px] text-[#5c5a54]">
              <Monitor className="h-3 w-3 shrink-0 text-[#93a955]" aria-hidden="true" />
              <span className="truncate">ramonvallejera.com/agent-demo#{activeTab.hash}</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Dashboard showcase mode"
              className="hidden items-center gap-0.5 rounded-full border border-[#e2dfd7] bg-[#efeee9] p-0.5 sm:inline-flex"
            >
              <button
                type="button"
                aria-pressed={!liveMode}
                onClick={() => setLiveMode(false)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523] ${
                  !liveMode
                    ? 'bg-white text-[#252523] shadow-[0_1px_2px_rgba(37,37,35,0.1)]'
                    : 'text-[#66645e] hover:text-[#252523]'
                }`}
              >
                Preview
              </button>
              <button
                type="button"
                aria-pressed={liveMode}
                onClick={() => setLiveMode(true)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523] ${
                  liveMode
                    ? 'bg-[#252523] text-[#d0ee7e] shadow-[0_1px_2px_rgba(37,37,35,0.14)]'
                    : 'text-[#66645e] hover:text-[#252523]'
                }`}
              >
                Try live
              </button>
            </div>

            <Link
              href={activeHref}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#dcd9d0] bg-white px-2.5 text-[11px] font-medium text-[#252523] transition-colors hover:bg-[#f1f0eb] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523]"
            >
              <span className="hidden md:inline">Full screen</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 16:10 Viewport */}
        <div
          role="tabpanel"
          aria-labelledby={`${tabListId}-${activeTab.id}`}
          className="relative aspect-[16/10] w-full overflow-hidden bg-[#f1f0eb]"
        >
          {lastLoadedId === null && !activeLoaded && <DashboardSkeletonUnderlay />}

          {SHOWCASE_TABS.map(item => {
            const isActive = item.id === activeTab.id
            const isHoldover = !isActive && (item.id === underlayId || (!activeLoaded && item.id === lastLoadedId))
            const isVisible = isActive ? activeLoaded || lastLoadedId === null : isHoldover
            const zClass = isActive ? 'z-10' : isHoldover ? 'z-[5]' : 'z-0 pointer-events-none'

            return (
              <img
                key={item.id}
                ref={el => {
                  imgRefs.current[item.id] = el
                }}
                src={item.image}
                alt={isActive ? item.alt : ''}
                aria-hidden={!isActive || undefined}
                width={1600}
                height={1000}
                loading="eager"
                decoding="async"
                fetchPriority={isActive ? 'high' : 'low'}
                onLoad={() => markLoaded(item.id)}
                className={`absolute inset-0 h-full w-full object-cover object-top ${
                  isActive && !reduced ? 'transition-opacity duration-200 ease-out' : ''
                } ${zClass} ${isVisible ? 'opacity-100' : 'opacity-0'}`}
              />
            )
          })}

          {liveMode ? (
            <ScaledDashboardFrame
              basePath="/agent-demo"
              hash={activeTab.hash}
              title={`Interactive Brightfold Solar Agent Dashboard: ${activeTab.label}`}
            />
          ) : (
            <>
              {!activeLoaded && lastLoadedId !== null && (
                <div className="pointer-events-none absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-[#252523]/90 px-3 py-1.5 text-[11px] font-medium text-white shadow-sm backdrop-blur-sm sm:top-4 sm:right-4">
                  <Loader2 className="h-3 w-3 animate-spin text-[#d0ee7e]" aria-hidden="true" />
                  Loading {activeTab.shortLabel}...
                </div>
              )}

              <button
                type="button"
                onClick={() => setLiveMode(true)}
                className="z-20 hidden cursor-pointer items-center gap-2 rounded-full bg-[#252523] px-4 py-2 text-xs font-medium text-white shadow-[0_14px_30px_-14px_rgba(0,0,0,0.65)] transition-transform hover:scale-[1.02] hover:bg-[#3a3936] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523] sm:absolute sm:right-4 sm:bottom-4 sm:inline-flex"
              >
                <Play className="h-3.5 w-3.5 text-[#d0ee7e]" aria-hidden="true" />
                Try live inside frame
              </button>
            </>
          )}
        </div>

        {/* Caption & Action Bar */}
        <div className="flex flex-col gap-3 border-t border-[#e5e2d9] bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="min-w-0">
            <p className="text-[0.98rem] font-medium text-[#252523]">{activeTab.title}</p>
            <p className="mt-0.5 max-w-[68ch] text-[0.86rem] leading-relaxed text-[#66645e]">
              {activeTab.caption}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {liveMode && (
              <button
                type="button"
                onClick={() => setLiveMode(false)}
                className="inline-flex min-h-[38px] cursor-pointer items-center rounded-full border border-[#d6d3cb] bg-[#f8f7f3] px-4 text-xs font-medium text-[#252523] transition-colors hover:bg-[#efeee9]"
              >
                Exit live view
              </button>
            )}
            <Link
              href={activeHref}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#d0ee7e] px-4 text-xs font-medium text-[#252523] transition-colors hover:bg-[#c5e669]"
            >
              Open {activeTab.shortLabel}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* 5-Department Quick-Jump Row */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {runs.map(run => {
          const roleCount = countRoles([run])
          const style = DEPT_STYLE[run.slug] ?? DEPT_STYLE.sales

          return (
            <Link
              key={run.slug}
              href={`/agent-demo#${run.slug}`}
              className="group flex items-center gap-2.5 rounded-2xl border border-[#e5e2d9] bg-white px-3 py-2.5 transition-all hover:-translate-y-0.5 hover:border-[#cfccc4] hover:shadow-[0_12px_24px_-18px_rgba(37,37,35,0.35)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#252523]"
            >
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                style={{ background: style.bg, color: style.color }}
              >
                <DeptGlyph slug={run.slug} />
              </span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[0.86rem] font-medium text-[#252523]">
                  {run.department}
                </b>
                <span className="block truncate text-[11px] text-[#66645e]">
                  {roleCount.ai} AI · {roleCount.automation} auto
                </span>
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 shrink-0 text-[#9c9991] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#252523]"
                aria-hidden="true"
              />
            </Link>
          )
        })}
      </div>

      <p className="rounded-xl border border-[#e5e2d9] bg-white/80 px-4 py-3 text-xs leading-relaxed text-[#66645e]">
        <strong className="font-medium text-[#252523]">Sample data:</strong> Brightfold Solar is a made-up
        residential solar company with sample customer Dana Whitlock. All 5 departments are modeled as interactive
        sample workflows covering {totalBuilt} roles total ({ai} AI agents and {automation} automations). Nothing
        runs against real customer data or sends without owner approval.
      </p>
    </motion.div>
  )
}
