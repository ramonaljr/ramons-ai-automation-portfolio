'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent } from 'react'

import dynamic from 'next/dynamic'
import { Tabs } from '@base-ui/react/tabs'
import { ChevronLeft, ChevronRight, Columns3, LayoutGrid } from 'lucide-react'
import {
  motion,
  scroll,
  useMotionValue,
  useMotionValueEvent,
  useTransform
} from 'motion/react'

import './work-cards.css'

import { EASE_ENTRANCE, EASE_STAGE } from '@/components/landing/tokens'
import type { CaseStudyMetadata } from '@/lib/case-studies'
import { SectionIntro } from '@/components/landing/section-intro'
import {
  CONTAINER,
  Cta,
  DISPLAY_FONT,
  ICON_STROKE,
  SECTION_ANCHOR,
  useInView,
  usePrefersReducedMotion
} from '@/components/landing/motion'
import { LazyCaseStudyModal, preloadCaseStudyModal } from '@/components/landing/lazy-case-study-modal'
import { WorkCanvas } from '@/components/landing/work-canvas'
import { jumpPageTo, scrollPageTo } from '@/components/landing/smooth-scroll'
import { orderWork, WORK_TONES, workViews } from '@/lib/work-views'
import { Ico, P } from '@/components/landing/work-icons'
import { ToolMark } from '@/components/landing/tool-stack-section'
import { toolNamed } from '@/lib/portfolio'
import { formatRunDate, RUN_LOGS } from '@/lib/run-logs'
import { SAMPLE_DEMOS } from '@/lib/sample-demos'

import { AgentDashboardTeaser, warmDashboardPreviewImages } from '@/components/landing/agent-team/agent-dashboard-teaser'
import { ACCOUNTING_RUNS } from '@/content/accounting-runs'
import { RUNS } from '@/content/agent-runs'
import { CLINIC_RUNS } from '@/content/clinic-runs'

const loadWebsites = () => import('@/components/landing/work-websites').then(m => m.WorkWebsites)

const WorkWebsites = dynamic(loadWebsites, {
  ssr: false,
  loading: () => (
    <div className='mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 lg:gap-7' aria-hidden='true'>
      {[0, 1, 2].map(card => (
        <div
          key={card}
          className='border-rule bg-surface-raised flex flex-col overflow-hidden rounded-2xl border'
        >
          <div className='bg-surface aspect-[16/10] w-full animate-pulse' />
          <div className='space-y-3 p-6'>
            <div className='bg-surface h-3 w-24 animate-pulse rounded' />
            <div className='bg-surface h-6 w-2/3 animate-pulse rounded' />
            <div className='bg-surface h-4 w-full animate-pulse rounded' />
          </div>
        </div>
      ))}
    </div>
  )
})

type WorkTab = 'automation' | 'websites' | 'agents'

/** Each tab's address on the page, used by the header's Portfolio menu. */
const WORK_HASHES: Record<string, WorkTab> = {
  '#work-automation': 'automation',
  '#work-websites': 'websites',
  '#work-agents': 'agents'
}

const WORK_BLURBS: Record<WorkTab, string> = {
  automation:
    'Each one starts with what a team was doing by hand, and ends with what runs instead. Pick a project to see both.',
  websites:
    'Websites that turn visitors into enquiries, with a CRM behind them so every lead has a next step. Open one and click around.',
  agents: 'AI agents and automations each doing one job, with a person approving what goes out.'
}

const WORK_LABELS: Record<string, string> = {
  'hr-evaluation-assistant': 'Applicant screening',
  'order-stock-check': 'Order stock check',
  'ai-appointment-setter': 'Appointment booking',
  'ai-prospecting-apollo': 'Sales prospecting',
  'ai-invoice-processing-approval': 'Invoice approval',
  'solar-lead-scoring-follow-up': 'Lead follow-up',
  'hotel-employee-onboarding': 'Employee onboarding',
  'ai-unpaid-invoice-reminders': 'Payment reminders',
  'airtable-crm-lead-engagement': 'Client pipeline',
  'gmail-attachment-filing': 'Document filing',
  'ai-customer-support-agent': 'WhatsApp support',
  'ai-content-repurposing': 'Content repurposing',
  'ai-meeting-notes-sops': 'Meeting notes',
  'weekly-business-report': 'Weekly reporting',
  'ai-review-replies': 'Review replies',
  'ai-proposal-builder': 'Client proposals'
}

