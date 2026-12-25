'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject
} from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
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

import { rememberDashboard } from '@/lib/dashboard-home'
import { computeAgentOsSummary } from '@/lib/mission-control/agentos-metrics'
import { boardDownLabel, boardOnlyDown, parseWorkerPollStatus } from '@/lib/mission-control/connection'
import { missionControlSample } from '@/lib/mission-control/sample'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import {
  formatViewHash,
  parsePipelineTab,
  parseView,
  parseWorkflowMissionId,
  type PipelineSubTab,
  type View
} from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { type AgentBoardTask } from './agent-board'
import { AppearanceSettings, useMissionAppearance } from './appearance'
import { CommandPalette } from './components/command-palette'
import { ConfirmCodeHost } from './components/confirm-code'
import { usePipelineSnapshot } from './components/use-pipeline'
import { useMergedWaitingItems } from './components/waiting-on-you'
import type { McNavigateOptions, McViewProps } from './mc-view-types'
import { MissionControlProvider, useMissionControl } from './mission-control-context'
import { RuntimeLimits } from './runtime-limits'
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

const sampleTasks: Task[] = missionControlSample.tasks.map(task => ({
  id: task.id,
  title: task.title,
  owner: task.assignee || 'Unassigned',
  status: task.status,
  description: task.body || 'No description provided.',
  evidence: 'Illustrative sample record'
}))

