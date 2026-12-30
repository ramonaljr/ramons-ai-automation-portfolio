'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'

import Link from 'next/link'

import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Bot,
  Calculator,
  CalendarCheck,
  ClipboardList,
  ExternalLink,
  HeartPulse,
  Kanban,
  LayoutDashboard,
  Loader2,
  Megaphone,
  MessageCircle,
  MessagesSquare,
  Monitor,
  PackageCheck,
  PenLine,
  Play,
  Receipt,
  ShieldCheck,
  Stethoscope,
  Sun,
  UserCheck,
  Workflow,
  type LucideIcon
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { countRoles, type AgentRun } from '@/lib/agent-run'

type CompanyId = 'brightfold' | 'alder-finch' | 'kalinaw-clinic'
type DashboardTone = 'solar' | 'accounting' | 'clinic'
type ShowcaseTabId = 'overview' | 'swarms' | 'canvas' | 'kanban' | 'conversations' | 'analytics'

type ShowcaseTab = {
  id: ShowcaseTabId
  label: string
  shortLabel: string
  hash: string
  image?: string
  alt?: string
  title: string
  caption: string
  icon: LucideIcon
}

const BRIGHTFOLD_TABS: readonly ShowcaseTab[] = [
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
      "Replay Dana Whitlock's real Sales quote run step by step. Checking sends back unsupported claims twice, and Price check flags the stray $8,200 figure at the 2-fix limit before you review the draft.",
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

const ACCOUNTING_TABS: readonly ShowcaseTab[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    hash: 'home',
    image: '/images/accounting-dashboard/home.webp',
    alt: 'Alder and Finch Accounting dashboard overview showing 25 roles across 6 Philippine PFRS and BIR departments, weekly hand-offs, and Partner approvals',
    title: 'Partner command overview',
    caption:
      'Track all 25 sample roles (10 AI agents, 15 automations) across 6 Philippine PFRS & BIR departments including WTax (1601-C, 0619-E/1601-EQ, 1601-FQ), VAT (2550Q), 3% Percentage Tax (2551Q), and ITR (1701Q/1702Q).',
    icon: LayoutDashboard
  },
  {
    id: 'swarms',
    label: 'Swarms',
    shortLabel: 'Swarms',
    hash: 'flows',
    image: '/images/accounting-dashboard/workflows.webp',
    alt: 'Alder and Finch Accounting Taxation and BIR department swarm diagram showing AI agents, fixed BIR rule checks, Partner approval gate, and filing pack output',
    title: 'Accounting department swarms',
    caption:
      'Switch between Client Onboarding, Bookkeeping & AP/AR, Financial Statements (FS, Notes & Audit Report), Taxation & BIR, and AI Tax Consultant Advisory to inspect fixed n8n rule gates.',
    icon: Workflow
  },
  {
    id: 'canvas',
    label: 'n8n Canvas',
    shortLabel: 'Canvas',
    hash: 'task:tax-marco',
    image: '/images/accounting-dashboard/canvas.webp',
    alt: 'Alder and Finch Accounting per-task n8n workflow canvas showing the RR 10-2002 EAR cap send-back loop and disallowed input VAT check',
    title: 'RR 10-2002 EAR catch (₱69,000 disallowed)',
    caption:
      'Replay Harbourline Roasters Inc. Q3 tax review step by step. BIR tax & EAR check disallows ₱69,000 excess meals and ₱4,800 non-VAT input VAT, loops back to draft 2, and pauses at Partner.',
    icon: Play
  },
  {
    id: 'kanban',
    label: 'Task Board',
    shortLabel: 'Tasks',
    hash: 'kanban',
    image: '/images/accounting-dashboard/kanban.webp',
    alt: 'Alder and Finch Accounting task board showing active roles and a five-column engagement and BIR filing queue ending with Partner approval',
    title: 'Engagement & filing queue',
    caption:
      'Follow every 12% VAT proposal, period-end BIR batch (1601-C, 0619-E, 1601-EQ, 2550Q, 2551Q, 1701Q/1702Q), PFRS FS + Notes + Audit Report draft, and AI Tax Consultant reply from Queued to Partner approval.',
    icon: Kanban
  },
  {
    id: 'conversations',
    label: 'Conversations',
    shortLabel: 'Inbox',
    hash: 'chat',
    image: '/images/accounting-dashboard/conversations.webp',
    alt: 'Alder and Finch Accounting client conversations inbox showing Harbourline Roasters threads and draft replies in Philippine Peso',
    title: 'Client conversations',
    caption:
      'Review Harbourline Roasters Inc. threads alongside drafts grounded in Philippine Peso (₱) schedules, add a note, or take over any thread.',
    icon: MessagesSquare
  },
  {
    id: 'analytics',
    label: 'Analytics',
    shortLabel: 'Analytics',
    hash: 'numbers',
    image: '/images/accounting-dashboard/analytics.webp',
    alt: 'Alder and Finch Accounting analytics view with weekly hand-offs, average step times, department share donut chart, and compliance metrics',
    title: 'Weekly compliance metrics',
    caption:
      'Compare hand-offs against last week, check average step times, and track how many EAR, VAT, and duplicate-bill issues were caught before review.',
    icon: BarChart3
  }
]

