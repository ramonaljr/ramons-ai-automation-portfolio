'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { flushSync } from 'react-dom'
import {
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  ChevronDown,
  Compass,
  FileText,
  GitBranch,
  Home,
  LayoutGrid,
  ListTodo,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  X
} from 'lucide-react'
import { motion, MotionConfig } from 'motion/react'

import { rememberDashboard } from '@/lib/dashboard-home'
import { DASHBOARDS } from '@/lib/dashboards'
import { agentHeadcount, computeAgentOsSummary } from '@/lib/mission-control/agentos-metrics'
import { boardDownLabel, boardOnlyDown, parseWorkerPollStatus } from '@/lib/mission-control/connection'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import {
  formatViewHash,
  parsePipelineTab,
  parseView,
  parseWorkflowDept,
  parseWorkflowMissionId,
  type PipelineSubTab,
  type View
} from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { type AgentBoardTask } from './agent-board'
import { AppearanceSettings, useMissionAppearance } from './appearance'
import { CommandPalette } from './components/command-palette'
import { ConfirmCodeHost } from './components/confirm-code'
import { CreateMissionModal, type CreateMissionPreset } from './components/create-mission-modal'
import { McToastHost } from './components/tokari-ui'
import { usePipelineSnapshot } from './components/use-pipeline'
import { useMergedWaitingItems } from './components/waiting-on-you'
import type { McNavigateOptions, McViewProps } from './mc-view-types'
import { MissionControlProvider, useMissionControl } from './mission-control-context'
import { AgentsView } from './views/agents-view'
import { AnalyticsView } from './views/analytics-view'
import { AuditView } from './views/audit-view'
import { AutomationsView } from './views/automations-view'
import { ConversationsView } from './views/conversations-view'
import { HomeView } from './views/home-view'
import { IntegrationsView } from './views/integrations-view'
import { KnowledgeView } from './views/knowledge-view'
import { NotificationsView } from './views/notifications-view'
import { PipelineView } from './views/pipeline-view'
import { PromptsView } from './views/prompts-view'
import { SettingsView } from './views/settings-view'
import { TasksView } from './views/tasks-view'
import { WorkflowsView } from './views/workflows-view'

type Task = AgentBoardTask
type Overview = MissionControlOverview
type NavGroup = 'Work' | 'Set up' | 'Track' | 'System'

type NavItem = {
  id: View
  label: string
  group: NavGroup
  icon: typeof Home
}

const SIDEBAR_MIN_KEY = 'rv-mc-v2-sidebar-min'

const NAV_GROUPS: NavGroup[] = ['Work', 'Set up', 'Track', 'System']

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', group: 'Work', icon: Home },
  { id: 'pipeline', label: 'Pipeline', group: 'Work', icon: BriefcaseBusiness },
  { id: 'agents', label: 'Agents', group: 'Work', icon: Bot },
  { id: 'conversations', label: 'Conversations', group: 'Work', icon: MessageSquare },
  { id: 'workflows', label: 'Workflows', group: 'Work', icon: GitBranch },
  { id: 'tasks', label: 'Task Board', group: 'Work', icon: ListTodo },
  { id: 'knowledge', label: 'Knowledge', group: 'Set up', icon: BookOpen },
  { id: 'prompts', label: 'Prompts', group: 'Set up', icon: FileText },
  { id: 'integrations', label: 'Integrations', group: 'Set up', icon: Plug },
  { id: 'automations', label: 'Automations', group: 'Set up', icon: CalendarClock },
  { id: 'analytics', label: 'Analytics', group: 'Track', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', group: 'Track', icon: Bell },
  { id: 'audit', label: 'Audit log', group: 'Track', icon: ScrollText },
  { id: 'settings', label: 'Settings', group: 'System', icon: Settings }
]

const sidebarListeners = new Set<() => void>()
const colorSchemeMedia = '(prefers-color-scheme: dark)'

function subscribePrefersDark(listener: () => void) {
  const media = window.matchMedia(colorSchemeMedia)

  media.addEventListener('change', listener)

  return () => media.removeEventListener('change', listener)
}

function getPrefersDark() {
  return window.matchMedia(colorSchemeMedia).matches
}

function readInitialSidebarMin(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_MIN_KEY) === '1'
  } catch {
    return false
  }
}

