'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'

import Link from 'next/link'
import {
  Activity,
  Boxes,
  BriefcaseBusiness,
  ClipboardList,
  Compass,
  GitBranch,
  LayoutDashboard,
  LayoutGrid,
  LockKeyhole,
  Radio,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react'

import { getSupabase } from '@/lib/supabase'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import { missionControlSample } from '@/lib/mission-control/sample'

import { AgentBoard, type AgentBoardTask } from './agent-board'
import { AppearanceSettings, BlossomFilm, useMissionAppearance } from './appearance'
import { KickoffApproval } from './kickoff-approval'
import { CompanyPerformance } from './company-performance'
import { LiveMissions } from './live-missions'
import { KnowledgeLibrary } from './knowledge-library'
import { MissionApprovals } from './mission-approvals'
import { OperatingRhythms } from './operating-rhythms'
import { RuntimeLimits } from './runtime-limits'

type View = 'brief' | 'map' | 'missions' | 'board' | 'timeline' | 'approvals' | 'activity'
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

const departments = [
  {
    name: 'Sales & Revenue Ops',
    short: 'SR',
    description: 'Deal scope & commitments',
    state: 'Starter profile',
    tone: 'peach'
  },
  {
    name: 'Delivery & Client Ops',
    short: 'DO',
    description: 'Kickoff & project delivery',
    state: 'Starter profile',
    tone: 'blue'
  },
  {
    name: 'Finance & Back Office',
    short: 'FB',
    description: 'Billing & business operations',
    state: 'Starter profile',
    tone: 'lavender'
  },
  {
    name: 'Marketing',
    short: 'MK',
    description: 'Brand & demand generation',
    state: 'Department role',
    tone: 'yellow'
  },
  {
    name: 'Client Success',
    short: 'CS',
    description: 'Relationships & retention',
    state: 'Department role',
    tone: 'green'
  },
  {
    name: 'Engineering & Data',
    short: 'ED',
    description: 'Systems & intelligence',
    state: 'Department role',
    tone: 'pink'
  },
  { name: 'Quality Assurance', short: 'QA', description: 'Review & quality', state: 'Department role', tone: 'blue' },
  { name: 'Operations', short: 'OP', description: 'Internal operations', state: 'Department role', tone: 'green' }
]

const nav: { id: View; label: string; short?: string; icon: typeof LayoutDashboard }[] = [
  { id: 'brief', label: 'Owner Brief', short: 'Brief', icon: LayoutDashboard },
  { id: 'map', label: 'Company Map', short: 'Team', icon: Boxes },
  { id: 'missions', label: 'Missions', icon: Compass },
  { id: 'board', label: 'Agent Board', short: 'Board', icon: ClipboardList },
  { id: 'timeline', label: 'Timeline', icon: GitBranch },
  { id: 'approvals', label: 'Approvals', icon: ShieldCheck },
  { id: 'activity', label: 'Activity', icon: Activity }
]

const titles: Record<View, string> = {
  brief: 'Owner Brief',
  map: 'Company Map',
  missions: 'Missions',
  board: 'Agent Board',
  timeline: 'Mission Timeline',
  approvals: 'Approvals',
  activity: 'Activity'
}

const viewDescriptions: Partial<Record<View, string>> = {
  map: 'Inspect department roles and readiness.',
  missions: 'Follow the objective, assigned team, and outcome.',
  timeline: 'Follow the handoffs, decisions, and events behind the work.',
  approvals: 'Review the exact action before sending it to ClickUp.',
  activity: 'Check connections and available telemetry.'
}

export function MissionControl() {
  const [view, setView] = useState<View>('brief')
  const [locationVersion, setLocationVersion] = useState(0)

  useEffect(() => {
    const syncView = () => {
      setLocationVersion(value => value + 1)
      const next = (window.location.hash.slice(1) || 'brief') as View

      if (nav.some(item => item.id === next)) {
        setView(next)
      }
    }

    const navigate = (event: Event) => setView((event as CustomEvent<View>).detail)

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
  const [selectedDepartment, setSelectedDepartment] = useState<string | null>(null)
  const [startWithSampleBoard, setStartWithSampleBoard] = useState(false)
  const [connection, setConnection] = useState('Checking connection')
  const [overview, setOverview] = useState<Overview | null>(null)
  const taskDialog = useRef<HTMLDialogElement>(null)
  const departmentDialog = useRef<HTMLDialogElement>(null)
  const department = departments.find(item => item.name === selectedDepartment)
  const { appearance, reducedMotion, motionEnabled } = useMissionAppearance()

  useEffect(() => {
    if (selectedTask && !taskDialog.current?.open) taskDialog.current?.showModal()
  }, [selectedTask])

  useEffect(() => {
    if (department && !departmentDialog.current?.open) departmentDialog.current?.showModal()
  }, [department])

  function openSampleBoard() {
    setStartWithSampleBoard(true)
    setView('board')
  }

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
            setConnection('Hermes offline')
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
      url.hash = 'board'
      window.history.pushState(null, '', url)
    }
  }

  useEffect(() => {
    if (view !== 'board' || overview?.source !== 'hermes') return
    const id = new URLSearchParams(window.location.search).get('task')
    const task = liveTasks.find(item => item.id === id)

    if (task) setSelectedTask(task)
    else if (!id && taskDialog.current?.open) taskDialog.current.close()

    // The task snapshot changes only when the overview changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, overview, locationVersion])

  const description =
    view === 'brief' ? 'Review decisions, commitments, and verified outcomes.' : viewDescriptions[view]

  return (
    <div
      className='mc'
      data-wallpaper={appearance.wallpaper}
      data-motion={motionEnabled ? 'on' : 'off'}
      style={{ '--mc-wall-dim': appearance.dim / 100 } as CSSProperties}
    >
      <div className='mc-wallpaper' aria-hidden='true' />
      <header className='mc-topbar'>
        <div className='mc-wrap mc-header-grid'>
          <button type='button' className='mc-brand' onClick={() => setView('brief')}>
            <span className='mc-logo' aria-hidden='true'>
              <Compass size={23} />
            </span>
            <span>
              <strong>Ramon Vallejera Jr.</strong>
              <small>Mission Control</small>
            </span>
          </button>
          <div className='mc-nav-wrap'>
            <nav aria-label='Mission Control navigation' className='mc-nav'>
              {nav.map(({ id, label, short, icon: Icon }) => (
                <button
                  key={id}
                  type='button'
                  aria-label={label}
                  title={label}
                  onClick={event => {
                    setStartWithSampleBoard(false)
                    setView(id)
                    setSelectedTask(null)
                    setSelectedDepartment(null)
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                  }}
                  aria-current={view === id ? 'page' : undefined}
                >
                  <Icon size={17} aria-hidden='true' />
                  <span className='mc-nav-label'>{label}</span>
                  <span className='mc-nav-short'>{short ?? label}</span>
                </button>
              ))}
            </nav>
          </div>
          <div className='mc-top-right'>
            <AppearanceSettings appearance={appearance} reducedMotion={reducedMotion} />
            <Link href='/dashboards' className='mc-switch' aria-label='Switch dashboard' title='Switch dashboard'>
              <LayoutGrid size={18} aria-hidden='true' />
            </Link>
            <span className='mc-avatar-owner' aria-hidden='true'>
              RV
            </span>
          </div>
        </div>
      </header>
      <main className='mc-wrap mc-content'>
        <div className='mc-workspace'>
          <span>
            <LockKeyhole size={16} aria-hidden='true' />
            <span className='mc-private-label'>Private workspace</span>
            <span className='mc-private-short'>Private</span>
          </span>
          <span className='mc-status' data-live={overview?.source === 'hermes' && !overview.stale} role='status'>
            <span aria-hidden='true' /> {connection}
          </span>
        </div>
        <div key={view} className='mc-view'>
          <div className='mc-page-heading'>
            <div>
              {view === 'brief' && <p className='mc-eyebrow'>Owner Brief</p>}
              <h1>{view === 'brief' ? 'Good to see you, Ramon.' : titles[view]}</h1>
              {description && <p>{description}</p>}
            </div>
          </div>
          {(['brief', 'map', 'missions', 'board', 'timeline', 'activity'] as View[]).includes(view) && (
            <LiveMissions view={view as 'brief' | 'map' | 'missions' | 'board' | 'timeline' | 'activity'} />
          )}
          {view === 'brief' && <CompanyPerformance brief />}
          {view === 'activity' && <CompanyPerformance />}
          {view === 'brief' && (
            <details className='mc-panel mc-live-section'>
              <summary>Explore the sample kickoff</summary>
              <div className='mc-stats' aria-label='Sample workspace summary'>
                <button onClick={() => setView('missions')}>
                  <small>Sample missions</small>
                  <strong>1</strong>
                  <span>Client kickoff</span>
                </button>
                <button onClick={openSampleBoard}>
                  <small>Sample tasks</small>
                  <strong>{tasks.length}</strong>
                  <span>Sales, Delivery &amp; Finance</span>
                </button>
                <button onClick={() => setView('approvals')}>
                  <small>Sample decisions</small>
                  <strong>1</strong>
                  <span>ClickUp kickoff review</span>
                </button>
              </div>
              <div className='mc-overview-grid'>
                <section className='mc-hero' aria-labelledby='mc-brief-title'>
                  {motionEnabled && <BlossomFilm />}
                  <div className='mc-hero-copy'>
                    <p className='mc-hero-label'>
                      <Sparkles size={16} aria-hidden='true' /> Miku&apos;s sample brief
                    </p>
                    <h2 id='mc-brief-title'>Client kickoff handoff</h2>
                    <p>Follow the sample deal from a scope review to the ClickUp decision.</p>
                    <div className='mc-actions'>
                      <button onClick={() => setView('missions')}>Open sample mission</button>
                      <button onClick={() => setView('approvals')}>Review approval</button>
                    </div>
                  </div>
                </section>
                <div className='mc-overview-side'>
                  <section className='mc-panel'>
                    <div className='mc-panel-heading'>
                      <div>
                        <span>IN FOCUS</span>
                        <h3>Mission spotlight</h3>
                      </div>
                    </div>
                    <MissionCard onOpen={() => setView('missions')} />
                  </section>
                  <section className='mc-panel'>
                    <div className='mc-panel-heading'>
                      <div>
                        <span>YOUR TEAM</span>
                        <h3>Meet your partners</h3>
                      </div>
                      <button onClick={() => setView('map')}>Company map</button>
                    </div>
                    <div className='mc-person'>
                      <span className='mc-person-avatar nash'>N</span>
                      <div>
                        <b>Nash</b>
                        <p>Chief of Staff · Coordinates work</p>
                      </div>
                      <span className='mc-person-tag'>ROUTING</span>
                    </div>
                    <div className='mc-person'>
                      <span className='mc-person-avatar miku'>M</span>
                      <div>
                        <b>Miku</b>
                        <p>Executive Business Partner · Briefs you</p>
                      </div>
                      <span className='mc-person-tag'>BRIEFING</span>
                    </div>
                  </section>
                </div>
              </div>
            </details>
          )}
          {view === 'map' && (
            <>
              <KnowledgeLibrary />
              {overview?.telemetry && (
                <section className='mc-panel mc-live-section'>
                  <div className='mc-panel-heading'>
                    <div>
                      <span>HERMES BOARD OBSERVATIONS</span>
                      <h3>Agent activity</h3>
                    </div>
                  </div>
                  <p className='mc-note'>
                    Board activity only; this does not verify process health. Board: {overview.telemetry.board} · Task
                    history: {overview.telemetry.taskHistory} · Run stream: {overview.telemetry.runStream}
                  </p>
                  {overview.telemetry.agents.length ? (
                    overview.telemetry.agents.map(agent => (
                      <div className='mc-live-row' key={agent.profile}>
                        <strong>{agent.profile}</strong>
                        <span>
                          {agent.status} · {agent.runningTaskIds.length} running tasks
                          {agent.lastTaskActivityAt ? ` · Last activity ${agent.lastTaskActivityAt}` : ''}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className='mc-note'>No agent board observations available.</p>
                  )}
                </section>
              )}
              <div className='mc-map-intro'>
                <div>
                  <span className='mc-person-avatar owner'>R</span>
                  <b>Ramon</b>
                  <small>FOUNDER & OWNER</small>
                </div>
                <div className='mc-map-line' />
                <div className='mc-map-leads'>
                  <div>
                    <span className='mc-person-avatar nash'>N</span>
                    <b>Nash</b>
                    <small>CHIEF OF STAFF</small>
                    <p>Routes missions and coordinates handoffs.</p>
                  </div>
                  <div>
                    <span className='mc-person-avatar miku'>M</span>
                    <b>Miku</b>
                    <small>EXECUTIVE BUSINESS PARTNER</small>
                    <p>Prepares briefs and surfaces decisions.</p>
                  </div>
                </div>
              </div>
              <div className='mc-section-title'>
                <div>
                  <h2>Departments</h2>
                </div>
              </div>
              <div className='mc-departments'>
                {departments.map(d => (
                  <button
                    key={d.name}
                    type='button'
                    className='mc-department'
                    aria-haspopup='dialog'
                    onClick={() => setSelectedDepartment(d.name)}
                  >
                    <span className={`mc-dept-icon ${d.tone}`}>{d.short}</span>
                    <span>
                      <b>{d.name}</b>
                      <small>{d.description}</small>
                      <em>{d.state}</em>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
          {view === 'missions' && (
            <>
              <div className='mc-section-title'>
                <div>
                  <h2>Sample mission</h2>
                </div>
              </div>
              <div className='mc-mission-full'>
                <MissionCard onOpen={openSampleBoard} />
                <div className='mc-mission-summary'>
                  <div>
                    <small>OBJECTIVE</small>
                    <p>Move a sample deal from scope review to a verified kickoff task.</p>
                  </div>
                  <div>
                    <small>TEAM</small>
                    <p>Nash · Sales · Delivery · Finance</p>
                  </div>
                  <div>
                    <small>OUTCOME</small>
                    <p>Awaiting approval and verification in this illustrative workflow.</p>
                  </div>
                </div>
                <div className='mc-actions'>
                  <button onClick={openSampleBoard}>Open sample board</button>
                  <button onClick={() => setView('timeline')}>View timeline</button>
                </div>
              </div>
            </>
          )}
          {view === 'board' && (
            <AgentBoard
              tasks={tasks}
              liveTasks={liveTasks}
              live={overview?.source === 'hermes' ? overview : null}
              initialSource={startWithSampleBoard ? 'sample' : undefined}
              onOpenTask={openTask}
            />
          )}
          {view === 'timeline' && (
            <>
              {overview?.source === 'hermes' && (
                <section className='mc-panel mc-list-panel'>
                  <div className='mc-panel-heading'>
                    <div>
                      <span>HERMES</span>
                      <h3>Live timeline</h3>
                    </div>
                    <span className='mc-count'>{overview.stale ? 'STALE' : 'READ ONLY'}</span>
                  </div>
                  {overview.events.length ? (
                    overview.events.map(event => (
                      <div className='mc-timeline-row' key={event.id}>
                        <span>•</span>
                        <div>
                          <b>{event.kind}</b>
                          <p>{event.summary || 'No event summary available.'}</p>
                          <p>{event.at}</p>
                          {event.taskId && (
                            <button
                              onClick={() => {
                                const task = liveTasks.find(item => item.id === event.taskId)

                                if (task) {
                                  openTask(task)
                                  setView('board')
                                }
                              }}
                            >
                              {' '}
                              {overview.tasks.some(item => item.id === event.taskId)
                                ? 'Open task'
                                : `Task ${event.taskId} unavailable`}{' '}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className='mc-note'>{overview.message || 'No live timeline events are available.'}</p>
                  )}
                </section>
              )}
              <section className='mc-panel mc-list-panel'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>SAMPLE MISSION / KICKOFF</span>
                    <h3>Illustrative handoff</h3>
                  </div>
                  <span className='mc-count'>PREVIEW</span>
                </div>
                {missionControlSample.events.map(event => (
                  <div className='mc-timeline-row' key={event.id}>
                    <span>•</span>
                    <div>
                      <b>{event.kind.replaceAll('_', ' ')}</b>
                      <p>{event.summary}</p>
                      <p>{event.at}</p>
                    </div>
                  </div>
                ))}
                <p className='mc-note'>These are illustrative sample events, not a record of live work.</p>
              </section>
            </>
          )}
          {view === 'approvals' && (
            <>
              <MissionApprovals />
              <KickoffApproval />
            </>
          )}
          {view === 'activity' && (
            <>
              <OperatingRhythms />
              <RuntimeLimits />
              <section className='mc-panel mc-list-panel'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>CONNECTIONS & TELEMETRY</span>
                    <h3>Operational activity</h3>
                  </div>
                </div>
                <div className='mc-health'>
                  <span className='mc-stat-icon blue'>
                    <Radio size={19} />
                  </span>
                  <div>
                    <b>Mission Control overview</b>
                    <p>{connection}</p>
                  </div>
                  <span className='mc-health-label'>STATUS</span>
                </div>
                <div className='mc-health'>
                  <span className='mc-stat-icon lavender'>
                    <Activity size={19} />
                  </span>
                  <div>
                    <b>Hermes task history</b>
                    <p>
                      Detail reads received {overview?.telemetry?.detailCoverage.received ?? 0} of{' '}
                      {overview?.telemetry?.detailCoverage.requested ?? 0} requested.
                    </p>
                  </div>
                  <span className='mc-health-label'>
                    {overview?.telemetry?.taskHistory?.toUpperCase() ?? 'UNAVAILABLE'}
                  </span>
                </div>
              </section>
            </>
          )}
        </div>
        <footer className='mc-footer'>Ramon AI Automation</footer>
      </main>
      {department && (
        <dialog
          className='mc-modal'
          ref={departmentDialog}
          aria-labelledby='mc-department-title'
          onClose={() => setSelectedDepartment(null)}
          onClick={event => {
            if (event.target === event.currentTarget) departmentDialog.current?.close()
          }}
        >
          <div className='mc-modal-body'>
            <button
              type='button'
              className='mc-modal-close'
              aria-label='Close department details'
              onClick={() => departmentDialog.current?.close()}
            >
              <X size={19} aria-hidden='true' />
            </button>
            <p className='mc-eyebrow'>{department.state}</p>
            <h2 id='mc-department-title'>{department.name}</h2>
            <p>{department.description}.</p>
            <p className='mc-note'>
              {department.state === 'Department role'
                ? 'Assignments and current readiness appear in the department queues and runtime activity.'
                : 'Check the department queue and worker diagnostics for current assignments and the last verified run.'}
            </p>
          </div>
        </dialog>
      )}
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
              {selectedTask.source === 'hermes' ? 'HERMES TASK DETAIL' : 'SAMPLE TASK DETAIL'}
            </span>
            <h2 id='mc-task-title'>{selectedTask.title}</h2>
            <p>{selectedTask.description}</p>
            <dl>
              <div>
                <dt>STATUS</dt>
                <dd>{selectedTask.status}</dd>
              </div>
              <div>
                <dt>ASSIGNED TO</dt>
                <dd>{selectedTask.owner}</dd>
              </div>
              <div>
                <dt>{selectedTask.source === 'hermes' ? 'BOARD DETAILS' : 'SAMPLE EVIDENCE'}</dt>
                <dd>{selectedTask.evidence}</dd>
              </div>
              {selectedTask.source === 'hermes' && (
                <>
                  <div>
                    <dt>DEPENDS ON</dt>
                    <dd>
                      {selectedTask.parents?.length
                        ? selectedTask.parents
                            .map(id => overview?.tasks.find(task => task.id === id)?.title || id)
                            .join(', ')
                        : 'None listed'}
                    </dd>
                  </div>
                  <div>
                    <dt>DEPENDENTS</dt>
                    <dd>
                      {selectedTask.children?.length
                        ? selectedTask.children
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
                  {selectedTask.source === 'hermes'
                    ? 'Not available in this snapshot'
                    : 'Not available in this preview'}
                </dd>
              </div>
            </dl>
            <p className='mc-note'>
              {selectedTask.source === 'hermes'
                ? 'Read-only Hermes snapshot. Comments and external actions are not connected.'
                : 'This task is illustrative. Comments and external actions are not connected.'}
            </p>
          </div>
        </dialog>
      )}
    </div>
  )
}

function MissionCard({ onOpen }: { onOpen: () => void }) {
  return (
    <button className='mc-mission-card' onClick={onOpen}>
      <span className='mc-mission-symbol'>
        <BriefcaseBusiness size={20} />
      </span>
      <span className='mc-mission-copy'>
        <span>
          <em>SAMPLE MISSION</em>
        </span>
        <b>From signed deal to kickoff</b>
        <small>Sales reviews scope and passes it to Delivery.</small>
        <span className='mc-mission-team'>
          <span>N</span>
          <span>S</span>
          <span>D</span>
          <span>F</span>
          <small>Nash + 3 departments</small>
        </span>
      </span>
    </button>
  )
}