const CLINIC_TABS: readonly ShowcaseTab[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    hash: 'home',
    image: '/images/clinic-dashboard/home.webp',
    alt: 'Kalinaw Dental and Aesthetics dashboard overview showing 20 roles across 5 clinic departments, weekly hand-offs, top checks, and Dr. Bianca Santos approvals',
    title: 'Medical Director overview',
    caption:
      'Track all 20 sample roles (10 AI agents, 10 automations) across 5 dental and aesthetics departments, weekly hand-offs, safety checks, and pending clinician approvals.',
    icon: LayoutDashboard
  },
  {
    id: 'swarms',
    label: 'Swarms',
    shortLabel: 'Swarms',
    hash: 'flows',
    image: '/images/clinic-dashboard/workflows.webp',
    alt: 'Kalinaw Dental and Aesthetics Patient Intake and Triage swarm diagram showing AI agents, fixed Clinical guard rule check, Medical Director approval gate, and WhatsApp draft output',
    title: 'Clinic department swarms',
    caption:
      'Switch between Patient Intake & Triage, Appointment & Recall, Billing & HMO, Post-Visit Care, and Inventory & Expiry to inspect fixed n8n clinical and pricing gates.',
    icon: Workflow
  },
  {
    id: 'canvas',
    label: 'n8n Canvas',
    shortLabel: 'Canvas',
    hash: 'task:intake-camille',
    image: '/images/clinic-dashboard/canvas.webp',
    alt: 'Kalinaw Dental and Aesthetics per-task n8n workflow canvas showing the coral Sent back clinical guardrail loop blocking diagnosis, antibiotic dosage, guarantees, and wrong veneer fee',
    title: 'Clinical guard blocks unsafe draft',
    caption:
      "Replay Camille Reyes's real intake triage run step by step. Clinical guard sends draft 1 back for diagnosis wording, 500mg amoxicillin advice, veneer guarantees, and a ₱15,000 fee mismatch before draft 2 clears with RA 10173 consent.",
    icon: Play
  },
  {
    id: 'kanban',
    label: 'Task Board',
    shortLabel: 'Tasks',
    hash: 'kanban',
    image: '/images/clinic-dashboard/kanban.webp',
    alt: 'Kalinaw Dental and Aesthetics task board showing active clinic roles and a five-column patient workflow queue ending with Dr. Bianca Santos approval',
    title: 'Clinic queue & approval gate',
    caption:
      'Follow every patient inquiry, chair booking with 15-minute sterilization buffers, HMO LOA verification, aftercare check-in, and reorder request from Queued to Needs you.',
    icon: Kanban
  },
  {
    id: 'conversations',
    label: 'Conversations',
    shortLabel: 'Inbox',
    hash: 'chat',
    image: '/images/clinic-dashboard/conversations.webp',
    alt: 'Kalinaw Dental and Aesthetics patient conversations inbox showing Camille Reyes WhatsApp triage thread and approved draft reply',
    title: 'Patient conversations',
    caption:
      'Review incoming WhatsApp patient threads beside drafts grounded in BGC rate-card pricing and RA 10173 consent notices, add an internal note, or take over any thread.',
    icon: MessagesSquare
  },
  {
    id: 'analytics',
    label: 'Analytics',
    shortLabel: 'Analytics',
    hash: 'numbers',
    image: '/images/clinic-dashboard/analytics.webp',
    alt: 'Kalinaw Dental and Aesthetics analytics view with weekly hand-offs comparison, average step times, department share donut chart, and message channels',
    title: 'Weekly clinic safety metrics',
    caption:
      'Compare weekly hand-offs against last week, inspect step times across all 5 clinic departments, and track how many clinical, fee, and HMO issues were caught before approval.',
    icon: BarChart3
  }
]

const BRIGHTFOLD_DEPT_STYLE: Record<string, { bg: string; color: string }> = {
  sales: { bg: '#d0ee7e', color: '#252523' },
  operations: { bg: '#252523', color: '#d0ee7e' },
  finance: { bg: '#fde2d8', color: '#a3341c' },
  marketing: { bg: '#fde7bd', color: '#7a4d06' },
  'customer-care': { bg: '#e4f3e5', color: '#2c6b39' }
}

const ACCOUNTING_DEPT_STYLE: Record<string, { bg: string; color: string }> = {
  onboarding: { bg: '#25344b', color: '#f4cbbd' },
  bookkeeping: { bg: '#1d6f52', color: '#ffffff' },
  'financial-statements': { bg: '#b8522e', color: '#ffffff' },
  taxation: { bg: '#c97b2b', color: '#1c2430' },
  'period-close': { bg: '#0f766e', color: '#ffffff' },
  advisory: { bg: '#475569', color: '#ffffff' }
}

const CLINIC_DEPT_STYLE: Record<string, { bg: string; color: string }> = {
  intake: { bg: '#0f766e', color: '#ffffff' },
  scheduling: { bg: '#c6ece5', color: '#13252a' },
  'billing-hmo': { bg: '#c85a32', color: '#ffffff' },
  'post-care': { bg: '#13252a', color: '#c6ece5' },
  inventory: { bg: '#e2e8ec', color: '#13252a' }
}