function subscribeSidebarMin(listener: () => void) {
  sidebarListeners.add(listener)

  const onStorage = (event: StorageEvent) => {
    if (event.key === SIDEBAR_MIN_KEY) listener()
  }

  window.addEventListener('storage', onStorage)

  return () => {
    sidebarListeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

function MissionShellInner({
  view,
  pipelineTab,
  workflowMissionId,
  workflowDept,
  createMissionOpen,
  createMissionPreset,
  onCloseCreateMission,
  onNavigate,
  onPipelineTabChange,
  onWorkflowDeptChange,
  onOpenWorkflow,
  onOpenNewMission,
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
  pipelineTab: PipelineSubTab
  workflowMissionId: string | null
  workflowDept: string | null
  createMissionOpen: boolean
  createMissionPreset: CreateMissionPreset | null
  onCloseCreateMission: () => void
  onNavigate: (view: View, opts?: McNavigateOptions) => void
  onPipelineTabChange: (tab: PipelineSubTab) => void
  onWorkflowDeptChange: (dept: string) => void
  onOpenWorkflow: (missionId: string) => void
  onOpenNewMission: (preset?: CreateMissionPreset | null) => void
  selectedTask: Task | null
  setSelectedTask: (task: Task | null) => void
  overview: Overview | null
  connection: string
  liveTasks: Task[]
  openTask: (task: Task) => void
  appearance: ReturnType<typeof useMissionAppearance>['appearance']
  reducedMotion: boolean
  motionEnabled: boolean
  taskDialog: RefObject<HTMLDialogElement | null>
}) {
  const { missionsData, runtime, runtimeUnavailable, roster, busy, refreshAll, selectMission, pulse } =
    useMissionControl()

  const pipeline = usePipelineSnapshot()

  const sidebarMin = useSyncExternalStore(subscribeSidebarMin, readInitialSidebarMin, () => false)
  const prefersDark = useSyncExternalStore(subscribePrefersDark, getPrefersDark, () => false)

  const effectiveDark =
    appearance.tint === 'dark' || String(appearance.wallpaper) === 'obsidian' || (appearance.tint === 'auto' && prefersDark)

  const [drawerOpen, setDrawerOpen] = useState(false)
  const [brandMenuOpen, setBrandMenuOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  const brandMenuRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const waitingQueue = useMergedWaitingItems()
  const waitingCount = waitingQueue.count
  const openMissionsCount = pulse.openMissions

  const agentSummary = computeAgentOsSummary({ missionsData, runtime, overview, roster })
  const { online: onlineAgentsCount, total: totalAgentsCount } = agentHeadcount(agentSummary, roster)
  const activeRunsCount = (runtime?.profiles ?? []).reduce((sum, profile) => sum + profile.active.length, 0)
  const maxConcurrent = Math.max(1, runtime?.maxConcurrent ?? runtime?.settings?.maxConcurrent ?? 4)
  const capacityPct = Math.min(100, Math.round((activeRunsCount / maxConcurrent) * 100))

  useEffect(() => {
    rememberDashboard('mission-control')
  }, [])

  function toggleSidebarMin() {
    const next = !sidebarMin

    try {
      window.localStorage.setItem(SIDEBAR_MIN_KEY, next ? '1' : '0')
    } catch {
      /* ignore private mode */
    }

    sidebarListeners.forEach(listener => listener())
  }

  const menuItems = () => [...(brandMenuRef.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? [])]

  const openMenuByKey = (event: ReactKeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    flushSync(() => setBrandMenuOpen(true))
    menuItems()
      .at(event.key === 'ArrowDown' ? 0 : -1)
      ?.focus()
  }

  const moveInMenu = (event: ReactKeyboardEvent) => {
    const items = menuItems()
    const at = items.indexOf(document.activeElement as HTMLElement)

    const next = {
      ArrowDown: (at + 1) % items.length,
      ArrowUp: (at - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1
    }[event.key]

    if (next !== undefined) {
      event.preventDefault()
      items[next]?.focus()
    } else if (event.key === 'Escape') {
      // Close the menu only, not the phone drawer it sits in.
      event.stopPropagation()
      event.nativeEvent.stopImmediatePropagation()
      setBrandMenuOpen(false)
      brandMenuRef.current?.querySelector<HTMLElement>('.mc-v2-brand')?.focus()
    }
  }

  useEffect(() => {
    if (!brandMenuOpen && !drawerOpen) return

    const onPointerDown = (event: MouseEvent) => {
      if (brandMenuOpen && brandMenuRef.current && !brandMenuRef.current.contains(event.target as Node)) {
        setBrandMenuOpen(false)
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setBrandMenuOpen(false)
        setDrawerOpen(false)
      }
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)

    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [brandMenuOpen, drawerOpen])

  const openNotifications = useCallback(() => {
    setDrawerOpen(false)
    onNavigate('notifications')
  }, [onNavigate])

  useEffect(() => {
    window.addEventListener('mc-focus-waiting', openNotifications)

    return () => window.removeEventListener('mc-focus-waiting', openNotifications)
  }, [openNotifications])

  const badgeFor = (id: View): { text: string; warn?: boolean } | null => {
    if (id === 'tasks' && openMissionsCount > 0) return { text: String(openMissionsCount) }
    if (id === 'notifications' && waitingCount > 0) return { text: String(waitingCount), warn: true }

    if (id === 'agents' && totalAgentsCount > 0 && onlineAgentsCount < totalAgentsCount) {
      return { text: `${onlineAgentsCount}/${totalAgentsCount}` }
    }

    return null
  }

  const isChecking = !overview && connection === 'Checking connection'
  const isBoardOnlyDown = !runtimeUnavailable && boardOnlyDown(overview, runtime)

  const opState: 'checking' | 'paused' | 'partial' | 'stale' | 'down' | 'ok' = isChecking
    ? 'checking'
    : runtime?.dispatchPaused
      ? 'paused'
      : isBoardOnlyDown
        ? 'partial'
        : overview?.stale || runtime?.status === 'stale'
          ? 'stale'
          : runtimeUnavailable || overview?.status === 'error' || overview?.status === 'disconnected'
            ? 'down'
            : 'ok'

  const opLabel =
    opState === 'checking'
      ? 'Checking'
      : opState === 'paused'
        ? 'Paused'
        : opState === 'partial'
          ? 'Board offline · Worker ok'
          : opState === 'stale'
            ? 'Stale'
            : opState === 'down'
              ? 'Offline'
              : 'Connected'

  const opTitle = isChecking ? 'Checking Hermes' : `${opLabel} · ${connection}`

  async function handleSignOut() {
    setBrandMenuOpen(false)
    await getSupabase()?.auth.signOut()
    router.replace('/login')
  }

  const viewProps: McViewProps = {
    onNavigate,
    onOpenWorkflow,
    onOpenNewMission: () => onOpenNewMission(null),
    overview,
    connection,
    appearance,
    reducedMotion
  }

  return (
    <MotionConfig reducedMotion='user'>
      <div
        className={`mc mc-v2${sidebarMin ? ' mc-v2-min' : ''}${effectiveDark ? ' dark' : ''}`}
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

      {drawerOpen && <div className='mc-v2-backdrop' aria-hidden='true' onClick={() => setDrawerOpen(false)} />}

      <div className='mc-v2-shell'>
        <aside className={`mc-v2-aside${drawerOpen ? ' is-open' : ''}`} aria-label='Mission Control sidebar'>
          <div className='mc-v2-brand-wrap' ref={brandMenuRef}>
            <button
              type='button'
              className='mc-v2-brand'
              aria-haspopup='menu'
              aria-expanded={brandMenuOpen}
              onClick={() => setBrandMenuOpen(open => !open)}
              title='Switch dashboard'
              onKeyDown={openMenuByKey}
            >
              <span className='mc-v2-brand-mark' aria-hidden='true'>
                <Compass size={19} />
              </span>
              <span className='mc-v2-brand-copy'>
                <strong>Mission Control</strong>
                <small>
                  Ramon Vallejera Jr.
                  <ChevronDown
                    size={12}
                    className={`mc-v2-chev${brandMenuOpen ? ' is-open' : ''}`}
                    aria-hidden='true'
                  />
                </small>
              </span>
            </button>

            <button
              type='button'
              className='mc-v2-fold'
              onClick={toggleSidebarMin}
              aria-label={sidebarMin ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarMin ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {sidebarMin ? <PanelLeftOpen size={16} aria-hidden='true' /> : <PanelLeftClose size={16} aria-hidden='true' />}
            </button>

            <button
              type='button'
              className='mc-v2-aside-close'
              onClick={() => setDrawerOpen(false)}
              aria-label='Close navigation'
            >
              <X size={16} aria-hidden='true' />
            </button>

            {brandMenuOpen && (
              <div className='mc-v2-brand-drop' role='menu' aria-label='Switch dashboard' onKeyDown={moveInMenu}>
                {DASHBOARDS.map(dashboard => {
                  const current = dashboard.id === 'mission-control'

                  return (
                    <a
                      key={dashboard.id}
                      role='menuitemradio'
                      aria-checked={current}
                      className={current ? 'is-active' : undefined}
                      href={current ? '#home' : dashboard.href}
                      onClick={event => {
                        setBrandMenuOpen(false)

                        if (current) {
                          event.preventDefault()
                          onNavigate('home')
                          setDrawerOpen(false)
                        } else if (dashboard.remember) {
                          rememberDashboard(dashboard.remember)
                        }
                      }}
                    >
                      <span>
                        <strong>{dashboard.name}</strong>
                        <small>{dashboard.detail}</small>
                      </span>
                      {current && <Check size={15} aria-hidden='true' />}
                    </a>
                  )
                })}
                <Link role='menuitem' href='/dashboards' onClick={() => setBrandMenuOpen(false)}>
                  <span>
                    <strong>All dashboards</strong>
                  </span>
                  <LayoutGrid size={15} aria-hidden='true' />
                </Link>
                <button type='button' role='menuitem' onClick={() => void handleSignOut()}>
                  <span>
                    <strong>Sign out</strong>
                  </span>
                  <LogOut size={15} aria-hidden='true' />
                </button>
              </div>
            )}
          </div>

          <nav className='mc-v2-nav' aria-label='Mission Control navigation'>
            {NAV_GROUPS.map(group => {
              const items = NAV_ITEMS.filter(item => item.group === group)

              return (
                <div key={group} className='mc-v2-nav-group'>
                  <span className='mc-v2-nav-heading'>{group}</span>
                  {items.map(({ id, label, icon: Icon }) => {
                    const badge = badgeFor(id)
                    const active = view === id

                    return (
                      <button
                        key={id}
                        type='button'
                        className='mc-v2-nav-item'
                        title={label}
                        aria-label={label}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          onNavigate(id)
                          setSelectedTask(null)
                          setDrawerOpen(false)
                        }}
                      >
                        {active && (
                          <motion.span
                            layoutId='mc-nav-pill'
                            className='mc-v2-nav-pill'
                            transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                            aria-hidden='true'
                          />
                        )}
                        <Icon size={17} aria-hidden='true' />
                        <span className='mc-v2-nav-label'>{label}</span>
                        {badge && (
                          <span className={`mc-v2-nav-badge${badge.warn ? ' is-warn' : ''}`}>{badge.text}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </nav>

          <div className='mc-v2-aside-foot'>
            <div className='mc-v2-pulse-foot' data-state={opState}>
              <div className='mc-v2-pulse-head'>
                <span className='mc-v2-pulse-status'>
                  <i aria-hidden='true' />
                  <strong>Hermes</strong>
                </span>
                <span className='mc-v2-pulse-label'>{opLabel}</span>
              </div>

              <div className='mc-v2-pulse-cap'>
                <div className='mc-v2-pulse-cap-meta'>
                  <span>Active runs</span>
                  <span>
                    {activeRunsCount}/{maxConcurrent}
                  </span>
                </div>
                <div className='mc-v2-pulse-bar' aria-hidden='true'>
                  <span style={{ width: `${capacityPct}%` }} />
                </div>
              </div>

              <div className='mc-v2-pulse-stats'>
                <span>
                  <strong>{openMissionsCount}</strong> open
                </span>
                <span>
                  <strong>{waitingCount}</strong> waiting
                </span>
              </div>

              <a
                href='/dashboard'
                className='mc-v2-pulse-desk'
                onClick={() => rememberDashboard('client-desk')}
              >
                <span>Client Desk</span>
                <ArrowUpRight size={13} aria-hidden='true' />
              </a>
            </div>
          </div>
        </aside>

        <div className='mc-v2-main-col'>
          <header className='mc-v2-topbar'>
            <div className='mc-v2-topbar-left'>
              <button
                type='button'
                className='mc-v2-menu-btn'
                onClick={() => setDrawerOpen(true)}
                aria-label='Open navigation menu'
              >
                <Menu size={18} aria-hidden='true' />
              </button>

              <button
                type='button'
                className='mc-v2-cmd-trigger'
                onClick={() => setPaletteOpen(true)}
                aria-label='Search missions, leads, agents, tools, or actions (Cmd+K)'
                aria-keyshortcuts='Meta+K Control+K'
              >
                <Search size={15} aria-hidden='true' />
                <span className='mc-v2-cmd-placeholder'>Search missions, leads, agents, tools…</span>
                <kbd className='mc-v2-kbd'>⌘K</kbd>
              </button>
            </div>

            <div className='mc-v2-topbar-right'>
              <button
                type='button'
                className='mc-v2-conn'
                data-state={opState}
                title={opTitle}
                onClick={() => onNavigate('settings')}
              >
                <i aria-hidden='true' />
                <span className='mc-v2-conn-text'>{opLabel}</span>
              </button>

              <button
                type='button'
                className='mc-v2-icon-btn'
                onClick={openNotifications}
                aria-label={waitingCount > 0 ? `Notifications (${waitingCount} waiting)` : 'Notifications'}
                title={waitingCount > 0 ? `${waitingCount} waiting on you` : 'Notifications'}
              >
                <Bell size={17} aria-hidden='true' />
                {waitingCount > 0 && <span className='mc-v2-bell-badge'>{waitingCount > 99 ? '99+' : waitingCount}</span>}
              </button>

              <AppearanceSettings
                appearance={appearance}
                reducedMotion={reducedMotion}
                open={appearanceOpen}
                onOpenChange={setAppearanceOpen}
                title='Wallpaper & glass'
              />

              <button
                type='button'
                className='mc-v2-btn is-primary mc-v2-new-btn'
                onClick={() => onOpenNewMission(null)}
                aria-label='New mission'
              >
                <Plus size={15} aria-hidden='true' />
                <span className='mc-v2-cta-label'>New mission</span>
              </button>

              <button
                type='button'
                className='mc-v2-icon-btn'
                disabled={busy}
                onClick={() => void refreshAll()}
                aria-label='Refresh data'
                title='Refresh data'
              >
                <RefreshCw size={15} className={busy ? 'mc-v2-spin' : undefined} aria-hidden='true' />
              </button>

              <span className='mc-v2-avatar' aria-label='Ramon Vallejera Jr.' title='Ramon Vallejera Jr.'>
                RV
              </span>
            </div>
          </header>

          <main className='mc-v2-content'>
            <motion.div
              key={view}
              className='mc-v2-view'
              initial={motionEnabled ? { opacity: 0, y: 8 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: motionEnabled ? 0.24 : 0, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {view === 'home' && <HomeView {...viewProps} />}
              {view === 'pipeline' && (
                <PipelineView
                  initialTab={pipelineTab}
                  onOpenWorkflow={onOpenWorkflow}
                  onTabChange={onPipelineTabChange}
                />
              )}
              {view === 'agents' && <AgentsView overview={overview} onNavigate={onNavigate} />}
              {view === 'conversations' && <ConversationsView {...viewProps} />}
              {view === 'workflows' && (
                <WorkflowsView
                  {...viewProps}
                  initialMissionId={workflowMissionId}
                  initialDept={workflowDept}
                  onDeptChange={onWorkflowDeptChange}
                />
              )}
              {view === 'tasks' && (
                <TasksView
                  overview={overview}
                  liveTasks={liveTasks}
                  onOpenTask={openTask}
                  onOpenWorkflow={onOpenWorkflow}
                  onNavigate={onNavigate}
                  createMissionSignal={0}
                />
              )}
              {view === 'knowledge' && <KnowledgeView {...viewProps} />}
              {view === 'prompts' && <PromptsView {...viewProps} />}
              {view === 'integrations' && <IntegrationsView {...viewProps} />}
              {view === 'automations' && <AutomationsView {...viewProps} />}
              {view === 'analytics' && <AnalyticsView {...viewProps} />}
              {view === 'notifications' && <NotificationsView {...viewProps} />}
              {view === 'audit' && <AuditView {...viewProps} />}
              {view === 'settings' && <SettingsView {...viewProps} />}
            </motion.div>
          </main>
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        views={NAV_ITEMS}
        missions={missionsData?.missions ?? []}
        leads={pipeline.snapshot?.leads ?? []}
        roster={roster}
        onNavigate={onNavigate}
        onOpenWorkflow={onOpenWorkflow}
        onOpenNewMission={() => onOpenNewMission(null)}
      />
      <CreateMissionModal
        open={createMissionOpen}
        preset={createMissionPreset}
        onClose={onCloseCreateMission}
      />
      <ConfirmCodeHost />
      <McToastHost />

      {selectedTask && (
        <dialog
          ref={taskDialog}
          className='mc-modal mc-v2-modal'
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
              type='button'
              className='mc-modal-close'
              aria-label='Close task details'
              onClick={() => taskDialog.current?.close()}
            >
              <X size={18} />
            </button>
            <span className='mc-v2-eyebrow'>
              {selectedTask.source === 'mission'
                ? 'Mission assignment detail'
                : selectedTask.source === 'hermes'
                  ? 'Hermes task detail'
                  : 'Sample task detail'}
            </span>
            <h2 id='mc-task-title'>{selectedTask.title}</h2>
            <p>{selectedTask.description}</p>
            <dl style={{ display: 'grid', gap: 10, margin: 0 }}>
              <div>
                <dt className='mc-v2-eyebrow'>Status</dt>
                <dd style={{ margin: 0 }}>
                  {(selectedTask.rawStatus ?? selectedTask.status).replaceAll('_', ' ')}
                </dd>
              </div>
              <div>
                <dt className='mc-v2-eyebrow'>Assigned to</dt>
                <dd style={{ margin: 0 }}>{selectedTask.owner}</dd>
              </div>
              <div>
                <dt className='mc-v2-eyebrow'>Context</dt>
                <dd style={{ margin: 0 }}>{selectedTask.evidence}</dd>
              </div>
              {selectedTask.outputSummary && (
                <div>
                  <dt className='mc-v2-eyebrow'>Output</dt>
                  <dd style={{ margin: 0 }}>{selectedTask.outputSummary}</dd>
                </div>
              )}
            </dl>
            {selectedTask.source === 'mission' && selectedTask.missionId && (
              <div className='mc-actions'>
                <button
                  type='button'
                  className='mc-v2-btn is-primary'
                  onClick={() => {
                    const missionId = selectedTask.missionId!

                    selectMission(missionId)
                    taskDialog.current?.close()
                    onOpenWorkflow(missionId)
                  }}
                >
                  Open workflow
                </button>
              </div>
            )}
          </div>
        </dialog>
      )}
    </div>
    </MotionConfig>
  )
}

function applyLegacyTabIntent(hash: string) {
  const lower = hash.trim().replace(/^#/, '').toLowerCase()

  try {
    if (lower === 'approvals') {
      sessionStorage.setItem('mc-conv-tab', 'approvals')
      window.dispatchEvent(new Event('mc-open-approvals-tab'))
    } else if (lower === 'subscriptions' || lower === 'subs' || lower === 'spend') {
      sessionStorage.setItem('mc-analytics-tab', 'spend')
      window.dispatchEvent(new CustomEvent('mc-open-analytics-tab', { detail: 'spend' }))
    }
  } catch {
    // Ignore storage errors.
  }
}

function MissionControlStateHost() {
  const { selectMission, runtime } = useMissionControl()
  const [view, setView] = useState<View>('home')
  const [pipelineTab, setPipelineTab] = useState<PipelineSubTab>('leads')
  const [workflowMissionId, setWorkflowMissionId] = useState<string | null>(null)
  const [workflowDept, setWorkflowDept] = useState<string | null>(null)
  const [createMissionOpen, setCreateMissionOpen] = useState(false)
  const [createMissionPreset, setCreateMissionPreset] = useState<CreateMissionPreset | null>(null)
  const [locationVersion, setLocationVersion] = useState(0)
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [connection, setConnection] = useState('Checking connection')
  const [overview, setOverview] = useState<Overview | null>(null)
  const taskDialog = useRef<HTMLDialogElement>(null)
  const { appearance, reducedMotion, motionEnabled } = useMissionAppearance()
  const initializedRef = useRef(false)

  const pipelineTabRef = useRef(pipelineTab)
  const workflowMissionIdRef = useRef(workflowMissionId)
  const workflowDeptRef = useRef(workflowDept)
  const runtimeRef = useRef(runtime)

  useEffect(() => {
    pipelineTabRef.current = pipelineTab
  }, [pipelineTab])

  useEffect(() => {
    workflowMissionIdRef.current = workflowMissionId
  }, [workflowMissionId])

  useEffect(() => {
    workflowDeptRef.current = workflowDept
  }, [workflowDept])

  useEffect(() => {
    runtimeRef.current = runtime
  }, [runtime])

  const applyHash = useCallback(
    (hash: string) => {
      applyLegacyTabIntent(hash)
      const nextView = parseView(hash)

      setView(nextView)

      if (nextView === 'pipeline') {
        setPipelineTab(parsePipelineTab(hash))
      }

      if (nextView === 'workflows') {
        const missionId = parseWorkflowMissionId(hash)
        const dept = parseWorkflowDept(hash)

        setWorkflowMissionId(missionId)
        setWorkflowDept(dept)
        if (missionId) selectMission(missionId)
      }
    },
    [selectMission]
  )

  const onNavigate = useCallback(
    (nextView: View, opts?: McNavigateOptions) => {
      setView(nextView)

      const nextPipelineTab = opts?.pipelineTab ?? (nextView === 'pipeline' ? pipelineTabRef.current : undefined)

      const nextMissionId = opts?.dept
        ? null
        : (opts?.missionId ?? (nextView === 'workflows' ? workflowMissionIdRef.current : undefined))

      const nextDept = opts?.missionId
        ? null
        : (opts?.dept ?? (nextView === 'workflows' ? workflowDeptRef.current : undefined))

      if (opts?.pipelineTab) setPipelineTab(opts.pipelineTab)

      if (opts?.dept) {
        setWorkflowMissionId(null)
        setWorkflowDept(opts.dept)
      } else if (opts?.missionId) {
        setWorkflowDept(null)
        setWorkflowMissionId(opts.missionId)
        selectMission(opts.missionId)
      }

      const nextHash = formatViewHash(nextView, {
        pipelineTab: nextPipelineTab,
        missionId: nextMissionId ?? null,
        dept: nextDept ?? null
      })

      if (window.location.hash.replace(/^#/, '') !== nextHash) {
        const url = new URL(window.location.href)

        url.hash = nextHash
        window.history.pushState(null, '', url)
      }
    },
    [selectMission]
  )

  const onNavigateRef = useRef(onNavigate)
  const applyHashRef = useRef(applyHash)

  useEffect(() => {
    onNavigateRef.current = onNavigate
  }, [onNavigate])

  useEffect(() => {
    applyHashRef.current = applyHash
  }, [applyHash])

  const onPipelineTabChange = useCallback((tab: PipelineSubTab) => {
    setPipelineTab(tab)
    const nextHash = formatViewHash('pipeline', { pipelineTab: tab })

    if (window.location.hash.replace(/^#/, '') !== nextHash) {
      const url = new URL(window.location.href)

      url.hash = nextHash
      window.history.replaceState(null, '', url)
    }
  }, [])

  const onWorkflowDeptChange = useCallback((dept: string) => {
    setWorkflowMissionId(null)
    setWorkflowDept(dept)
    const nextHash = formatViewHash('workflows', { dept })

    if (window.location.hash.replace(/^#/, '') !== nextHash) {
      const url = new URL(window.location.href)

      url.hash = nextHash
      window.history.replaceState(null, '', url)
    }
  }, [])

  const onOpenWorkflow = useCallback(
    (missionId: string) => {
      selectMission(missionId)
      setWorkflowDept(null)
      setWorkflowMissionId(missionId)
      onNavigate('workflows', { missionId })
    },
    [onNavigate, selectMission]
  )

  const onOpenNewMission = useCallback((preset?: CreateMissionPreset | null) => {
    setCreateMissionPreset(preset ?? null)
    setCreateMissionOpen(true)
  }, [])

  const onCloseCreateMission = useCallback(() => {
    setCreateMissionOpen(false)
    setCreateMissionPreset(null)
  }, [])

  useEffect(() => {
    const syncFromLocation = () => {
      setLocationVersion(value => value + 1)
      applyHashRef.current(window.location.hash)
    }

    const handleCustomNavigate = (event: Event) => {
      const raw = String((event as CustomEvent<unknown>).detail ?? '')

      applyLegacyTabIntent(raw)
      const nextView = parseView(raw)

      onNavigateRef.current(nextView, {
        pipelineTab: nextView === 'pipeline' ? parsePipelineTab(raw) : undefined,
        missionId: nextView === 'workflows' ? (parseWorkflowMissionId(raw) ?? undefined) : undefined,
        dept: nextView === 'workflows' ? (parseWorkflowDept(raw) ?? undefined) : undefined
      })
    }

    const handleOpenCreateMission = (event: Event) => {
      const detail = (event as CustomEvent<CreateMissionPreset | undefined>).detail

      setCreateMissionPreset(detail && typeof detail === 'object' ? detail : null)
      setCreateMissionOpen(true)
    }

    syncFromLocation()
    initializedRef.current = true
    window.addEventListener('popstate', syncFromLocation)
    window.addEventListener('hashchange', syncFromLocation)
    window.addEventListener('mc-navigate', handleCustomNavigate)
    window.addEventListener('mc-open-create-mission', handleOpenCreateMission)

    return () => {
      window.removeEventListener('popstate', syncFromLocation)
      window.removeEventListener('hashchange', syncFromLocation)
      window.removeEventListener('mc-navigate', handleCustomNavigate)
      window.removeEventListener('mc-open-create-mission', handleOpenCreateMission)
    }
  }, [])

  useEffect(() => {
    if (!initializedRef.current) return
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [view])

  useEffect(() => {
    if (selectedTask && !taskDialog.current?.open) taskDialog.current?.showModal()
  }, [selectedTask])

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const controller = new AbortController()

    function schedule() {
      if (!active) return
      if (timer) clearTimeout(timer)

      if (!document.hidden) {
        timer = setTimeout(() => void load(), 30_000)
      }
    }

    async function load() {
      if (document.hidden) return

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
            setConnection(boardDownLabel(parseWorkerPollStatus(runtimeRef.current)))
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
        schedule()
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer)
        timer = undefined
      } else {
        void load()
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    void load()

    return () => {
      active = false
      controller.abort()
      document.removeEventListener('visibilitychange', onVisibility)
      if (timer) clearTimeout(timer)
    }
  }, [])

  const liveTasks: Task[] =
    overview?.source === 'hermes'
      ? overview.tasks.map(task => ({
          id: task.id,
          title: task.title,
          parents: task.parents,
          children: task.children,
          owner: task.assignee || 'Unassigned',
          status: task.status,
          description: task.body || 'No task description available.',
          source: 'hermes',
          evidence: `Priority: ${task.priority ?? 'Not recorded'} · Blockers: ${task.blockers.length ? task.blockers.join(', ') : 'None listed'} · Review requested: ${task.reviewRequested ? 'Yes' : 'No'}`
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

    // eslint-disable-next-line react-hooks/set-state-in-effect -- keeps open task in sync with URL and snapshot
    if (task) setSelectedTask(task)
    else if (!id && taskDialog.current?.open) taskDialog.current.close()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, overview, locationVersion])

  return (
    <MissionShellInner
      view={view}
      pipelineTab={pipelineTab}
      workflowMissionId={workflowMissionId}
      workflowDept={workflowDept}
      createMissionOpen={createMissionOpen}
      createMissionPreset={createMissionPreset}
      onCloseCreateMission={onCloseCreateMission}
      onNavigate={onNavigate}
      onPipelineTabChange={onPipelineTabChange}
      onWorkflowDeptChange={onWorkflowDeptChange}
      onOpenWorkflow={onOpenWorkflow}
      onOpenNewMission={onOpenNewMission}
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
  )
}

export function MissionControl() {
  return (
    <MissionControlProvider>
      <MissionControlStateHost />
    </MissionControlProvider>
  )
}