const sidebarListeners = new Set<() => void>()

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
  createMissionSignal,
  onNavigate,
  onPipelineTabChange,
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
  createMissionSignal: number
  onNavigate: (view: View, opts?: McNavigateOptions) => void
  onPipelineTabChange: (tab: PipelineSubTab) => void
  onOpenWorkflow: (missionId: string) => void
  onOpenNewMission: () => void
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
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [brandMenuOpen, setBrandMenuOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)

  const brandMenuRef = useRef<HTMLDivElement>(null)
  const router = useRouter()

  const waitingQueue = useMergedWaitingItems()
  const waitingCount = waitingQueue.count
  const openMissionsCount = pulse.openMissions

  const agentSummary = computeAgentOsSummary({ missionsData, runtime, overview, roster })
  const onlineAgentsCount = agentSummary.activeAgents + agentSummary.idleAgents
  const totalAgentsCount = agentSummary.collectives.length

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

  const isDegraded =
    !isChecking &&
    !(!runtimeUnavailable && boardOnlyDown(overview, runtime)) &&
    (runtimeUnavailable ||
      Boolean(overview?.stale) ||
      overview?.status === 'error' ||
      overview?.status === 'disconnected')

  const opState = isChecking ? 'checking' : isDegraded ? 'down' : 'ok'
  const opLabel = isChecking ? 'Checking' : isDegraded ? 'Hermes issue' : 'Connected'
  const opTitle = isChecking ? 'Checking Hermes' : connection

  async function handleSignOut() {
    setBrandMenuOpen(false)
    await getSupabase()?.auth.signOut()
    router.replace('/login')
  }

  const trimmed = search.trim().toLowerCase()

  const searchResults = useMemo(() => {
    if (!trimmed) return { pages: [], missions: [], leads: [], agents: [] }

    const pages = NAV_ITEMS.filter(item => item.label.toLowerCase().includes(trimmed)).slice(0, 4)

    const missions = (missionsData?.missions ?? [])
      .filter(
        mission =>
          mission.title.toLowerCase().includes(trimmed) ||
          mission.objective.toLowerCase().includes(trimmed) ||
          mission.assignments.some(
            step => step.title.toLowerCase().includes(trimmed) || step.department.toLowerCase().includes(trimmed)
          )
      )
      .slice(0, 5)

    const leads = (pipeline.snapshot?.leads ?? [])
      .filter(
        lead =>
          lead.name.toLowerCase().includes(trimmed) ||
          (lead.company ?? '').toLowerCase().includes(trimmed) ||
          (lead.email ?? '').toLowerCase().includes(trimmed)
      )
      .slice(0, 4)

    const agents = roster
      .filter(
        entry =>
          entry.displayName.toLowerCase().includes(trimmed) ||
          entry.department.toLowerCase().includes(trimmed) ||
          entry.hermesProfile.toLowerCase().includes(trimmed)
      )
      .slice(0, 4)

    return { pages, missions, leads, agents }
  }, [trimmed, missionsData, pipeline.snapshot, roster])

  const hasSearchHits =
    searchResults.pages.length > 0 ||
    searchResults.missions.length > 0 ||
    searchResults.leads.length > 0 ||
    searchResults.agents.length > 0

  const viewProps: McViewProps = {
    onNavigate,
    onOpenWorkflow,
    onOpenNewMission,
    overview,
    connection,
    appearance,
    reducedMotion
  }

  return (
    <div
      className={`mc mc-v2${sidebarMin ? ' mc-v2-min' : ''}`}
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
              title='Switch workspace'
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
              <div className='mc-v2-brand-drop' role='menu' aria-label='Switch dashboard'>
                <button
                  type='button'
                  role='menuitemradio'
                  aria-checked='true'
                  className='is-active'
                  onClick={() => {
                    onNavigate('home')
                    setBrandMenuOpen(false)
                    setDrawerOpen(false)
                  }}
                >
                  <span>
                    <strong>Mission Control</strong>
                    <small>AI agents, Pipeline &amp; operations</small>
                  </span>
                  <Check size={15} aria-hidden='true' />
                </button>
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
                    <strong>Client Desk</strong>
                    <small>Projects, Playbook, ROI &amp; Ideas</small>
                  </span>
                </a>
                <Link role='menuitem' href='/dashboards' onClick={() => setBrandMenuOpen(false)}>
                  <span>
                    <strong>All dashboards</strong>
                    <small>Pick another workspace</small>
                  </span>
                  <LayoutGrid size={15} aria-hidden='true' />
                </Link>
                <button type='button' role='menuitem' onClick={() => void handleSignOut()}>
                  <span>
                    <strong>Sign out</strong>
                    <small>Ends this session on this device</small>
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
            <a
              href='/dashboard'
              className='mc-v2-desk-link'
              onClick={() => rememberDashboard('client-desk')}
            >
              <span>Open Client Desk</span>
              <LayoutGrid size={14} aria-hidden='true' />
            </a>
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

              <div className='mc-v2-search-wrap'>
                <Search size={15} className='mc-v2-search-icon' aria-hidden='true' />
                <input
                  type='search'
                  className='mc-v2-search'
                  placeholder='Search missions, leads, agents, or pages'
                  value={search}
                  onFocus={() => setSearchOpen(true)}
                  onBlur={() => setTimeout(() => setSearchOpen(false), 160)}
                  onChange={event => {
                    setSearch(event.target.value)
                    setSearchOpen(true)
                  }}
                  aria-label='Search missions, leads, agents, or pages'
                />

                {searchOpen && trimmed && (
                  <div className='mc-v2-search-drop' role='listbox' aria-label='Search results'>
                    {!hasSearchHits && <p className='mc-v2-note' style={{ padding: '6px 8px' }}>No matching results.</p>}

                    {searchResults.pages.length > 0 && (
                      <>
                        <span className='mc-v2-search-group-label'>Pages</span>
                        {searchResults.pages.map(item => (
                          <button
                            key={`page:${item.id}`}
                            type='button'
                            className='mc-v2-search-hit'
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => {
                              onNavigate(item.id)
                              setSearch('')
                              setSearchOpen(false)
                            }}
                          >
                            <span>{item.label}</span>
                            <small>{item.group}</small>
                          </button>
                        ))}
                      </>
                    )}

                    {searchResults.missions.length > 0 && (
                      <>
                        <span className='mc-v2-search-group-label'>Missions</span>
                        {searchResults.missions.map(mission => (
                          <button
                            key={`mission:${mission.id}`}
                            type='button'
                            className='mc-v2-search-hit'
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => {
                              onOpenWorkflow(mission.id)
                              setSearch('')
                              setSearchOpen(false)
                            }}
                          >
                            <span>{mission.title}</span>
                            <small>{mission.status.replaceAll('_', ' ')}</small>
                          </button>
                        ))}
                      </>
                    )}

                    {searchResults.leads.length > 0 && (
                      <>
                        <span className='mc-v2-search-group-label'>Leads</span>
                        {searchResults.leads.map(lead => (
                          <button
                            key={`lead:${lead.id}`}
                            type='button'
                            className='mc-v2-search-hit'
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => {
                              onNavigate('pipeline', { pipelineTab: 'leads' })
                              setSearch('')
                              setSearchOpen(false)
                            }}
                          >
                            <span>{lead.name}</span>
                            <small>{lead.company || lead.status}</small>
                          </button>
                        ))}
                      </>
                    )}

                    {searchResults.agents.length > 0 && (
                      <>
                        <span className='mc-v2-search-group-label'>Agents</span>
                        {searchResults.agents.map(entry => (
                          <button
                            key={`agent:${entry.id}`}
                            type='button'
                            className='mc-v2-search-hit'
                            onMouseDown={event => event.preventDefault()}
                            onClick={() => {
                              onNavigate('agents')
                              setSearch('')
                              setSearchOpen(false)
                            }}
                          >
                            <span>{entry.displayName}</span>
                            <small>{entry.department}</small>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className='mc-v2-topbar-right'>
              <span className='mc-v2-conn' data-state={opState} role='status' title={opTitle}>
                <i aria-hidden='true' />
                <span className='mc-v2-conn-text'>{opLabel}</span>
              </span>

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
              >
                <RuntimeLimits />
              </AppearanceSettings>

              <button
                type='button'
                className='mc-v2-btn is-primary mc-v2-new-btn'
                onClick={onOpenNewMission}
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
            <div key={view} className='mc-v2-view'>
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
              {view === 'workflows' && <WorkflowsView {...viewProps} initialMissionId={workflowMissionId} />}
              {view === 'tasks' && (
                <TasksView
                  overview={overview}
                  sampleTasks={sampleTasks}
                  liveTasks={liveTasks}
                  onOpenTask={openTask}
                  onOpenWorkflow={onOpenWorkflow}
                  onNavigate={onNavigate}
                  createMissionSignal={createMissionSignal}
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
            </div>
          </main>
        </div>
      </div>

      <CommandPalette views={NAV_ITEMS} onNavigate={onNavigate} />
      <ConfirmCodeHost />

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
  )
}

function MissionControlStateHost() {
  const { selectMission } = useMissionControl()
  const [view, setView] = useState<View>('home')
  const [pipelineTab, setPipelineTab] = useState<PipelineSubTab>('leads')
  const [workflowMissionId, setWorkflowMissionId] = useState<string | null>(null)
  const [createMissionSignal, setCreateMissionSignal] = useState(0)
  const [locationVersion, setLocationVersion] = useState(0)
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [connection, setConnection] = useState('Checking connection')
  const [overview, setOverview] = useState<Overview | null>(null)
  const taskDialog = useRef<HTMLDialogElement>(null)
  const { appearance, reducedMotion, motionEnabled } = useMissionAppearance()
  const initializedRef = useRef(false)

  const applyHash = useCallback(
    (hash: string) => {
      const nextView = parseView(hash)

      setView(nextView)

      if (nextView === 'pipeline') {
        setPipelineTab(parsePipelineTab(hash))
      }

      if (nextView === 'workflows') {
        const missionId = parseWorkflowMissionId(hash)

        setWorkflowMissionId(missionId)
        if (missionId) selectMission(missionId)
      }
    },
    [selectMission]
  )

  const onNavigate = useCallback(
    (nextView: View, opts?: McNavigateOptions) => {
      setView(nextView)

      const nextPipelineTab = opts?.pipelineTab ?? (nextView === 'pipeline' ? pipelineTab : undefined)
      const nextMissionId = opts?.missionId ?? (nextView === 'workflows' ? workflowMissionId : undefined)

      if (opts?.pipelineTab) setPipelineTab(opts.pipelineTab)

      if (opts?.missionId) {
        setWorkflowMissionId(opts.missionId)
        selectMission(opts.missionId)
      }

      const nextHash = formatViewHash(nextView, {
        pipelineTab: nextPipelineTab,
        missionId: nextMissionId ?? null
      })

      if (window.location.hash.replace(/^#/, '') !== nextHash) {
        const url = new URL(window.location.href)

        url.hash = nextHash
        window.history.pushState(null, '', url)
      }
    },
    [pipelineTab, workflowMissionId, selectMission]
  )

  const onPipelineTabChange = useCallback((tab: PipelineSubTab) => {
    setPipelineTab(tab)
    const nextHash = formatViewHash('pipeline', { pipelineTab: tab })

    if (window.location.hash.replace(/^#/, '') !== nextHash) {
      const url = new URL(window.location.href)

      url.hash = nextHash
      window.history.replaceState(null, '', url)
    }
  }, [])

  const onOpenWorkflow = useCallback(
    (missionId: string) => {
      selectMission(missionId)
      setWorkflowMissionId(missionId)
      onNavigate('workflows', { missionId })
    },
    [onNavigate, selectMission]
  )

  const onOpenNewMission = useCallback(() => {
    setCreateMissionSignal(value => value + 1)
    onNavigate('tasks')
  }, [onNavigate])

  useEffect(() => {
    const syncFromLocation = () => {
      setLocationVersion(value => value + 1)
      applyHash(window.location.hash)
    }

    const handleCustomNavigate = (event: Event) => {
      const raw = String((event as CustomEvent<unknown>).detail ?? '')
      const nextView = parseView(raw)

      onNavigate(nextView, {
        pipelineTab: nextView === 'pipeline' ? parsePipelineTab(raw) : undefined,
        missionId: nextView === 'workflows' ? (parseWorkflowMissionId(raw) ?? undefined) : undefined
      })
    }

    syncFromLocation()
    initializedRef.current = true
    window.addEventListener('popstate', syncFromLocation)
    window.addEventListener('hashchange', syncFromLocation)
    window.addEventListener('mc-navigate', handleCustomNavigate)

    return () => {
      window.removeEventListener('popstate', syncFromLocation)
      window.removeEventListener('hashchange', syncFromLocation)
      window.removeEventListener('mc-navigate', handleCustomNavigate)
    }
  }, [applyHash, onNavigate])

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
      createMissionSignal={createMissionSignal}
      onNavigate={onNavigate}
      onPipelineTabChange={onPipelineTabChange}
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