function DeptGlyph({ slug }: { slug: string }) {
  switch (slug) {
    case 'operations':
    case 'scheduling':
    case 'period-close':
      return <CalendarCheck className="h-4 w-4" aria-hidden="true" />
    case 'finance':
    case 'bookkeeping':
    case 'billing-hmo':
      return <Receipt className="h-4 w-4" aria-hidden="true" />
    case 'marketing':
      return <Megaphone className="h-4 w-4" aria-hidden="true" />
    case 'customer-care':
    case 'advisory':
      return <MessageCircle className="h-4 w-4" aria-hidden="true" />
    case 'onboarding':
      return <ClipboardList className="h-4 w-4" aria-hidden="true" />
    case 'financial-statements':
      return <BookOpen className="h-4 w-4" aria-hidden="true" />
    case 'taxation':
      return <Calculator className="h-4 w-4" aria-hidden="true" />
    case 'intake':
      return <Stethoscope className="h-4 w-4" aria-hidden="true" />
    case 'post-care':
      return <HeartPulse className="h-4 w-4" aria-hidden="true" />
    case 'inventory':
      return <PackageCheck className="h-4 w-4" aria-hidden="true" />
    default:
      return <PenLine className="h-4 w-4" aria-hidden="true" />
  }
}

let previewImagesWarmed = false

/** Warms all preview WebPs across Brightfold Solar, Alder & Finch Accounting, and Kalinaw Dental & Aesthetics so switching tabs never flashes blank. */
export function warmDashboardPreviewImages() {
  if (previewImagesWarmed || typeof window === 'undefined') return
  previewImagesWarmed = true

  for (const tab of [...BRIGHTFOLD_TABS, ...ACCOUNTING_TABS, ...CLINIC_TABS]) {
    if (!tab.image) continue
    const img = new window.Image()

    img.decoding = 'async'
    img.src = tab.image
  }
}

const LOGICAL_W = 1440
const LOGICAL_H = 900

function DashboardSkeletonUnderlay({ tone = 'solar' }: { tone?: DashboardTone }) {
  const styles =
    tone === 'accounting'
      ? {
          shell: 'bg-[#f3f5f8]',
          rail: 'bg-[#e5e9ef]',
          strong: 'bg-[#cbd2dc]',
          line: 'bg-[#d8dfe8]',
          pill: 'bg-[#f4cbbd]',
          card: 'bg-white'
        }
      : tone === 'clinic'
        ? {
            shell: 'bg-[#f3f5f8]',
            rail: 'bg-[#e2e8ec]',
            strong: 'bg-[#c4d0d6]',
            line: 'bg-[#d4e0e4]',
            pill: 'bg-[#c6ece5]',
            card: 'bg-white'
          }
        : {
            shell: 'bg-[#f1f0eb]',
            rail: 'bg-[#e7e5de]',
            strong: 'bg-[#d9d6ce]',
            line: 'bg-[#dfdcd5]',
            pill: 'bg-[#e2dfd7]',
            card: 'bg-[#e9e7e1]'
          }

  return (
    <div
      aria-hidden="true"
      className={`absolute inset-0 z-0 grid grid-cols-[18%_1fr] gap-3 p-3 sm:gap-4 sm:p-4 ${styles.shell}`}
    >
      <div className={`flex flex-col gap-2 rounded-xl p-2.5 sm:p-3 ${styles.rail}`}>
        <div className={`h-4 w-3/4 rounded ${styles.strong}`} />
        <div className={`mt-2 h-2.5 w-full rounded ${styles.line}`} />
        <div className={`h-2.5 w-5/6 rounded ${styles.line}`} />
        <div className={`h-2.5 w-4/5 rounded ${styles.line}`} />
        <div className={`h-2.5 w-2/3 rounded ${styles.line}`} />
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className={`h-5 w-1/3 rounded ${styles.line}`} />
          <div className={`h-5 w-1/5 rounded-full ${styles.pill}`} />
        </div>
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          <div className={`h-16 rounded-xl sm:h-20 ${styles.card}`} />
          <div className={`h-16 rounded-xl sm:h-20 ${styles.card}`} />
          <div className={`h-16 rounded-xl sm:h-20 ${styles.card}`} />
        </div>
        <div className={`min-h-0 flex-1 rounded-xl ${styles.card}`} />
      </div>
    </div>
  )
}

function ScaledDashboardFrame({
  basePath,
  hash,
  title,
  tone = 'solar'
}: {
  basePath: string
  hash: string
  title: string
  tone?: DashboardTone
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

  const frameBg = tone === 'solar' ? 'bg-[#f1f0eb]' : 'bg-[#f3f5f8]'

  const loaderBg =
    tone === 'accounting'
      ? 'bg-[#1c2430]/92'
      : tone === 'clinic'
        ? 'bg-[#13252a]/92'
        : 'bg-[#252523]/92'

  const loaderAccent =
    tone === 'accounting'
      ? 'text-[#f4cbbd]'
      : tone === 'clinic'
        ? 'text-[#c6ece5]'
        : 'text-[#d0ee7e]'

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
        className={`border-0 transition-opacity duration-200 ${frameBg} ${visible ? 'opacity-100' : 'opacity-0'}`}
        style={{
          width: `${LOGICAL_W}px`,
          height: `${LOGICAL_H}px`,
          transform: `scale(${scale})`,
          transformOrigin: 'top left'
        }}
      />

      {!visible && (
        <div
          className={`pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-white shadow-[0_12px_26px_-12px_rgba(0,0,0,0.5)] backdrop-blur-sm sm:right-4 sm:bottom-4 ${loaderBg}`}
        >
          <Loader2 className={`h-3.5 w-3.5 animate-spin ${loaderAccent}`} aria-hidden="true" />
          Loading live dashboard...
        </div>
      )}
    </div>
  )
}