const WORK_USE_CASES: Record<string, string> = {
  'hr-evaluation-assistant':
    'Every applicant screened against the job as they apply, then invited and booked for you.',
  'order-stock-check':
    'Every order checked against stock, then confirmed, flagged for restock, or held with a reason.',
  'ai-appointment-setter':
    'Callers book, move or cancel with an AI voice agent at any hour, and your calendar stays in step.',
  'ai-prospecting-apollo':
    'New decision-makers found, scored and researched, each with a grounded first email that waits for your approval.',
  'ai-invoice-processing-approval':
    'Every invoice matched to its PO and delivery record before anyone approves it in Slack, then posted to QuickBooks.',
  'solar-lead-scoring-follow-up':
    'Every enquiry answered in under a second, scored and assigned, and escalated if nobody follows up within 15 minutes.',
  'hotel-employee-onboarding':
    'One HR form sets up each new hire, then tasks, documents and check-ins are followed up for their first 30 days.',
  'ai-unpaid-invoice-reminders':
    'Overdue invoices chased by your own policy, every reply read, and all reminders stopped the moment a customer disputes.',
  'airtable-crm-lead-engagement':
    'Move a client card to a new stage, and its folder, follow-ups, nudges and emails happen on their own, exactly once.',
  'gmail-attachment-filing':
    'Label a client email once, and every attachment is named by AI, filed in Drive, logged, and confirmed to the sender.',
  'ai-customer-support-agent':
    'WhatsApp questions answered from your own policies and orders. Refunds always go to a person.',
  'ai-content-repurposing':
    'One article becomes drafts for LinkedIn, Facebook, X and email. You approve each one.',
  'ai-meeting-notes-sops':
    'Every call written up with its decisions and tasks, once a person has checked the draft.',
  'weekly-business-report':
    'Sales, finished jobs and ad results in one short report every Monday, approved by the owner before the team sees it.',
  'ai-review-replies':
    'Every review answered with a reply you approve, with bad ones and safety problems sent to you first as urgent alerts.',
  'ai-proposal-builder':
    'Rough visit notes turned into a proposal with three priced options, using your own price list and your approval.'
}

export const workLabel = (cs: CaseStudyMetadata) => WORK_LABELS[cs.slug] ?? cs.title

const workTags = (cs: CaseStudyMetadata) => {
  const platform = cs.platform?.trim()
  const tools = cs.integrations?.length ? cs.integrations : (cs.tools ?? [])

  return {
    platform,
    tools: tools.filter((tool, index) => {
      const normalized = tool.toLowerCase()

      return (
        normalized !== platform?.toLowerCase() && tools.findIndex(item => item.toLowerCase() === normalized) === index
      )
    })
  }
}

/**
 * The card's last test run: when each step finished, counted from the
 * trigger (src/lib/run-logs.ts). Builds that could not be re-run show their
 * steps untimed, and the head says so rather than leaving the times out
 * silently.
 */
