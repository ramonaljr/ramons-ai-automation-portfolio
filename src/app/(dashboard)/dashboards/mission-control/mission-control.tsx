'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Bot,
  CalendarClock,
  Check,
  ChevronDown,
  Compass,
  CreditCard,
  Package,
  FileText,
  LayoutGrid,
  ListTodo,
  LockKeyhole,
  LogOut,
  MoreHorizontal,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Terminal,
  X
} from 'lucide-react'

import { rememberDashboard } from '@/lib/dashboard-home'
import { getSupabase } from '@/lib/supabase'
import { computeAgentOsSummary } from '@/lib/mission-control/agentos-metrics'
import { liveConnectorCount } from '@/lib/mission-control/connector-light'
import { boardDownLabel, boardOnlyDown, parseWorkerPollStatus } from '@/lib/mission-control/connection'
import { blockedOpenMissions } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import { missionControlSample } from '@/lib/mission-control/sample'
import { formatClock } from '@/lib/mission-control/time'
import { parseView, type View } from '@/lib/mission-control/views'

import { type AgentBoardTask } from './agent-board'
import './agentic-patterns.css'
import { AppearanceSettings, useMissionAppearance } from './appearance'
import { getSpringCurve, riseElement, runSweep } from './motion'
import { CommandDrawer } from './command-drawer'
import { CommandPalette } from './components/command-palette'
import { ConfirmCodeHost } from './components/confirm-code'
import { useMergedWaitingItems } from './components/waiting-on-you'
import { ConnectorsModal } from './connectors-modal'
import { MissionControlProvider, useMissionControl } from './mission-control-context'
import { RuntimeLimits } from './runtime-limits'
import { AgentsView } from './views/agents-view'
import { ConsoleView } from './views/console-view'
import { ContentView } from './views/content-view'
import { OverviewView } from './views/overview-view'
import { ScheduleView } from './views/schedule-view'
import { SubscriptionsView } from './views/subscriptions-view'
import { SuiteView } from './views/suite-view'
import { TasksView } from './views/tasks-view'
import './uistacks-bridge.css'

type Task = AgentBoardTask
type Overview = MissionControlOverview

const tasks: Task[] = missionControlSample.tasks.map(task => ({
  id: task.id,
  title: task.title,
  owner: task.assignee || 'Unassigned',
  status: task.status,
  description: task.body || 'No description provided.',
  evidence: 'Illustrative sample record'
}))


// 5 primary tabs stay in the bar; Content, Product Suite and Subscriptions live under More so desktop and
// mobile both fit cleanly without horizontal overflow or 8 cramped mobile cells.
const nav: { id: View; label: string; shortLabel: string; icon: typeof Sun }[] = [
  { id: 'overview', label: 'Overview', shortLabel: 'Home', icon: Sun },
  { id: 'tasks', label: 'Tasks', shortLabel: 'Tasks', icon: ListTodo },
  { id: 'console', label: 'Hermes', shortLabel: 'Hermes', icon: Terminal },
  { id: 'agents', label: 'Agents', shortLabel: 'Agents', icon: Bot },
  { id: 'schedule', label: 'Schedule', shortLabel: 'Plan', icon: CalendarClock },
  { id: 'content', label: 'Content', shortLabel: 'Docs', icon: FileText },
  { id: 'suite', label: 'Product Suite', shortLabel: 'Suite', icon: Package },
  { id: 'subscriptions', label: 'Subscriptions', shortLabel: 'Subs', icon: CreditCard }
]

const primaryNav = nav.slice(0, 5)
const moreNav = nav.slice(5)