export function AgentDashboardTeaser({
  runs,
  accountingRuns = [],
  clinicRuns = []
}: {
  runs: AgentRun[]
  accountingRuns?: AgentRun[]
  clinicRuns?: AgentRun[]
}) {
  const hasAccounting = accountingRuns.length > 0
  const hasClinic = clinicRuns.length > 0
  const showCompanySwitcher = hasAccounting || hasClinic
  const companyCount = 1 + (hasAccounting ? 1 : 0) + (hasClinic ? 1 : 0)
  const [activeCompany, setActiveCompany] = useState<CompanyId>('brightfold')
  const isAccounting = hasAccounting && activeCompany === 'alder-finch'
  const isClinic = hasClinic && activeCompany === 'kalinaw-clinic'
  const activeTone: DashboardTone = isClinic ? 'clinic' : isAccounting ? 'accounting' : 'solar'

  const currentRuns = isClinic ? clinicRuns : isAccounting ? accountingRuns : runs
  const { ai, automation } = countRoles(currentRuns)
  const totalBuilt = ai + automation
  const reduced = useReducedMotion()
  const tabListId = useId()

  const [activeTabId, setActiveTabId] = useState<ShowcaseTabId>('overview')
  const [liveMode, setLiveMode] = useState(false)

  const [loadedIdsByCompany, setLoadedIdsByCompany] = useState<
    Record<CompanyId, Partial<Record<ShowcaseTabId, boolean>>>
  >({ brightfold: {}, 'alder-finch': {}, 'kalinaw-clinic': {} })

  const [lastLoadedByCompany, setLastLoadedByCompany] = useState<Record<CompanyId, ShowcaseTabId | null>>({
    brightfold: null,
    'alder-finch': null,
    'kalinaw-clinic': null
  })

  const [underlayId, setUnderlayId] = useState<ShowcaseTabId | null>(null)

  const loadedIds = loadedIdsByCompany[activeCompany]
  const lastLoadedId = lastLoadedByCompany[activeCompany]

  const imgRefs = useRef<Partial<Record<string, HTMLImageElement | null>>>({})
  const activeTabIdRef = useRef<ShowcaseTabId>('overview')
  const activeCompanyRef = useRef<CompanyId>('brightfold')

  useEffect(() => {
    activeTabIdRef.current = activeTabId
    activeCompanyRef.current = activeCompany
  }, [activeCompany, activeTabId])

  const markLoaded = useCallback((company: CompanyId, id: ShowcaseTabId) => {
    setLoadedIdsByCompany(prev =>
      prev[company][id] ? prev : { ...prev, [company]: { ...prev[company], [id]: true } }
    )

    if (company === activeCompanyRef.current && id === activeTabIdRef.current) {
      setLastLoadedByCompany(prev => (prev[company] === id ? prev : { ...prev, [company]: id }))
    }
  }, [])

  useEffect(() => {
    warmDashboardPreviewImages()

    const alreadyComplete: { company: CompanyId; id: ShowcaseTabId }[] = []

    for (const [company, list] of [
      ['brightfold', BRIGHTFOLD_TABS],
      ['alder-finch', ACCOUNTING_TABS],
      ['kalinaw-clinic', CLINIC_TABS]
    ] as const) {
      for (const tab of list) {
        const el = imgRefs.current[`${company}-${tab.id}`]

        if (el && el.complete && el.naturalWidth > 0) {
          alreadyComplete.push({ company, id: tab.id })
        }
      }
    }

    if (alreadyComplete.length === 0) return

    let cancelled = false

    Promise.resolve().then(() => {
      if (cancelled) return

      for (const item of alreadyComplete) {
        markLoaded(item.company, item.id)
      }
    })

    return () => {
      cancelled = true
    }
  }, [markLoaded])

  const handleSelectCompany = (company: CompanyId) => {
    if (company === activeCompany) return
    setActiveCompany(company)
    setActiveTabId('overview')
    activeTabIdRef.current = 'overview'
    setLiveMode(false)
    setUnderlayId(null)
  }

  const handleSelectTab = (id: ShowcaseTabId) => {
    if (id === activeTabId) return

    if (loadedIds[activeTabId]) {
      setUnderlayId(activeTabId)
    } else if (lastLoadedId) {
      setUnderlayId(lastLoadedId)
    }

    if (loadedIds[id]) {
      setLastLoadedByCompany(prev => ({ ...prev, [activeCompany]: id }))
    }

    activeTabIdRef.current = id
    setActiveTabId(id)
  }

  const tabs = isClinic ? CLINIC_TABS : isAccounting ? ACCOUNTING_TABS : BRIGHTFOLD_TABS
  const activeTab = tabs.find(item => item.id === activeTabId) ?? tabs[0]
  const basePath = isClinic ? '/clinic-demo' : isAccounting ? '/accounting-demo' : '/agent-demo'
  const activeHref = `${basePath}#${activeTab.hash}`
  const activeLoaded = Boolean(loadedIds[activeTab.id])
  const deptStyles = isClinic ? CLINIC_DEPT_STYLE : isAccounting ? ACCOUNTING_DEPT_STYLE : BRIGHTFOLD_DEPT_STYLE

  const stats = [
    {
      value: String(totalBuilt),
      label: 'Built roles',
      note: isClinic
        ? `All ${currentRuns.length} clinic departments`
        : isAccounting
          ? `All ${currentRuns.length} PFRS & BIR depts`
          : `All ${currentRuns.length} solar departments`
    },
    {
      value: String(ai),
      label: 'AI agents',
      note: isClinic
        ? 'Triage, policy, draft, and check'
        : isAccounting
          ? 'Scope, research, draft, and check'
          : 'Read, research, draft, and check'
    },
    {
      value: String(automation),
      label: 'Automations',
      note: isClinic
        ? 'Safety, slots, HMO, and expiry'
        : isAccounting
          ? 'WTax, VAT, % Tax, ITR, FS tie-outs'
          : 'Prices, parts, permits, and dates'
    },
    {
      value: '15',
      label: 'Dashboard pages',
      note: 'Brain, swarms, schedules, governance'
    }
  ]

  const palette = isClinic
    ? {
        shell: 'border-[#d4e0e4] bg-[#f3f5f8] text-[#13252a] shadow-[0_18px_48px_-30px_rgba(19,37,42,0.28)]',
        ink: 'text-[#13252a]',
        muted: 'text-[#4b5d63]',
        brandPill: 'bg-[#0f766e] text-white',
        samplePill: 'bg-white text-[#4b5d63] shadow-[0_0_0_1px_#e2e8ec]',
        safePill: 'bg-[#e3f5f1] text-[#0b5a54]',
        primaryBtn: 'bg-[#13252a] text-white hover:bg-[#1d3840] focus-visible:outline-[#13252a]',
        accentBtn: 'bg-[#c6ece5] text-[#13252a] hover:bg-[#b1e4da] focus-visible:outline-[#0f766e]',
        statCard: 'border-[#d4e0e4] bg-white shadow-[0_1px_2px_rgba(19,37,42,0.05)]',
        tabBar: 'border-[#d4e0e4] bg-[#e0e8ea]',
        tabInactive: 'text-[#4b5d63] hover:text-[#13252a]',
        accentIcon: 'text-[#c85a32]',
        chrome: 'border-[#e2e8ec] bg-[#f8fafb]',
        chromeBorder: 'border-[#d4e0e4]',
        urlPill: 'border-[#e2e8ec] bg-white text-[#4b5d63]',
        modeTrack: 'border-[#d4e0e4] bg-[#edf2f4]',
        modeActive: 'bg-[#13252a] text-[#c6ece5]',
        linkBtn: 'border-[#d4e0e4] bg-white text-[#13252a] hover:bg-[#f0f6f5]',
        deptCard: 'border-[#e2e8ec] bg-white hover:border-[#c4d0d6] hover:shadow-[0_12px_24px_-18px_rgba(19,37,42,0.35)]',
        noticeBox: 'border-[#e2e8ec] bg-white/85 text-[#4b5d63]'
      }
    : isAccounting
      ? {
          shell: 'border-[#d8dfe8] bg-[#f3f5f8] text-[#1c2430] shadow-[0_18px_48px_-30px_rgba(28,36,48,0.28)]',
          ink: 'text-[#1c2430]',
          muted: 'text-[#525d6e]',
          brandPill: 'bg-[#1c2430] text-[#f4cbbd]',
          samplePill: 'bg-white text-[#525d6e] shadow-[0_0_0_1px_#e5e9ef]',
          safePill: 'bg-[#e2f5ea] text-[#166534]',
          primaryBtn: 'bg-[#1c2430] text-white hover:bg-[#2b3648] focus-visible:outline-[#1c2430]',
          accentBtn: 'bg-[#f4cbbd] text-[#1c2430] hover:bg-[#f0beac] focus-visible:outline-[#1c2430]',
          statCard: 'border-[#d8dfe8] bg-white shadow-[0_1px_2px_rgba(28,36,48,0.05)]',
          tabBar: 'border-[#d8dfe8] bg-[#e4e8ef]',
          tabInactive: 'text-[#525d6e] hover:text-[#1c2430]',
          accentIcon: 'text-[#b8522e]',
          chrome: 'border-[#e5e9ef] bg-[#f8fafc]',
          chromeBorder: 'border-[#d8dfe8]',
          urlPill: 'border-[#e5e9ef] bg-white text-[#525d6e]',
          modeTrack: 'border-[#d8dfe8] bg-[#eef1f5]',
          modeActive: 'bg-[#1c2430] text-[#f4cbbd]',
          linkBtn: 'border-[#d8dfe8] bg-white text-[#1c2430] hover:bg-[#f3f5f8]',
          deptCard: 'border-[#e5e9ef] bg-white hover:border-[#cbd2dc] hover:shadow-[0_12px_24px_-18px_rgba(28,36,48,0.35)]',
          noticeBox: 'border-[#e5e9ef] bg-white/85 text-[#525d6e]'
        }
      : {
          shell: 'border-[#e5e2d9] bg-[#f1f0eb] text-[#252523] shadow-[0_18px_48px_-30px_rgba(37,37,35,0.28)]',
          ink: 'text-[#252523]',
          muted: 'text-[#66645e]',
          brandPill: 'bg-[#252523] text-[#d0ee7e]',
          samplePill: 'bg-white text-[#66645e] shadow-[0_0_0_1px_#e9e7e1]',
          safePill: 'bg-[#e4f3e5] text-[#2c6b39]',
          primaryBtn: 'bg-[#252523] text-white hover:bg-[#3d3c39] focus-visible:outline-[#252523]',
          accentBtn: 'bg-[#d0ee7e] text-[#252523] hover:bg-[#c5e669] focus-visible:outline-[#252523]',
          statCard: 'border-[#e5e2d9] bg-white shadow-[0_1px_2px_rgba(37,37,35,0.04)]',
          tabBar: 'border-[#e2dfd7] bg-[#e7e5de]',
          tabInactive: 'text-[#5c5a54] hover:text-[#252523]',
          accentIcon: 'text-[#93a955]',
          chrome: 'border-[#e5e2d9] bg-[#f8f7f3]',
          chromeBorder: 'border-[#dcd9d0]',
          urlPill: 'border-[#e5e2d9] bg-white text-[#5c5a54]',
          modeTrack: 'border-[#e2dfd7] bg-[#efeee9]',
          modeActive: 'bg-[#252523] text-[#d0ee7e]',
          linkBtn: 'border-[#dcd9d0] bg-white text-[#252523] hover:bg-[#f1f0eb]',
          deptCard: 'border-[#e5e2d9] bg-white hover:border-[#cfccc4] hover:shadow-[0_12px_24px_-18px_rgba(37,37,35,0.35)]',
          noticeBox: 'border-[#e5e2d9] bg-white/80 text-[#66645e]'
        }

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0.01, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.24, ease: [0.2, 0.8, 0.2, 1] }}
      className={`mx-auto w-full max-w-6xl space-y-5 rounded-[28px] border p-4 transition-colors duration-200 sm:p-7 ${palette.shell}`}
    >
      {/* Industry switcher */}
      {showCompanySwitcher && (
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Sample company dashboards"
            className={`grid w-full grid-cols-1 gap-1 rounded-2xl border p-1 sm:inline-flex sm:w-auto sm:max-w-full sm:flex-wrap sm:items-center sm:rounded-full ${palette.tabBar}`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCompany === 'brightfold'}
              onClick={() => handleSelectCompany('brightfold')}
              className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-medium whitespace-nowrap transition-colors sm:justify-start sm:rounded-full sm:px-4 sm:text-[0.83rem] ${
                activeCompany === 'brightfold'
                  ? 'bg-[#252523] text-[#d0ee7e] shadow-[0_1px_3px_rgba(37,37,35,0.18)]'
                  : palette.tabInactive
              }`}
            >
              <Sun className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Brightfold Solar
            </button>
            {hasAccounting && (
              <button
                type="button"
                role="tab"
                aria-selected={isAccounting}
                onClick={() => handleSelectCompany('alder-finch')}
                className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-medium whitespace-nowrap transition-colors sm:justify-start sm:rounded-full sm:px-4 sm:text-[0.83rem] ${
                  isAccounting
                    ? 'bg-[#1c2430] text-[#f4cbbd] shadow-[0_1px_3px_rgba(28,36,48,0.18)]'
                    : palette.tabInactive
                }`}
              >
                <Calculator className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Alder &amp; Finch Accounting
              </button>
            )}
            {hasClinic && (
              <button
                type="button"
                role="tab"
                aria-selected={isClinic}
                onClick={() => handleSelectCompany('kalinaw-clinic')}
                className={`inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 text-xs font-medium whitespace-nowrap transition-colors sm:justify-start sm:rounded-full sm:px-4 sm:text-[0.83rem] ${
                  isClinic
                    ? 'bg-[#0f766e] text-white shadow-[0_1px_3px_rgba(19,37,42,0.2)]'
                    : palette.tabInactive
                }`}
              >
                <HeartPulse className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Kalinaw Dental &amp; Aesthetics
              </button>
            )}
          </div>
          <span className={`text-xs whitespace-nowrap ${palette.muted}`}>
            {companyCount} sample industries · 20 roles each
          </span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${palette.brandPill}`}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {isClinic
                ? 'Kalinaw Dental & Aesthetics'
                : isAccounting
                  ? 'Alder & Finch Accounting'
                  : 'Brightfold Solar'}
            </span>
            <span
              className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${palette.samplePill}`}
            >
              Sample data
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${palette.safePill}`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {isClinic
                ? 'RA 10173 consent · Doctor gate'
                : isAccounting
                  ? 'QBO read-only · Partner gate'
                  : 'Nothing sends without your yes'}
            </span>
          </div>

          <div className="space-y-1.5">
            <p className={`text-xs font-medium tracking-[0.12em] uppercase ${palette.muted}`}>
              Multi-AI Agentic Workflow System
            </p>
            <h3 className={`text-[clamp(1.55rem,3vw,2.25rem)] leading-[1.12] font-medium tracking-[-0.03em] ${palette.ink}`}>
              {isClinic
                ? `Explore the ${totalBuilt}-role clinic workflow dashboard`
                : isAccounting
                  ? `Explore the ${totalBuilt}-role Philippine accounting dashboard`
                  : `Explore the ${totalBuilt}-role company dashboard`}
            </h3>
            <p className={`max-w-[64ch] text-[0.95rem] leading-relaxed ${palette.muted}`}>
              {isClinic
                ? 'Sample BGC dental and aesthetics clinic setup covering patient triage, sterilization-buffered scheduling, HMO billing, aftercare recall, and expiry-checked inventory across all 14 views.'
                : isAccounting
                  ? 'Sample Philippine PFRS & BIR setup for Harbourline Roasters Inc. using Peso (₱) schedules, deterministic BIR checks, and Managing Partner sign-off across all 14 views.'
                  : 'Built by an AI Automation Specialist as a sample residential solar setup. Preview six screens below or switch to live mode to click through all 14 dashboard pages right here.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href={basePath}
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${palette.primaryBtn}`}
          >
            Open full dashboard
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link
            href={
              isClinic
                ? '/clinic-demo#task:intake-camille'
                : isAccounting
                  ? '/accounting-demo#task:tax-marco'
                  : '/agent-demo#task:sales-dana'
            }
            className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full px-5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${palette.accentBtn}`}
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {isClinic
              ? 'Watch clinical guard catch draft 1'
              : isAccounting
                ? 'Watch BIR check catch ₱69,000'
                : "Watch Dana's quote get fixed"}
          </Link>
        </div>
      </div>

      {/* 4-stat scope bar */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(stat => (
          <div key={stat.label} className={`rounded-2xl border px-4 py-3.5 ${palette.statCard}`}>
            <p className={`text-[1.9rem] leading-none font-medium tracking-[-0.04em] tabular-nums ${palette.ink}`}>
              {stat.value}
            </p>
            <p className={`mt-1.5 text-sm font-medium ${palette.ink}`}>{stat.label}</p>
            <p className={`mt-0.5 text-xs leading-snug ${palette.muted}`}>{stat.note}</p>
          </div>
        ))}
      </div>

      {/* 6-screen view switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Dashboard screens"
          className={`inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${palette.tabBar}`}
        >
          {tabs.map(item => {
            const Icon = item.icon
            const selected = item.id === activeTab.id

            return (
              <button
                key={`${activeCompany}-${item.id}`}
                type="button"
                role="tab"
                id={`${tabListId}-${activeCompany}-${item.id}`}
                aria-selected={selected}
                onClick={() => handleSelectTab(item.id)}
                className={`relative inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[0.84rem] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  selected ? palette.ink : palette.tabInactive
                }`}
              >
                {selected && (
                  <motion.span
                    layoutId={`portfolio-dashboard-tab-${activeCompany}`}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 460, damping: 36 }
                    }
                    className="absolute inset-0 rounded-full bg-white shadow-[0_1px_3px_rgba(28,36,48,0.12)]"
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

        <span className={`hidden items-center gap-1.5 text-xs sm:inline-flex ${palette.muted}`}>
          <Bot className={`h-3.5 w-3.5 ${palette.accentIcon}`} aria-hidden="true" />
          {liveMode ? 'Interactive mode active' : '6 crisp preview views · 14 pages live'}
        </span>
      </div>

      {/* Browser-framed dashboard showcase */}
      <div
        className={`overflow-hidden rounded-[22px] border bg-white shadow-[0_24px_60px_-34px_rgba(28,36,48,0.42)] ${palette.chromeBorder}`}
      >
        {/* Window Chrome Bar */}
        <div className={`flex items-center justify-between gap-3 border-b px-3.5 py-2.5 sm:px-4 ${palette.chrome}`}>
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-[#e39b92]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#e8cc7c]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#9cc486]" />
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-center">
            <span
              className={`inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-3 py-1 font-mono text-[11px] ${palette.urlPill}`}
            >
              <Monitor className={`h-3 w-3 shrink-0 ${palette.accentIcon}`} aria-hidden="true" />
              <span className="truncate">
                ramonvallejera.com{basePath}#{activeTab.hash}
              </span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Dashboard showcase mode"
              className={`hidden items-center gap-0.5 rounded-full border p-0.5 sm:inline-flex ${palette.modeTrack}`}
            >
              <button
                type="button"
                aria-pressed={!liveMode}
                onClick={() => setLiveMode(false)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  !liveMode
                    ? `bg-white ${palette.ink} shadow-[0_1px_2px_rgba(37,37,35,0.1)]`
                    : palette.muted
                }`}
              >
                Preview
              </button>
              <button
                type="button"
                aria-pressed={liveMode}
                onClick={() => setLiveMode(true)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  liveMode ? `${palette.modeActive} shadow-[0_1px_2px_rgba(37,37,35,0.14)]` : palette.muted
                }`}
              >
                Try live
              </button>
            </div>

            <Link
              href={activeHref}
              className={`inline-flex min-h-[30px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${palette.linkBtn}`}
            >
              <span className="hidden md:inline">Full screen</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 16:10 Viewport */}
        <div
          role="tabpanel"
          aria-labelledby={`${tabListId}-${activeCompany}-${activeTab.id}`}
          className={`relative aspect-[16/10] w-full overflow-hidden ${activeTone === 'solar' ? 'bg-[#f1f0eb]' : 'bg-[#f3f5f8]'}`}
        >
          {lastLoadedId === null && !activeLoaded && <DashboardSkeletonUnderlay tone={activeTone} />}

          {tabs.map(item => {
            const isActive = item.id === activeTab.id

            const isHoldover =
              !isActive && (item.id === underlayId || (!activeLoaded && item.id === lastLoadedId))

            const isVisible = isActive ? activeLoaded || lastLoadedId === null : isHoldover
            const zClass = isActive ? 'z-10' : isHoldover ? 'z-[5]' : 'z-0 pointer-events-none'

            return (
              <img
                key={`${activeCompany}-${item.id}`}
                ref={el => {
                  imgRefs.current[`${activeCompany}-${item.id}`] = el
                }}
                src={item.image}
                alt={isActive ? item.alt : ''}
                aria-hidden={!isActive || undefined}
                width={1600}
                height={1000}
                loading="eager"
                decoding="async"
                fetchPriority={isActive ? 'high' : 'low'}
                onLoad={() => markLoaded(activeCompany, item.id)}
                className={`absolute inset-0 h-full w-full object-cover object-top ${
                  isActive && !reduced ? 'transition-opacity duration-200 ease-out' : ''
                } ${zClass} ${isVisible ? 'opacity-100' : 'opacity-0'}`}
              />
            )
          })}

          {liveMode ? (
            <ScaledDashboardFrame
              key={`${activeCompany}-frame`}
              basePath={basePath}
              hash={activeTab.hash}
              title={
                isClinic
                  ? `Interactive Kalinaw Dental & Aesthetics Dashboard: ${activeTab.label}`
                  : isAccounting
                    ? `Interactive Alder & Finch Accounting Dashboard: ${activeTab.label}`
                    : `Interactive Brightfold Solar Agent Dashboard: ${activeTab.label}`
              }
              tone={activeTone}
            />
          ) : (
            <>
              {!activeLoaded && lastLoadedId !== null && (
                <div
                  className={`pointer-events-none absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium text-white shadow-sm backdrop-blur-sm sm:top-4 sm:right-4 ${
                    isClinic
                      ? 'bg-[#13252a]/90'
                      : isAccounting
                        ? 'bg-[#1c2430]/90'
                        : 'bg-[#252523]/90'
                  }`}
                >
                  <Loader2
                    className={`h-3 w-3 animate-spin ${
                      isClinic ? 'text-[#c6ece5]' : isAccounting ? 'text-[#f4cbbd]' : 'text-[#d0ee7e]'
                    }`}
                    aria-hidden="true"
                  />
                  Loading {activeTab.shortLabel}...
                </div>
              )}

              <button
                type="button"
                onClick={() => setLiveMode(true)}
                className={`z-20 hidden cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-white shadow-[0_14px_30px_-14px_rgba(0,0,0,0.65)] transition-transform hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-2 sm:absolute sm:right-4 sm:bottom-4 sm:inline-flex ${
                  isClinic
                    ? 'bg-[#13252a] hover:bg-[#1d3840] focus-visible:outline-[#13252a]'
                    : isAccounting
                      ? 'bg-[#1c2430] hover:bg-[#2b3648] focus-visible:outline-[#1c2430]'
                      : 'bg-[#252523] hover:bg-[#3a3936] focus-visible:outline-[#252523]'
                }`}
              >
                <Play
                  className={`h-3.5 w-3.5 ${
                    isClinic ? 'text-[#c6ece5]' : isAccounting ? 'text-[#f4cbbd]' : 'text-[#d0ee7e]'
                  }`}
                  aria-hidden="true"
                />
                Try live inside frame
              </button>
            </>
          )}
        </div>

        {/* Caption & Action Bar */}
        <div
          className={`flex flex-col gap-3 border-t bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 ${
            isClinic ? 'border-[#e2e8ec]' : isAccounting ? 'border-[#e5e9ef]' : 'border-[#e5e2d9]'
          }`}
        >
          <div className="min-w-0">
            <p className={`text-[0.98rem] font-medium ${palette.ink}`}>{activeTab.title}</p>
            <p className={`mt-0.5 max-w-[68ch] text-[0.86rem] leading-relaxed ${palette.muted}`}>
              {activeTab.caption}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {liveMode && (
              <button
                type="button"
                onClick={() => setLiveMode(false)}
                className={`inline-flex min-h-[38px] cursor-pointer items-center rounded-full border px-4 text-xs font-medium transition-colors ${palette.linkBtn}`}
              >
                Exit live view
              </button>
            )}
            <Link
              href={activeHref}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-colors ${palette.accentBtn}`}
            >
              Open {activeTab.shortLabel}
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      {/* 5-Department Quick-Jump Row */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {currentRuns.map(run => {
          const roleCount = countRoles([run])
          const style = deptStyles[run.slug] ?? Object.values(deptStyles)[0]

          return (
            <Link
              key={`${activeCompany}-${run.slug}`}
              href={`${basePath}#${run.slug}`}
              className={`group flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 transition-all hover:-translate-y-0.5 ${palette.deptCard}`}
            >
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                style={{ background: style.bg, color: style.color }}
              >
                <DeptGlyph slug={run.slug} />
              </span>
              <span className="min-w-0 flex-1">
                <b className={`block truncate text-[0.86rem] font-medium ${palette.ink}`}>{run.department}</b>
                <span className={`block truncate text-[11px] ${palette.muted}`}>
                  {roleCount.ai} AI · {roleCount.automation} auto
                </span>
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 shrink-0 text-[#9c9991] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-current"
                aria-hidden="true"
              />
            </Link>
          )
        })}
      </div>

      <p className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${palette.noticeBox}`}>
        <strong className={`font-medium ${palette.ink}`}>Sample data:</strong>{' '}
        {isClinic
          ? `Kalinaw Dental & Aesthetics is a fictional BGC clinic with sample patient Camille Reyes. All 5 clinical and operations departments are modeled as sample workflows covering ${totalBuilt} roles total (${ai} AI agents and ${automation} automations). No real patient records are connected, and nothing sends without doctor approval.`
          : isAccounting
            ? `Alder & Finch Accounting is a fictional Makati firm with sample client Harbourline Roasters Inc. (Marco Santos). All 5 Philippine PFRS & BIR departments are modeled as sample workflows covering ${totalBuilt} roles total (${ai} AI agents and ${automation} automations). QuickBooks Online stays read-only and nothing is filed with BIR or sent.`
            : `Brightfold Solar is a made-up residential solar company with sample customer Dana Whitlock. All 5 departments are modeled as interactive sample workflows covering ${totalBuilt} roles total (${ai} AI agents and ${automation} automations). Nothing runs against real customer data or sends without owner approval.`}
      </p>
    </motion.div>
  )
}