function RunLogList({ slug, seen }: { slug: string; seen: boolean }) {
  const log = RUN_LOGS[slug]

  if (!log) return null

  const timed = log.steps.some(step => step.t !== undefined)

  // Some runs keep going after the last step listed. A total above it that did
  // not match its last time read as a mistake, so the end gets its own row.
  const last = log.steps[log.steps.length - 1]?.t

  const steps =
    timed && log.total !== undefined && last !== undefined && log.total > last
      ? [...log.steps, { label: 'Run finished', t: log.total }]
      : log.steps

  return (
    <div className='wk-log' data-seen={seen || undefined}>
      <p className='wk-log-head'>
        {timed && log.ranOn ? (
          <span>
            Test run · {formatRunDate(log.ranOn)}
            {log.scope && ` · ${log.scope}`}
          </span>
        ) : (
          <span>How a run goes</span>
        )}
      </p>
      <ol>
        {steps.map((step, index) => (
          <li key={step.label} style={{ '--i': index } as CSSProperties}>
            {step.t !== undefined ? (
              <span className='wk-log-t'>{step.t.toFixed(1)} s</span>
            ) : (
              <span className='wk-log-t' data-dot='' aria-hidden='true' />
            )}
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Moves the card's spotlight to the pointer. Written straight to the style so no frame re-renders. */
function trackSpotlight(event: PointerEvent<HTMLElement>) {
  const card = event.currentTarget
  const box = card.getBoundingClientRect()

  card.style.setProperty('--mx', `${event.clientX - box.left}px`)
  card.style.setProperty('--my', `${event.clientY - box.top}px`)
}

/**
 * The rail pins one screen, so a card taller than the window can never be
 * scrolled into view. Cards shrink to fit down to this height (work-cards.css);
 * shorter windows, and desktops zoomed in a long way, get the grid.
 */
const RAIL_FITS = '(min-width: 1024px) and (min-height: 620px)'

/** What the foot of the section calls each tab. */
const WORK_TABS: { id: WorkTab; next: string }[] = [
  { id: 'automation', next: 'See AI automations' },
  { id: 'websites', next: 'See websites and CRM' },
  { id: 'agents', next: 'See multi-AI systems' }
]

/** The project's slug, kept in the browser's history entry while its dialog is open. */
const STUDY_STATE = 'caseStudy'

/** Room for the floating nav above a toolbar the page is brought back to. */
const NAV_CLEARANCE = 96

type WorkCardProps = {
  cs: CaseStudyMetadata
  index: number

  /** The grid's own entrance, shared so the cards deal in sequence. */
  dealt: boolean
  reduced: boolean
  allLabs: boolean
  inRail?: boolean
  onOpen: () => void
}

/**
 * One project: its name, then its result.
 *
 * The name says what it is, then the figure, the largest thing on the card,
 * says what it does; the process map sits beside it as the evidence, small enough that
 * two projects share a row. The whole card is one control that opens the
 * case-study dialog, where the film, the other views, the demo run and the
 * source live. The card used to carry three of those as buttons of its own,
 * thirty buttons across ten cards, each one also inside the dialog.
 */
function WorkCard({ cs, index, dealt, reduced, allLabs, inRail, onOpen }: WorkCardProps) {
  // Hovers only count once the card has actually been on screen.
  const { ref, inView: seen } = useInView<HTMLLIElement>(0.25)

  // The map rests finished and each hover plays the run. Its first time on
  // screen it traces itself: the tiles stay put and only the connectors and
  // outlines play (WorkCanvas `trace`).
  const [replays, setReplays] = useState(0)

  const view = workViews(cs)[0]
  const outcome = cs.keyOutcome
  const tags = workTags(cs)
  const tone = WORK_TONES[cs.slug] ?? 'var(--accent)'
  const delay = inRail ? 0 : index * 0.08
  const showCard = inRail ? true : dealt

  return (
    <motion.li
      ref={ref}
      className={`wk-card ${inRail ? 'wk-card--rail' : ''}`}
      style={{ '--work-tone': tone } as CSSProperties}
      initial={inRail ? false : { opacity: 0, y: 28 }}
      animate={showCard ? { opacity: 1, y: 0 } : { opacity: 0, y: 28 }}
      transition={reduced || inRail ? { duration: 0 } : { duration: 0.7, delay, ease: EASE_ENTRANCE }}
      onPointerMove={trackSpotlight}
      onPointerEnter={event => {
        // Touch has no hover, and a tap is already opening the dialog.
        if (event.pointerType === 'mouse' && seen) setReplays(count => count + 1)
      }}
    >
      <div className='wk-grid'>
        <div className='wk-lead'>
          <p className='wk-context'>
            {cs.organisation ?? workLabel(cs)}
            {cs.sampleClient && <span> · Sample client</span>}
            {cs.sample && !allLabs && <span> · Demo project</span>}
          </p>

          {/* The stretched hit area lives on this button, so the whole card opens
            the dialog through one real control. */}
          <h3 className='wk-title'>
            <a
              href={`/case-study/${cs.slug}`}
              className='wk-select'
              onClick={event => {
                if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0) {
                  event.preventDefault()
                  onOpen()
                }
              }}
            >
              {cs.title ?? workLabel(cs)}
            </a>
          </h3>

          {outcome && (
            <p className='wk-outcome'>
              <strong style={{ fontFamily: DISPLAY_FONT }}>{outcome.value}</strong>
              <span>
                {outcome.label}
                <em>
                  {outcome.tested
                    ? 'in a test run'
                    : cs.sample
                      ? 'target outcome'
                      : cs.sampleClient
                        ? 'by design'
                        : 'real build'}
                </em>
              </span>
            </p>
          )}
        </div>

        {/* The map wipes open from the base, a beat after the card lands. */}
        {view && (
          <motion.div
            className='wk-frame'
            data-view={view.key}
            aria-hidden='true'
            initial={inRail ? false : { clipPath: 'inset(100% 0% 0% 0%)' }}
            animate={showCard ? { clipPath: 'inset(0% 0% 0% 0%)' } : { clipPath: 'inset(100% 0% 0% 0%)' }}
            transition={reduced || inRail ? { duration: 0 } : { duration: 0.5, delay: delay + 0.1, ease: EASE_STAGE }}
          >
            {view.key === 'canvas' ? (
              <WorkCanvas
                src={view.cardSrc ?? view.src}
                label={view.alt}
                idSuffix={`${cs.slug}-card`}
                run={replays}
                reduced={reduced}
                rest='static'
                trace={seen}
              />
            ) : (
              <img src={view.src} alt='' width={800} height={500} loading='lazy' className='wk-image' />
            )}
          </motion.div>
        )}

        <p className='wk-summary'>{WORK_USE_CASES[cs.slug] ?? cs.description}</p>

        <RunLogList slug={cs.slug} seen={seen} />

        <div className='wk-foot'>
          {/* The marks sit in ink until the card is hovered, so three brand
            colours do not compete with the card's own tone at rest. */}
          <p className='wk-stack'>
            {[tags.platform, ...tags.tools.slice(0, 2)]
              .filter((name): name is string => Boolean(name))
              .map(name => (
                <span key={name} className='wk-tool'>
                  <ToolMark tool={toolNamed(name)} size={14} />
                  {name}
                </span>
              ))}
          </p>
          <span className='wk-open' aria-hidden='true'>
            Open case study <Ico d={P.arrow} size={13} />
          </span>
        </div>
      </div>
    </motion.li>
  )
}

type ProjectGridProps = {
  studies: CaseStudyMetadata[]
  reduced: boolean
  allLabs: boolean
  onOpen: (cs: CaseStudyMetadata) => void
}

/**
 * The grid layout, as its own component so its on-screen watcher lives and
 * dies with the list. Held by the section, the watcher stayed on the first
 * grid after the rail replaced it, and every later grid (the Grid button, or
 * a filter with too few projects for the rail) never appeared.
 */
function ProjectGrid({ studies, reduced, allLabs, onOpen }: ProjectGridProps) {
  const { ref, inView } = useInView<HTMLUListElement>(0.06)

  // Fetch the dialog's code as the work arrives, so the first open is instant.
  useEffect(() => {
    if (inView) preloadCaseStudyModal()
  }, [inView])

  // Three to a row on desktop, two below that, phones included. A count that
  // would leave one card alone on the last row has the first card take a
  // full row instead, so the rest fill their rows (see work-cards.css).
  const featureAtTwo = studies.length % 2 === 1
  const featureAtThree = studies.length % 3 === 1

  return (
    <ul
      ref={ref}
      className='wk-gallery'
      data-feature-2={featureAtTwo || undefined}
      data-feature-3={featureAtThree || undefined}
    >
      {studies.map((cs, index) => (
        <WorkCard
          key={cs.slug}
          cs={cs}
          index={index}
          dealt={inView}
          reduced={reduced}
          allLabs={allLabs}
          onOpen={() => onOpen(cs)}
        />
      ))}
    </ul>
  )
}

export function ProjectsSection({ caseStudies }: { caseStudies: CaseStudyMetadata[] }) {
  const reduced = usePrefersReducedMotion()
  const [selected, setSelected] = useState<CaseStudyMetadata | null>(null)
  const [tab, setTab] = useState<WorkTab>('automation')

  // The dialog fills a phone's screen like a page, so Back has to close it.
  // Opening adds a history entry for the same address; Back leaves that entry,
  // and Forward returns to it and opens the project again.
  const studyHref = useRef<string | null>(null)

  const openStudy = (cs: CaseStudyMetadata) => {
    // Going back to an address with a hash makes the browser jump to that
    // anchor and drop focus, so the entry underneath gives its hash up first.
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }

    window.history.pushState({ ...window.history.state, [STUDY_STATE]: cs.slug }, '')
    studyHref.current = window.location.href
    setSelected(cs)
  }

  const closeStudy = () => {
    setSelected(null)
    if (window.history.state?.[STUDY_STATE]) window.history.back()
  }

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const slug = event.state?.[STUDY_STATE]

      setSelected(caseStudies.find(cs => cs.slug === slug) ?? null)

      // Next reads any Back as a page change and rebuilds the page, which lost
      // the reader's place and focus. Same address means only the dialog moved,
      // so it stops here; every other Back still reaches the router.
      if (studyHref.current === window.location.href) event.stopImmediatePropagation()
    }

    // Capture runs ahead of the router's own listener on the same window.
    window.addEventListener('popstate', onPop, true)

    return () => window.removeEventListener('popstate', onPop, true)
  }, [caseStudies])

  const [visitedTabs, setVisitedTabs] = useState<Partial<Record<WorkTab, boolean>>>({})

  // A link to a tab opens it. Clicks are read as well as the address, because
  // following the same link twice does not change the address.
  useEffect(() => {
    const show = (hash: string) => {
      const next = WORK_HASHES[hash]

      if (next) {
        setTab(next)
        setVisitedTabs(prev => ({ ...prev, [next]: true }))
      }
    }

    const onHash = () => show(window.location.hash)

    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null

      if (link && link.pathname === window.location.pathname) show(link.hash)
    }

    onHash()
    window.addEventListener('hashchange', onHash)
    document.addEventListener('click', onClick)

    return () => {
      window.removeEventListener('hashchange', onHash)
      document.removeEventListener('click', onClick)
    }
  }, [])
  const [viewMode, setViewMode] = useState<'rail' | 'grid'>('rail')
  const [isDesktop, setIsDesktop] = useState(false)
  const [metrics, setMetrics] = useState({ overflow: 0, trackHeight: 0 })

  const panTrackRef = useRef<HTMLDivElement>(null)
  const panStageRef = useRef<HTMLDivElement>(null)
  const panRailRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const mq = window.matchMedia(RAIL_FITS)
    const sync = () => setIsDesktop(mq.matches)

    sync()
    mq.addEventListener('change', sync)

    return () => mq.removeEventListener('change', sync)
  }, [])

  // Strongest first, in the order set by `WORK_ORDER`.
  const shown = useMemo(() => orderWork(caseStudies), [caseStudies])

  /** `null` is "all platforms" rather than a sentinel string. */
  const [platform, setPlatform] = useState<string | null>(null)

  const platforms = shown
    .reduce<{ name: string; count: number }[]>((all, cs) => {
      const name = cs.platform?.trim()

      if (!name) return all

      const seen = all.find(entry => entry.name === name)

      return seen ? all.map(e => (e === seen ? { ...e, count: e.count + 1 } : e)) : [...all, { name, count: 1 }]
    }, [])
    .sort((a, b) => b.count - a.count)

  const visible = platform ? shown.filter(cs => cs.platform?.trim() === platform) : shown

  const wantRail = viewMode === 'rail' && isDesktop && !reduced && visible.length > 2
  const [measuredKey, setMeasuredKey] = useState('')
  const currentKey = `${visible.length}-${platform ?? 'all'}`

  useEffect(() => {
    if (!wantRail) return

    const stage = panStageRef.current
    const rail = panRailRef.current

    if (!stage || !rail) return

    const measure = () => {
      // Hidden behind another tab: keep the last sizes until it is shown again.
      if (stage.clientWidth === 0) return

      const over = Math.max(0, Math.round(rail.scrollWidth - stage.clientWidth))

      // Two and a half screens carries all sixteen cards past at about 150px
      // of scroll each. The arrows and the grid are there for a slower look.
      const travel = Math.round(Math.min(over * 0.92, window.innerHeight * 2.5))

      setMeasuredKey(currentKey)
      setMetrics(prev =>
        prev.overflow === over && prev.trackHeight === travel ? prev : { overflow: over, trackHeight: travel }
      )
    }

    measure()
    const ro = new ResizeObserver(measure)

    ro.observe(stage)
    ro.observe(rail)
    window.addEventListener('resize', measure, { passive: true })

    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [wantRail, visible.length, platform, currentKey])

  const useRail = wantRail && (measuredKey !== currentKey || metrics.overflow > 48)

  // Tracked by hand rather than with `useScroll`, which looks for its target
  // once, when the section mounts. The first render is always the grid (the
  // screen width is only known afterwards), so the track did not exist yet and
  // the rail never moved. This starts, and restarts, whenever the rail is up.
  const panProgress = useMotionValue(0)

  useEffect(() => {
    const track = panTrackRef.current

    if (!wantRail || !track) return

    return scroll((_: number, info: { y: { progress: number } }) => panProgress.set(info.y.progress), {
      target: track,
      offset: ['start start', 'end end']
    })
  }, [wantRail, panProgress])

  const panX = useTransform(panProgress, [0, 1], [0, -metrics.overflow])

  /** Which end the rail is at, for the arrows. Changes only at the ends, so scrolling re-renders nothing. */
  const [railEnd, setRailEnd] = useState<'start' | 'end' | null>('start')

  useMotionValueEvent(panProgress, 'change', p => setRailEnd(p <= 0.002 ? 'start' : p >= 0.998 ? 'end' : null))

  useMotionValueEvent(panX, 'change', latest => {
    if (!useRail) return

    // Written straight to the element (scripts/verify-scrollcraft.mjs reads
    // it): as state it re-rendered all the cards on every scrolled frame.
    panStageRef.current?.setAttribute('data-sc-verify-state', `x:${Math.round(Math.abs(latest))}/${metrics.overflow}`)
  })

  // Where the last arrow press is gliding to, so a second press counts on from
  // there instead of from the half-way point it interrupts.
  const glide = useRef({ to: 0, at: 0 })

  const stepRail = (dir: -1 | 1) => {
    const track = panTrackRef.current
    const cards = [...(panRailRef.current?.querySelectorAll<HTMLElement>('.wk-card') ?? [])]

    if (!track || cards.length === 0 || metrics.overflow <= 0) return

    const now = performance.now()
    const from = now - glide.current.at < 900 ? glide.current.to : panProgress.get() * metrics.overflow

    // One stop per card, each lining a card up with the page's left edge.
    const stops = cards.map(card => Math.min(card.offsetLeft - cards[0].offsetLeft, metrics.overflow))

    const to =
      dir === 1 ? (stops.find(x => x > from + 4) ?? metrics.overflow) : (stops.findLast(x => x < from - 4) ?? 0)

    glide.current = { to, at: now }

    const top = track.getBoundingClientRect().top + window.scrollY
    const travel = Math.max(track.offsetHeight - window.innerHeight, 1)

    scrollPageTo(top + (to / metrics.overflow) * travel)
  }

  const onRailFocus = (event: FocusEvent<HTMLUListElement>) => {
    if (!useRail) return

    const card = (event.target as HTMLElement).closest<HTMLElement>('.wk-card')
    const track = panTrackRef.current
    const rail = panRailRef.current
    const stage = panStageRef.current

    if (!card || !track || !rail || !stage || metrics.overflow <= 0) return

    const desiredX = Math.min(
      metrics.overflow,
      Math.max(0, card.offsetLeft - (stage.clientWidth - card.offsetWidth) / 2)
    )

    const p = desiredX / metrics.overflow
    const top = track.getBoundingClientRect().top + window.scrollY
    const travel = Math.max(track.offsetHeight - window.innerHeight, 1)

    scrollPageTo(top + p * travel)
  }

  const allLabs = visible.length > 0 && visible.every(cs => cs.sample)

  // Fetch the dialog's code and sibling tab chunk as the work arrives, so the first open is instant.
  useEffect(() => {
    if (useRail) {
      preloadCaseStudyModal()
      void loadWebsites()
    }
  }, [useRail])

  // The rail's scroll track is several screens tall and the grid is not, so a
  // reader part-way along who swaps layouts would land in the middle of the
  // other one, or past it. Bring them back to the start of the work instead.
  const panelRef = useRef<HTMLDivElement>(null)
  const chosen = useRef(false)
  const lastRail = useRef(wantRail)

  useEffect(() => {
    const swapped = lastRail.current !== wantRail
    const byReader = chosen.current

    lastRail.current = wantRail
    chosen.current = false

    const panel = panelRef.current

    if (!swapped || !byReader || !panel) return

    const top = panel.getBoundingClientRect().top

    // The rail pins its own toolbar below the nav; the grid's needs the room.
    if (wantRail || top < NAV_CLEARANCE) {
      jumpPageTo(top + window.scrollY - (wantRail ? 0 : NAV_CLEARANCE))
    }
  }, [wantRail, viewMode, platform])

  // A link from another page (`/#services`) is followed while the work is still
  // the grid it first renders as. The rail is a different height, so everything
  // below it moves and the reader was left most of a screen past the section.
  // Once the rail has its size, land on the section again, instantly.
  const settled = useRef(false)

  useEffect(() => {
    if (settled.current || !wantRail || measuredKey !== currentKey) return

    settled.current = true

    const target = document.getElementById(window.location.hash.slice(1))

    // Only as the page opens: later (a window widened past 1024px, say) the
    // reader has chosen where to be.
    if (!target || performance.now() > 6000) return

    const clearance = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0

    jumpPageTo(target.getBoundingClientRect().top + window.scrollY - clearance)
  }, [wantRail, measuredKey, currentKey])

  const choosePlatform = (name: string | null) => {
    chosen.current = true
    setPlatform(name)
  }

  const chooseView = (mode: 'rail' | 'grid') => {
    chosen.current = true
    setViewMode(mode)
  }

  // The switcher at the foot of the section sends the reader back up to the
  // tabs, which are several screens above by then.
  const fromFoot = useRef(false)

  const switchFromFoot = (next: WorkTab) => {
    fromFoot.current = true
    setTab(next)
    setVisitedTabs(prev => ({ ...prev, [next]: true }))
  }

  useEffect(() => {
    if (!fromFoot.current) return

    fromFoot.current = false

    const button = document.getElementById(`work-${tab}`)

    if (!button) return

    const list = button.parentElement ?? button

    jumpPageTo(list.getBoundingClientRect().top + window.scrollY - NAV_CLEARANCE)
    button.focus({ preventScroll: true })
  }, [tab])

  const foot = (
    <div className='wk-foot-row'>
      <p>Want something like this for your business?</p>
      <div>
        <Cta href='#contact'>Book a free call</Cta>
        {WORK_TABS.filter(entry => entry.id !== tab).map(entry => (
          <button key={entry.id} type='button' className='work-filter' onClick={() => switchFromFoot(entry.id)}>
            {entry.next}
          </button>
        ))}
      </div>
    </div>
  )

  const toolbar = (
    <div className='work-toolbar'>
      {platforms.length > 1 && (
        <div className='work-filters' role='group' aria-label='Filter projects by automation platform'>
          <button
            type='button'
            className='work-filter'
            aria-pressed={platform === null}
            onClick={() => choosePlatform(null)}
          >
            <LayoutGrid size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
            All <b>{shown.length}</b>
          </button>
          {platforms.map(entry => (
            <button
              key={entry.name}
              type='button'
              className='work-filter'
              aria-pressed={platform === entry.name}
              onClick={() => choosePlatform(entry.name)}
            >
              <ToolMark tool={toolNamed(entry.name)} size={14} />
              {entry.name} <b>{entry.count}</b>
            </button>
          ))}
        </div>
      )}

      <div className='wk-view-controls'>
        {isDesktop && !reduced && visible.length > 2 && (
          <div className='wk-view-toggle' role='group' aria-label='Work layout'>
            <button
              type='button'
              aria-pressed={viewMode === 'rail'}
              onClick={() => chooseView('rail')}
              className='work-filter'
            >
              <Columns3 size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
              Scroll rail
            </button>
            <button
              type='button'
              aria-pressed={viewMode === 'grid'}
              onClick={() => chooseView('grid')}
              className='work-filter'
            >
              <LayoutGrid size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
              Grid <b>{visible.length}</b>
            </button>
          </div>
        )}

        {useRail && (
          <div className='wk-rail-arrows'>
            <button
              type='button'
              className='wk-rail-arrow'
              aria-label='Previous project'
              aria-disabled={railEnd === 'start'}
              onClick={() => stepRail(-1)}
            >
              <ChevronLeft size={15} strokeWidth={ICON_STROKE} aria-hidden='true' />
            </button>
            <button
              type='button'
              className='wk-rail-arrow'
              aria-label='Next project'
              aria-disabled={railEnd === 'end'}
              onClick={() => stepRail(1)}
            >
              <ChevronRight size={15} strokeWidth={ICON_STROKE} aria-hidden='true' />
            </button>
          </div>
        )}
      </div>

      {allLabs && (
        <p className='work-lab-note'>
          Every system below is a demo project, designed, built and run end to end. The figures are targets, not results
          measured with a client.
        </p>
      )}
    </div>
  )

  const tabList = (
    <Tabs.List className='wk-tabs' aria-label='Type of project'>
      <Tabs.Tab value='automation' id='work-automation' className='wk-tab'>
        AI Automation <b>{shown.length}</b>
      </Tabs.Tab>
      <Tabs.Tab
        value='websites'
        id='work-websites'
        className='wk-tab'
        onPointerEnter={() => void loadWebsites()}
        onFocus={() => void loadWebsites()}
      >
        Custom Web Development + CRM <b>{SAMPLE_DEMOS.length}</b>
      </Tabs.Tab>
      <Tabs.Tab
        value='agents'
        id='work-agents'
        className='wk-tab'
        onPointerEnter={() => warmDashboardPreviewImages()}
        onFocus={() => warmDashboardPreviewImages()}
      >
        Multi-AI Agentic Workflow System <b>3</b>
      </Tabs.Tab>
    </Tabs.List>
  )

  const otherPanels = (
    <>
      <Tabs.Panel value='websites' keepMounted className='wk-panel'>
        {(tab === 'websites' || visitedTabs.websites) && <WorkWebsites />}
      </Tabs.Panel>
      <Tabs.Panel value='agents' keepMounted className='wk-panel wk-panel--agents'>
        {(tab === 'agents' || visitedTabs.agents) && (
          <AgentDashboardTeaser runs={RUNS} accountingRuns={ACCOUNTING_RUNS} clinicRuns={CLINIC_RUNS} />
        )}
      </Tabs.Panel>
    </>
  )

  return (
    <Tabs.Root
      value={tab}
      onValueChange={value => {
        const next = value as WorkTab

        setTab(next)
        setVisitedTabs(prev => ({ ...prev, [next]: true }))
      }}
      render={<section />}
      id='portfolio'
      className={`${wantRail ? 'work-story-section wk-pan-section' : `${SECTION_ANCHOR} work-story-section`}`}
    >
      {wantRail ? (
        <>
          <div className={`${CONTAINER} w-full px-6 pt-16 pb-6 md:px-12 md:pt-24 lg:px-20`}>
            <SectionIntro
              tag='SELECTED WORK'
              margin=''
              titleClassName='display-xl mt-2 max-w-[18ch] text-[clamp(2.25rem,4.4vw,4rem)]'
              title='Business problems, designed as systems.'
              blurb={WORK_BLURBS[tab]}
            />
            {tabList}
          </div>

          <Tabs.Panel ref={panelRef} value='automation' keepMounted className='wk-panel'>
            <div
              ref={panTrackRef}
              className='wk-pan-track'
              style={useRail ? ({ height: `calc(100svh + ${metrics.trackHeight}px)` } as CSSProperties) : undefined}
            >
              <div
                ref={panStageRef}
                className={useRail ? 'wk-pan-stage' : 'wk-pan-stage wk-pan-stage--static'}
                data-sc-verify-state='x:0/0'
              >
                <div className={`${CONTAINER} w-full px-6 md:px-12 lg:px-20`}>
                  {toolbar}
                  {useRail && (
                    <div className='wk-pan-progress' aria-hidden='true'>
                      <motion.i style={{ scaleX: panProgress }} />
                    </div>
                  )}
                </div>

                <div className='wk-pan-viewport'>
                  <motion.ul
                    ref={panRailRef}
                    className='wk-pan-rail'
                    style={useRail ? { x: panX } : undefined}
                    onFocusCapture={onRailFocus}
                  >
                    {visible.map((cs, index) => (
                      <WorkCard
                        key={cs.slug}
                        cs={cs}
                        index={index}
                        dealt
                        reduced={reduced}
                        allLabs={allLabs}
                        inRail
                        onOpen={() => openStudy(cs)}
                      />
                    ))}
                  </motion.ul>
                </div>
              </div>
            </div>
          </Tabs.Panel>
          <div className={`${CONTAINER} wk-panel-pad w-full px-6 md:px-12 lg:px-20`}>
            {otherPanels}
            {foot}
          </div>
        </>
      ) : (
        <div className={CONTAINER}>
          <SectionIntro
            tag='SELECTED WORK'
            margin=''
            titleClassName='display-xl mt-2 max-w-[15ch] text-[clamp(2.55rem,5vw,4.8rem)]'
            title='Business problems, designed as systems.'
            blurb={WORK_BLURBS[tab]}
          />
          {tabList}

          <Tabs.Panel ref={panelRef} value='automation' keepMounted className='wk-panel'>
            {toolbar}

            <ProjectGrid studies={visible} reduced={reduced} allLabs={allLabs} onOpen={openStudy} />
          </Tabs.Panel>
          {otherPanels}
          {foot}
        </div>
      )}

      {/* Keyed by project, so each open starts on its first view without
          carrying the last one's choice over. */}
      <LazyCaseStudyModal key={selected?.slug ?? 'closed'} study={selected} onClose={closeStudy} />
    </Tabs.Root>
  )
}