function MissionShellInner({
  view,
  setView,
  selectedTask,
  setSelectedTask,
  overview,
  connection,
  liveTasks,
  openTask,
  appearance,
  reducedMotion,
  motionEnabled,
  taskDialog
}: {
  view: View
  setView: (v: View) => void
  selectedTask: Task | null
  setSelectedTask: (t: Task | null) => void
  overview: Overview | null
  connection: string
  liveTasks: Task[]
  openTask: (task: Task) => void
  appearance: ReturnType<typeof useMissionAppearance>['appearance']
  reducedMotion: boolean
  motionEnabled: boolean
  taskDialog: React.RefObject<HTMLDialogElement | null>
}) {
  const { missionsData, runtime, runtimeUnavailable, actionsInbox, roster, busy, refreshAll, selectMission, pulse } =
    useMissionControl()

  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [connectorsOpen, setConnectorsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [clock, setClock] = useState('')
  const [brandMenuOpen, setBrandMenuOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const brandMenuRef = useRef<HTMLDivElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const navPillRef = useRef<HTMLSpanElement>(null)
  const sweepRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const router = useRouter()

  const openMissionsCount = pulse.openMissions

  // The header count reads the same merged Waiting on you queue that #mc-waiting displays.
  const waitingQueue = useMergedWaitingItems()
  const waitingCount = waitingQueue.count

  // Agents online counts working and idle agents the way Overview and Agents do, sharing the lifted roster.
  const agentSummary = computeAgentOsSummary({ missionsData, runtime, overview, roster })
  const onlineAgentsCount = agentSummary.activeAgents + agentSummary.idleAgents
  const totalAgentsCount = agentSummary.collectives.length
  const enabledConnectorsCount = liveConnectorCount(actionsInbox?.connectors ?? [])

  // Signing in lands on the dashboard used last, so opening Mission Control makes it the next landing page.
  useEffect(() => {
    rememberDashboard('mission-control')
  }, [])

  useEffect(() => {
    if (shellRef.current) {
      shellRef.current.style.setProperty('--mc-spring', getSpringCurve())
    }
  }, [])

  useEffect(() => {
    const tick = () => {
      setClock(formatClock(new Date()))
    }

    tick()
    const timer = setInterval(tick, 1000)

    return () => clearInterval(timer)
  }, [])

  useLayoutEffect(() => {
    const movePill = () => {
      const nav = navRef.current
      const pill = navPillRef.current

      if (!nav || !pill) return
      const active = nav.querySelector<HTMLElement>("button[aria-current='page']")

      if (!active) return
      pill.style.left = `${active.offsetLeft}px`
      pill.style.width = `${active.offsetWidth}px`

      // Like the Client Desk: when the bar is narrower than its tabs, bring the open one into view.
      if (nav.scrollWidth > nav.clientWidth) {
        const left = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2

        nav.scrollTo({ left, behavior: reducedMotion ? 'auto' : 'smooth' })
      }
    }

    movePill()
    const raf = requestAnimationFrame(movePill)

    window.addEventListener('resize', movePill)
    void document.fonts?.ready.then(movePill)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', movePill)
    }
  }, [view, openMissionsCount, onlineAgentsCount, enabledConnectorsCount, reducedMotion])

  useEffect(() => {
    if (!motionEnabled || !mainRef.current) return

    runSweep(sweepRef.current)
    const root = mainRef.current

    const targets = Array.from(
      root.querySelectorAll<HTMLElement>(
        '.mc-workspace, .mc-cmdbar, .mc-page-heading, .mc-deck-section, .mc-panel, .mc-stats > button, .mc-department, .mc-mission-full, .mc-section-title, .agent-board-lane, .agent-board-card, [class*="aos-hero"], [class*="aos-kpi"], [class*="aos-card"], [class*="aos-panel"], .aos-agent-card, .aos-mini-stat, .aos-feed-item, .mc-ops-header, .mc-ops-kpi, .mc-ops-card, .mc-cron-timeline, .mc-studio-head, .mc-studio-kpi, .mc-studio-pane, .mc-terminal-shell, .mc-swarm-card, .mc-wizard-shell'
      )
    )

    let ioIdx = 0

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const target = entry.target as HTMLElement

          riseElement(target, 0.05 + Math.min(ioIdx++, 5) * 0.06, 24)
          observer.unobserve(target)
        }
      },
      { threshold: 0.06 }
    )

    let aboveIdx = 0

    for (const el of targets) {
      const rect = el.getBoundingClientRect()

      if (rect.top < window.innerHeight) {
        riseElement(el, Math.min(aboveIdx++, 8) * 0.06, 18)
      } else {
        observer.observe(el)
      }
    }

    return () => observer.disconnect()
  }, [view, motionEnabled])

  useEffect(() => {
    if (!brandMenuOpen && !moreOpen) return

    const onPointerDown = (event: MouseEvent) => {
      if (brandMenuOpen && brandMenuRef.current && !brandMenuRef.current.contains(event.target as Node)) {
        setBrandMenuOpen(false)
      }

      if (moreOpen && moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setMoreOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBrandMenuOpen(false)
        setMoreOpen(false)
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [brandMenuOpen, moreOpen])

  const openInbox = useCallback(() => {
    setMoreOpen(false)
    setView('overview')

    // Wait for the overview to render, then smoothly scroll and focus #mc-waiting.
    window.setTimeout(() => {
      const target = document.getElementById('mc-waiting') ?? document.getElementById('mc-inbox')

      if (!target) return
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
      target.focus({ preventScroll: true })
    }, 60)
  }, [reducedMotion, setView])

  useEffect(() => {
    window.addEventListener('mc-focus-waiting', openInbox)

    return () => window.removeEventListener('mc-focus-waiting', openInbox)
  }, [openInbox])

  const badgeFor = (id: View): string | null => {
    if (id === 'tasks' && openMissionsCount > 0) return String(openMissionsCount)
    if (id === 'agents' && totalAgentsCount > 0) return `${onlineAgentsCount}/${totalAgentsCount}`

    return null
  }

  // Until the first live check answers, the header says so instead of claiming everything is fine.
  const isChecking = !overview && connection === 'Checking connection'

  const isDegraded =
    !isChecking &&
    !(!runtimeUnavailable && boardOnlyDown(overview, runtime)) &&
    (runtimeUnavailable ||
    Boolean(overview?.stale) ||
    overview?.status === 'error' ||
    overview?.status === 'disconnected')

  // Systems can be up while work has stopped: blocked missions keep the pill from saying all is well.
  const blockedCount = blockedOpenMissions(missionsData?.missions ?? []).length
  const needsAttention = !isChecking && !isDegraded && blockedCount > 0

  const opState = isChecking ? 'checking' : isDegraded ? 'true' : needsAttention ? 'attention' : 'false'

  const opLabel = isChecking
    ? 'CHECKING SYSTEMS'
    : isDegraded
      ? 'DEGRADED'
      : needsAttention
        ? `${blockedCount} MISSION${blockedCount === 1 ? '' : 'S'} BLOCKED`
        : 'ALL SYSTEMS OPERATIONAL'

  const opTitle = isChecking
    ? 'Checking Hermes and telemetry'
    : isDegraded
      ? `Runtime or telemetry degraded · ${connection}`
      : needsAttention
        ? `Systems are up, but ${blockedCount} open mission${blockedCount === 1 ? ' is' : 's are'} blocked and need you`
        : 'All systems operational'

  const activeMoreItem = moreNav.find(item => item.id === view) ?? null

  async function handleSignOut() {
    setBrandMenuOpen(false)
    await getSupabase()?.auth.signOut()
    router.replace('/login')
  }

  const trimmed = search.trim().toLowerCase()

  const searchHits = trimmed
    ? (missionsData?.missions ?? [])
        .filter(
          m =>
            m.title.toLowerCase().includes(trimmed) ||
            m.objective.toLowerCase().includes(trimmed) ||
            m.assignments.some(
              a => a.title.toLowerCase().includes(trimmed) || a.department.toLowerCase().includes(trimmed)
            )
        )
        .slice(0, 6)
    : []

  return (
    <div
      ref={shellRef}
      className='mc mc-shell'
      data-wallpaper={appearance.wallpaper}
      data-tint={appearance.tint}
      data-motion={motionEnabled ? 'on' : 'off'}
      style={
        {
          '--mc-wall-dim': appearance.dim / 100,
          '--mc-frost': appearance.frost / 100,
          '--mc-gblur': `${appearance.blur}px`,
          ...(appearance.image ? { '--mc-wall-image': `url("${appearance.image}")` } : {})
        } as CSSProperties
      }
    >
      <div className='mc-wallpaper' aria-hidden='true' />

      <header className='mc-topbar'>
        <div className='mc-wrap mc-header-grid'>
          <div className='mc-brand-menu' ref={brandMenuRef}>
            <button
              type='button'
              className='mc-brand'
              aria-haspopup='menu'
              aria-expanded={brandMenuOpen}
              onClick={() => setBrandMenuOpen(open => !open)}
            >
              <span className='mc-logo' aria-hidden='true'>
                <Compass size={23} />
              </span>
              <span>
                <strong>Ramon Vallejera Jr.</strong>
                <small className='mc-brand-sub'>
                  Mission Control{' '}
                  <ChevronDown size={13} className={brandMenuOpen ? 'mc-chev open' : 'mc-chev'} aria-hidden='true' />
                </small>
              </span>
            </button>
            {brandMenuOpen ? (
              <div className='mc-brand-drop' role='menu' aria-label='Switch dashboard'>
                <a
                  role='menuitemradio'
                  aria-checked='false'
                  href='/dashboard'
                  onClick={() => {
                    rememberDashboard('client-desk')
                    setBrandMenuOpen(false)
                  }}
                >
                  <span>
                    <strong>Client desk</strong>
                    <small>Leads, Projects, Playbook, ROI &amp; Ideas</small>
                  </span>
                </a>
                <button
                  type='button'
                  role='menuitemradio'
                  aria-checked='true'
                  className='active'
                  onClick={() => {
                    setView('overview')
                    setBrandMenuOpen(false)
                  }}
                >
                  <span>
                    <strong>Mission Control</strong>
                    <small>AI organization &amp; operations</small>
                  </span>
                  <Check size={15} aria-hidden='true' />
                </button>
                <button type='button' role='menuitem' onClick={() => void handleSignOut()}>
                  <span>
                    <strong>Sign out</strong>
                    <small>Ends this session on this device</small>
                  </span>
                  <LogOut size={15} aria-hidden='true' />
                </button>
              </div>
            ) : null}
          </div>

          <div className='mc-nav-wrap' ref={moreMenuRef}>
            <nav ref={navRef} aria-label='Mission Control navigation' className='mc-nav'>
              <span className='mc-nav-pill' ref={navPillRef} aria-hidden='true' />
              {primaryNav.map(({ id, label, shortLabel, icon: Icon }) => {
                const badge = badgeFor(id)

                return (
                  <button
                    key={id}
                    type='button'
                    aria-label={label}
                    title={label}
                    onClick={event => {
                      setView(id)
                      setSelectedTask(null)
                      setMoreOpen(false)
                      event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                    }}
                    aria-current={view === id ? 'page' : undefined}
                  >
                    <Icon size={17} aria-hidden='true' />
                    <span className='mc-nav-label'>{label}</span>
                    <span className='mc-nav-short'>{shortLabel}</span>
                    {badge && <span className='mc-nav-badge'>{badge}</span>}
                  </button>
                )
              })}
              {(() => {
                const MoreIcon = activeMoreItem?.icon ?? MoreHorizontal
                const moreLabel = activeMoreItem ? activeMoreItem.label : 'More'
                const moreShort = activeMoreItem ? activeMoreItem.shortLabel : 'More'

                return (
                  <button
                    type='button'
                    className='mc-nav-more-btn'
                    aria-label={activeMoreItem ? `More (${activeMoreItem.label})` : 'More sections'}
                    title={activeMoreItem ? activeMoreItem.label : 'Content, Product Suite, Subscriptions'}
                    aria-haspopup='menu'
                    aria-expanded={moreOpen}
                    aria-current={activeMoreItem ? 'page' : undefined}
                    onClick={() => setMoreOpen(open => !open)}
                  >
                    <MoreIcon size={17} aria-hidden='true' />
                    <span className='mc-nav-label'>{moreLabel}</span>
                    <span className='mc-nav-short'>{moreShort}</span>
                    <ChevronDown size={13} className={moreOpen ? 'mc-chev open' : 'mc-chev'} aria-hidden='true' />
                  </button>
                )
              })()}
            </nav>
            {moreOpen && (
              <div className='mc-nav-more-menu' role='menu' aria-label='More sections'>
                {moreNav.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type='button'
                    role='menuitemradio'
                    aria-checked={view === id}
                    className={view === id ? 'active' : undefined}
                    onClick={() => {
                      setView(id)
                      setSelectedTask(null)
                      setMoreOpen(false)
                    }}
                  >
                    <span className='mc-nav-more-item-label'>
                      <Icon size={16} aria-hidden='true' />
                      <strong>{label}</strong>
                    </span>
                    {view === id && <Check size={15} aria-hidden='true' />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className='mc-top-right'>
            <button
              type='button'
              className='mc-cmd-apps-btn'
              onClick={() => setConnectorsOpen(true)}
              title='n8n apps that are configured here and active in n8n'
            >
              <Plug size={14} aria-hidden='true' />
              <span className='mc-apps-word'>Apps</span>
              {actionsInbox?.connectors?.length ? (
                <span>
                  {enabledConnectorsCount}/{actionsInbox.connectors.length}
                </span>
              ) : null}
            </button>
            <AppearanceSettings
              appearance={appearance}
              reducedMotion={reducedMotion}
              open={settingsOpen}
              onOpenChange={setSettingsOpen}
              title='Settings'
            >
              <RuntimeLimits />
            </AppearanceSettings>
            <Link href='/dashboards' className='mc-switch' aria-label='Switch dashboard' title='Switch dashboard'>
              <LayoutGrid size={18} aria-hidden='true' />
            </Link>
            <button
              type='button'
              className='mc-switch mc-signout'
              aria-label='Sign out'
              title='Sign out'
              onClick={() => void handleSignOut()}
            >
              <LogOut size={17} aria-hidden='true' />
            </button>
            <span className='mc-avatar-owner' aria-hidden='true'>
              RV
            </span>
          </div>
        </div>
        <div className='mc-sweep' ref={sweepRef} aria-hidden='true' />
      </header>

      <main ref={mainRef} className='mc-wrap mc-content'>
        <div className='mc-workspace'>
          <span>
            <LockKeyhole size={16} aria-hidden='true' />
            <span className='mc-private-label'>Private workspace</span>
            <span className='mc-private-short'>Private</span>
          </span>
          {/* System state lives here, beside the connection, so the top bar has room for labelled nav. */}
          <span className='mc-workspace-state'>
          {waitingCount > 0 && (
            <button
              type='button'
              className='mc-waiting-pill'
              title='Open Waiting on you on the Overview'
              onClick={openInbox}
            >
              {waitingCount} waiting on you
            </button>
          )}
          {needsAttention ? (

            // Blocked work is a place to go, not just a status: the pill opens the inbox.
            <button
              type='button'
              className='mc-op-pill'
              data-degraded={opState}
              title={`${opTitle}. Open Waiting on you.`}
              onClick={openInbox}
            >
              <span className='mc-op-dot' aria-hidden='true' />
              <span className='mc-op-label'>
                {opLabel}
                {clock ? ' ·' : ''}
              </span>
              {clock ? <span className='mc-op-clock'>{clock}</span> : null}
            </button>
          ) : (
            <span className='mc-op-pill' data-degraded={opState} role='status' title={opTitle} aria-label={opTitle}>
              <span className='mc-op-dot' aria-hidden='true' />
              <span className='mc-op-label'>
                {opLabel}
                {clock ? ' ·' : ''}
              </span>
              {clock ? <span className='mc-op-clock'>{clock}</span> : null}
            </span>
          )}
            <span className='mc-status' data-live={overview?.source === 'hermes' && !overview.stale} role='status'>
              <span aria-hidden='true' /> {connection}
            </span>
          </span>
        </div>

        <div className='mc-cmdbar'>
          <div className='mc-cmd-search-wrap'>
            <Search size={15} className='mc-cmd-search-icon' aria-hidden='true' />
            <input
              type='search'
              className='mc-cmd-search'
              placeholder='Search missions, departments, or tasks…'
              value={search}
              onFocus={() => setSearchOpen(true)}
              onBlur={() => setTimeout(() => setSearchOpen(false), 160)}
              onChange={e => {
                setSearch(e.target.value)
                setSearchOpen(true)
              }}
              aria-label='Search missions, departments, or tasks'
            />
            {searchOpen && trimmed && (
              <div className='mc-cmd-results' role='listbox'>
                {searchHits.length > 0 ? (
                  searchHits.map(hit => (
                    <button
                      key={hit.id}
                      type='button'
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        selectMission(hit.id)
                        setView('tasks')
                        setSearch('')
                        setSearchOpen(false)
                      }}
                    >
                      <strong>{hit.title}</strong>
                      <span>{hit.status.replaceAll('_', ' ')}</span>
                    </button>
                  ))
                ) : (
                  <p className='mc-note'>No matching missions.</p>
                )}
              </div>
            )}
          </div>

          <div className='mc-cmd-actions'>
            <button
              type='button'
              className='mc-cmd-new-btn'
              onClick={() => {
                setView('tasks')
                setTimeout(() => window.dispatchEvent(new Event('mc-open-create-mission')), 50)
              }}
            >
              <Plus size={15} aria-hidden='true' />
              <span>New mission</span>
            </button>
            <button
              type='button'
              className='mc-live-refresh'
              disabled={busy}
              onClick={() => void refreshAll()}
              title='Refresh live data'
            >
              <RefreshCw size={14} className={busy ? 'mc-spin' : undefined} aria-hidden='true' />
              <span className='mc-refresh-label'>Refresh</span>
            </button>
          </div>
        </div>

        <div key={view} className='mc-view'>
          {view === 'overview' && <OverviewView overview={overview} connection={connection} onNavigate={setView} />}
          {view === 'agents' && <AgentsView overview={overview} onNavigate={setView} />}
          {view === 'tasks' && (
            <TasksView overview={overview} sampleTasks={tasks} liveTasks={liveTasks} onOpenTask={openTask} />
          )}
          {view === 'schedule' && <ScheduleView onNavigate={setView} />}
          {view === 'content' && <ContentView />}
          {view === 'console' && <ConsoleView onNavigate={setView} />}
          {view === 'subscriptions' && <SubscriptionsView />}
          {view === 'suite' && <SuiteView onNavigate={setView} />}
        </div>
        <footer className='mc-footer'>Ramon AI Automation</footer>
      </main>

      <ConnectorsModal
        open={connectorsOpen}
        onClose={() => setConnectorsOpen(false)}
        onOpenSettings={() => setView('schedule')}
      />
      <CommandDrawer onNavigateMissions={() => setView('tasks')} />
      <CommandPalette views={nav} onNavigate={setView} />
      <ConfirmCodeHost />

      {selectedTask && (
        <dialog
          ref={taskDialog}
          className='mc-modal'
          aria-labelledby='mc-task-title'
          onClose={() => {
            setSelectedTask(null)
            const url = new URL(window.location.href)

            if (url.searchParams.has('task')) {
              url.searchParams.delete('task')
              window.history.pushState(null, '', url)
            }
          }}
          onClick={event => {
            if (event.target === event.currentTarget) taskDialog.current?.close()
          }}
        >
          <div className='mc-modal-body'>
            <button
              className='mc-modal-close'
              aria-label='Close task details'
              onClick={() => taskDialog.current?.close()}
            >
              <X size={19} />
            </button>
            <span className='mc-eyebrow'>
              {selectedTask.source === 'mission'
                ? 'MISSION ASSIGNMENT DETAIL'
                : selectedTask.source === 'hermes'
                  ? 'HERMES TASK DETAIL'
                  : 'SAMPLE TASK DETAIL'}
            </span>
            <h2 id='mc-task-title'>{selectedTask.title}</h2>
            <p>{selectedTask.description}</p>
            <dl>
              <div>
                <dt>STATUS</dt>
                <dd>
                  {selectedTask.rawStatus
                    ? selectedTask.rawStatus.replaceAll('_', ' ')
                    : selectedTask.status.replaceAll('_', ' ')}
                </dd>
              </div>
              <div>
                <dt>ASSIGNED TO</dt>
                <dd>{selectedTask.owner}</dd>
              </div>
              <div>
                <dt>
                  {selectedTask.source === 'mission'
                    ? 'MISSION CONTEXT'
                    : selectedTask.source === 'hermes'
                      ? 'BOARD DETAILS'
                      : 'SAMPLE EVIDENCE'}
                </dt>
                <dd>{selectedTask.evidence}</dd>
              </div>
              {(selectedTask.source === 'hermes' || selectedTask.source === 'mission') && (
                <>
                  <div>
                    <dt>DEPENDS ON</dt>
                    <dd>
                      {selectedTask.parents?.length
                        ? selectedTask.source === 'mission'
                          ? selectedTask.parents.join(', ')
                          : selectedTask.parents
                              .map(id => overview?.tasks.find(task => task.id === id)?.title || id)
                              .join(', ')
                        : 'None listed'}
                    </dd>
                  </div>
                  <div>
                    <dt>DEPENDENTS</dt>
                    <dd>
                      {selectedTask.children?.length
                        ? selectedTask.source === 'mission'
                          ? selectedTask.children.join(', ')
                          : selectedTask.children
                              .map(id => overview?.tasks.find(task => task.id === id)?.title || id)
                              .join(', ')
                        : 'None listed'}
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt>OUTPUT & NEXT OWNER</dt>
                <dd>
                  {selectedTask.source === 'mission'
                    ? selectedTask.outputSummary || 'No submitted artifact yet'
                    : selectedTask.source === 'hermes'
                      ? 'Not available in this snapshot'
                      : 'Not available in this preview'}
                </dd>
              </div>
            </dl>
            {selectedTask.source === 'mission' && selectedTask.missionId ? (
              <div className='mc-modal-actions'>
                <button
                  type='button'
                  className='mc-ops-primary-btn'
                  onClick={() => {
                    selectMission(selectedTask.missionId!)
                    taskDialog.current?.close()
                    window.dispatchEvent(new Event('mc-open-missions-tab'))
                  }}
                >
                  Open in Missions &amp; DAG
                </button>
                <p className='mc-note'>Live mission assignment synced from Mission Control.</p>
              </div>
            ) : (
              <p className='mc-note'>
                {selectedTask.source === 'hermes'
                  ? 'Read-only Hermes snapshot. Comments and external actions are not connected.'
                  : 'This task is illustrative. Comments and external actions are not connected.'}
              </p>
            )}
          </div>
        </dialog>
      )}
    </div>
  )
}

export function MissionControl() {
  const [view, setView] = useState<View>('overview')
  const [locationVersion, setLocationVersion] = useState(0)

  useEffect(() => {
    const syncView = () => {
      setLocationVersion(value => value + 1)
      setView(parseView(window.location.hash))
    }

    const navigate = (event: Event) => setView(parseView(String((event as CustomEvent<unknown>).detail)))

    syncView()
    window.addEventListener('popstate', syncView)
    window.addEventListener('hashchange', syncView)
    window.addEventListener('mc-navigate', navigate)

    return () => {
      window.removeEventListener('popstate', syncView)
      window.removeEventListener('hashchange', syncView)
      window.removeEventListener('mc-navigate', navigate)
    }
  }, [])
  const viewInitialized = useRef(false)

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [view])

  useEffect(() => {
    if (!viewInitialized.current) {
      viewInitialized.current = true

      return
    }

    if (window.location.hash.slice(1) === view) return

    const url = new URL(window.location.href)

    url.hash = view
    window.history.pushState(null, '', url)
  }, [view])
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [connection, setConnection] = useState('Checking connection')
  const [overview, setOverview] = useState<Overview | null>(null)
  const taskDialog = useRef<HTMLDialogElement>(null)
  const { appearance, reducedMotion, motionEnabled } = useMissionAppearance()

  useEffect(() => {
    if (selectedTask && !taskDialog.current?.open) taskDialog.current?.showModal()
  }, [selectedTask])



  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()

    async function load() {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        const response = await fetch('/api/mission-control/overview', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: 'no-store',
          signal: controller.signal
        })

        if (response.status === 401) {
          if (active) {
            setOverview(null)
            setConnection('Sign in to view the live overview')
          }

          return
        }

        if (!response.ok) throw new Error('Unavailable')
        const data: Overview = await response.json()

        if (active) {
          if (data.status === 'error' || data.status === 'disconnected') {
            setOverview(previous => (previous?.source === 'hermes' ? { ...previous, stale: true } : data))

            // The board bridge is down, but the worker may still be polling, so ask it before saying Hermes is offline.
            const worker = await fetch('/api/mission-control/runtime', {
              headers: token ? { Authorization: `Bearer ${token}` } : {},
              cache: 'no-store',
              signal: controller.signal
            })
              .then(result => (result.ok ? result.json() : null))
              .catch(() => null)

            if (active) setConnection(boardDownLabel(parseWorkerPollStatus(worker)))
          } else {
            setOverview(data)
            setConnection(
              data.source === 'hermes'
                ? data.stale
                  ? 'Hermes data stale'
                  : data.telemetry?.taskHistory === 'partial'
                    ? 'Hermes connected · partial history'
                    : 'Hermes connected'
                : 'Hermes · sample mode'
            )
          }
        }
      } catch {
        if (active) {
          setOverview(previous => (previous?.source === 'hermes' ? { ...previous, stale: true } : previous))
          setConnection('Live overview unavailable')
        }
      } finally {
        if (active) timer = setTimeout(() => void load(), 30_000)
      }
    }

    void load()

    return () => {
      active = false
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [])

  const liveTasks: Task[] =
    overview?.source === 'hermes'
      ? overview.tasks.map(t => ({
          id: t.id,
          title: t.title,
          parents: t.parents,
          children: t.children,
          owner: t.assignee || 'Unassigned',
          status: t.status,
          description: t.body || 'No task description available.',
          source: 'hermes',
          evidence: `Priority: ${t.priority ?? 'Not recorded'} · Blockers: ${t.blockers.length ? t.blockers.join(', ') : 'None listed'} · Review requested: ${t.reviewRequested ? 'Yes' : 'No'}`
        }))
      : []

  function openTask(task: Task) {
    setSelectedTask(task)

    if (task.id && task.source === 'hermes') {
      const url = new URL(window.location.href)

      url.searchParams.set('task', task.id)
      url.hash = 'tasks'
      window.history.pushState(null, '', url)
    }
  }

  useEffect(() => {
    if (view !== 'tasks' || overview?.source !== 'hermes') return
    const id = new URLSearchParams(window.location.search).get('task')
    const task = liveTasks.find(item => item.id === id)

    if (task) setSelectedTask(task)
    else if (!id && taskDialog.current?.open) taskDialog.current.close()

    // The task snapshot changes only when the overview changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, overview, locationVersion])

  return (
    <MissionControlProvider>
      <MissionShellInner
        view={view}
        setView={setView}
        selectedTask={selectedTask}
        setSelectedTask={setSelectedTask}
        overview={overview}
        connection={connection}
        liveTasks={liveTasks}
        openTask={openTask}
        appearance={appearance}
        reducedMotion={reducedMotion}
        motionEnabled={motionEnabled}
        taskDialog={taskDialog}
      />
    </MissionControlProvider>
  )
}
