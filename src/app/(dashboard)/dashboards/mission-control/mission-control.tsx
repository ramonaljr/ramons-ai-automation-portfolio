'use client'

import { useEffect, useState } from 'react'

import Link from 'next/link'
import {
  Activity,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  ClipboardList,
  Compass,
  GitBranch,
  LayoutDashboard,
  LockKeyhole,
  Radio,
  ShieldCheck,
  Sparkles,
  X
} from 'lucide-react'

import { getSupabase } from '@/lib/supabase'

import { KickoffApproval } from './kickoff-approval'

type View = 'brief' | 'map' | 'missions' | 'board' | 'timeline' | 'approvals' | 'activity'
type Task = {
  title: string
  owner: string
  status: string
  description: string
  evidence: string
  source?: 'hermes' | 'sample'
  id?: string
  parents?: string[]
  children?: string[]
}
type Overview = {
  status: string
  source: string
  stale: boolean
  fetchedAt: string | null
  message?: string
  tasks: {
    id: string
    title: string
    body?: string
    status: string
    assignee?: string
    parents: string[]
    children: string[]
    blockers: string[]
    reviewRequested: boolean
  }[]
  events: { id: string; kind: string; at: string; summary?: string }[]
}

const tasks: Task[] = [
  {
    title: 'Review deal scope',
    owner: 'Sales & Revenue Ops',
    status: 'Done',
    description: 'Confirm the sample deal scope and identify any unresolved commitments.',
    evidence: 'Sample deal brief'
  },
  {
    title: 'Prepare kickoff checklist',
    owner: 'Delivery & Client Ops',
    status: 'In progress',
    description: 'Turn the reviewed sample scope into a practical project kickoff checklist.',
    evidence: 'Sample scope review'
  },
  {
    title: 'Review billing milestones',
    owner: 'Finance & Back Office',
    status: 'To do',
    description: 'Flag billing milestones and missing evidence for the kickoff.',
    evidence: 'Sample billing record'
  },
  {
    title: 'Approve kickoff task creation',
    owner: 'Ramon',
    status: 'Needs review',
    description: 'Review the proposed kickoff task and checklist before it is sent to ClickUp.',
    evidence: 'Proposed kickoff task'
  }
]

const departments = [
  {
    name: 'Sales & Revenue Ops',
    short: 'SR',
    description: 'Deal scope & commitments',
    state: 'Starter scope',
    tone: 'peach'
  },
  {
    name: 'Delivery & Client Ops',
    short: 'DO',
    description: 'Kickoff & project delivery',
    state: 'Starter scope',
    tone: 'blue'
  },
  {
    name: 'Finance & Back Office',
    short: 'FB',
    description: 'Billing & business operations',
    state: 'Starter scope',
    tone: 'lavender'
  },
  { name: 'Marketing', short: 'MK', description: 'Brand & demand generation', state: 'Not active', tone: 'yellow' },
  { name: 'Client Success', short: 'CS', description: 'Relationships & retention', state: 'Not active', tone: 'green' },
  { name: 'Engineering & Data', short: 'ED', description: 'Systems & intelligence', state: 'Not active', tone: 'pink' }
]

const nav: { id: View; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'brief', label: 'Owner Brief', icon: LayoutDashboard },
  { id: 'map', label: 'Company Map', icon: Boxes },
  { id: 'missions', label: 'Missions', icon: Compass },
  { id: 'board', label: 'Agent Board', icon: ClipboardList },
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

export function MissionControl() {
  const [view, setView] = useState<View>('brief')
  const [selectedTask, setSelectedTask] = useState<Task | null>(null)
  const [selectedDepartment, setSelectedDepartment] = useState<string | null>(null)
  const [connection, setConnection] = useState('Checking connection')
  const [overview, setOverview] = useState<Overview | null>(null)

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
            setOverview(previous => previous?.source === 'hermes' ? { ...previous, stale: true } : data)
            setConnection('Hermes unavailable · showing last snapshot if available')
          } else {
            setOverview(data)
            setConnection(
              data.source === 'hermes' ? (data.stale ? 'Hermes data stale' : 'Hermes connected') : `Hermes ${data.status}`
            )
          }
        }
      } catch {
        if (active) {
          setOverview(previous => previous?.source === 'hermes' ? { ...previous, stale: true } : previous)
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
          evidence: `Blockers: ${t.blockers.length} · Review requested: ${t.reviewRequested ? 'Yes' : 'No'}`
        }))
      : []

  return (
    <div className='mc'>
      <aside className='mc-sidebar'>
        <div className='mc-brand'>
          <span className='mc-logo'>
            <Sparkles size={17} />
          </span>
          <span>
            <strong>RAMON AI</strong>
            <small>MISSION CONTROL</small>
          </span>
        </div>
        <div className='mc-workspace'>
          <span className='mc-workspace-icon'>R</span>
          <span>
            <b>Ramon&apos;s workspace</b>
            <small>Private workspace</small>
          </span>
          <ChevronRight size={15} />
        </div>
        <p className='mc-nav-label'>WORKSPACE</p>
        <nav aria-label='Mission Control navigation' className='mc-nav'>
          {nav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={view === id ? 'active' : ''}
              onClick={() => {
                setView(id)
                setSelectedTask(null)
                setSelectedDepartment(null)
              }}
              aria-current={view === id ? 'page' : undefined}
            >
              <Icon size={17} />
              <span>{label}</span>
              {id === 'approvals' && <span className='mc-nav-dot' />}
            </button>
          ))}
        </nav>
        <div className='mc-sidebar-bottom'>
          <div className='mc-side-note'>
            <span className='mc-side-icon'>
              <Sparkles size={16} />
            </span>
            <b>Your AI team, in sync.</b>
            <p>A clearer view of the work moving your business forward.</p>
          </div>
          <Link href='/dashboards' className='mc-switch'>
            <ArrowDownLeft size={16} /> Switch dashboard <ArrowRight size={15} />
          </Link>
        </div>
      </aside>
      <main className='mc-main'>
        <header className='mc-topbar'>
          <div>
            <span>WORKSPACE</span>
            <ChevronRight size={13} />
            <b>{titles[view]}</b>
          </div>
          <div className='mc-top-right'>
            <span className='mc-private'>
              <LockKeyhole size={13} /> Private workspace
            </span>
            <span className='mc-avatar-owner'>R</span>
          </div>
        </header>
        <div className='mc-content'>
          <div className='mc-page-heading'>
            <div>
              <div className='mc-eyebrow'>
                <span /> MISSION CONTROL <span className='mc-eyebrow-slash'>/</span> {titles[view].toUpperCase()}
              </div>
              <h1>{view === 'brief' ? 'Good to see you, Ramon.' : titles[view]}</h1>
              <p>
                {view === 'brief'
                  ? 'Here’s what’s happening across your AI team.'
                  : (
                      {
                        map: 'Meet the team and see how work moves across your organization.',
                        missions: 'Follow the work from a clear objective to a verified outcome.',
                        board: 'A closer look at assignments and the people responsible.',
                        timeline: 'Follow the handoffs, decisions, and events behind the work.',
                        approvals: 'Review decisions that need your attention.',
                        activity: 'A view of connections and operational health.'
                      } as Record<string, string>
                    )[view]}
              </p>
            </div>
            <div className='mc-status'>
              <span /> {connection}
            </div>
          </div>
          <div className='mc-fixture'>
            <Sparkles size={15} />
            <div>
              <b>Sample workspace preview</b>
              <span> Sample content is illustrative. Any connected Hermes snapshot is labeled separately.</span>
            </div>
          </div>
          {view === 'brief' && (
            <>
              <section className='mc-hero'>
                <div className='mc-hero-copy'>
                  <div className='mc-hero-label'>
                    <Sparkles size={14} /> YOUR BRIEF, BY MIKU
                  </div>
                  <h2>
                    A little more clarity.
                    <br />
                    <em>A lot more momentum.</em>
                  </h2>
                  <p>
                    Your team is ready to bring work together in one place. Explore a sample mission to see how
                    handoffs, decisions, and progress will appear here.
                  </p>
                  <button onClick={() => setView('missions')}>
                    Explore sample mission <ArrowRight size={16} />
                  </button>
                </div>
                <div className='mc-hero-art' aria-hidden='true'>
                  <div className='mc-orbit orbit-one' />
                  <div className='mc-orbit orbit-two' />
                  <div className='mc-art-center'>
                    <Sparkles size={31} />
                  </div>
                  <span className='mc-art-node node-a'>N</span>
                  <span className='mc-art-node node-b'>M</span>
                  <span className='mc-art-node node-c'>
                    <Check size={18} />
                  </span>
                  <span className='mc-art-plus'>✳</span>
                </div>
              </section>
              <div className='mc-section-title'>
                <div>
                  <span>THE BIG PICTURE</span>
                  <h2>Your workspace at a glance</h2>
                </div>
                <button onClick={() => setView('map')}>
                  Explore company map <ArrowUpRight size={15} />
                </button>
              </div>
              <div className='mc-stats'>
                <button onClick={() => setView('missions')}>
                  <span className='mc-stat-icon peach'>
                    <Compass size={19} />
                  </span>
                  <div>
                    <small>SAMPLE MISSIONS</small>
                    <strong>01</strong>
                    <p>Kickoff workflow preview</p>
                  </div>
                  <ArrowUpRight size={15} />
                </button>
                <button onClick={() => setView('board')}>
                  <span className='mc-stat-icon blue'>
                    <ClipboardList size={19} />
                  </span>
                  <div>
                    <small>SAMPLE TASKS</small>
                    <strong>04</strong>
                    <p>Across the mission board</p>
                  </div>
                  <ArrowUpRight size={15} />
                </button>
                <button onClick={() => setView('approvals')}>
                  <span className='mc-stat-icon lavender'>
                    <ShieldCheck size={19} />
                  </span>
                  <div>
                    <small>SAMPLE DECISIONS</small>
                    <strong>01</strong>
                    <p>Illustrative approval step</p>
                  </div>
                  <ArrowUpRight size={15} />
                </button>
              </div>
              <div className='mc-two-col'>
                <section className='mc-panel'>
                  <div className='mc-panel-heading'>
                    <div>
                      <span>IN FOCUS</span>
                      <h3>Mission spotlight</h3>
                    </div>
                    <button onClick={() => setView('missions')}>
                      View mission <ArrowRight size={15} />
                    </button>
                  </div>
                  <MissionCard onOpen={() => setView('missions')} />
                </section>
                <section className='mc-panel'>
                  <div className='mc-panel-heading'>
                    <div>
                      <span>YOUR TEAM</span>
                      <h3>Meet your partners</h3>
                    </div>
                    <button onClick={() => setView('map')}>
                      View map <ArrowRight size={15} />
                    </button>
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
            </>
          )}
          {view === 'map' && (
            <>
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
                  <span>THE ORGANIZATION</span>
                  <h2>Departments</h2>
                </div>
                <p>Six teams, one shared mission.</p>
              </div>
              <div className='mc-departments'>
                {departments.map(d => (
                  <button key={d.name} onClick={() => setSelectedDepartment(d.name)} className='mc-department'>
                    <span className={`mc-dept-icon ${d.tone}`}>{d.short}</span>
                    <span>
                      <b>{d.name}</b>
                      <small>{d.description}</small>
                      <em>{d.state}</em>
                    </span>
                    <ArrowUpRight size={16} />
                  </button>
                ))}
              </div>
              {selectedDepartment && (
                <div className='mc-detail-inline'>
                  <button aria-label='Close department details' onClick={() => setSelectedDepartment(null)}>
                    <X size={18} />
                  </button>
                  <span>DEPARTMENT DETAILS</span>
                  <h3>{selectedDepartment}</h3>
                  <p>
                    {departments.find(d => d.name === selectedDepartment)?.description}.{' '}
                    {departments.find(d => d.name === selectedDepartment)?.state === 'Not active'
                      ? 'This department is not active yet; recurring work has not been defined.'
                      : 'This department has an initial sample workflow scope. Live agent readiness has not been verified.'}
                  </p>
                </div>
              )}
            </>
          )}
          {view === 'missions' && (
            <>
              <div className='mc-section-title'>
                <div>
                  <span>MISSION LIBRARY</span>
                  <h2>Work with a purpose</h2>
                </div>
                <span className='mc-count'>01 SAMPLE MISSION</span>
              </div>
              <div className='mc-mission-full'>
                <MissionCard onOpen={() => setView('board')} />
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
                  <button onClick={() => setView('board')}>
                    Open sample board <ArrowRight size={15} />
                  </button>
                  <button onClick={() => setView('timeline')}>
                    View timeline <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </>
          )}
          {view === 'board' && (
            <>
              {overview?.source === 'hermes' && (
                <section className='mc-panel mc-list-panel'>
                  <div className='mc-panel-heading'>
                    <div>
                      <span>HERMES BOARD</span>
                      <h3>Live board snapshot</h3>
                    </div>
                    <span className='mc-count'>{overview.stale ? 'STALE' : 'READ ONLY'}</span>
                  </div>
                  <p className='mc-note'>
                    {overview.stale ? 'Refresh failed; showing the last successful snapshot.' : overview.message}
                    {' '}Last seen: {overview.fetchedAt ? new Date(overview.fetchedAt).toLocaleString() : 'unknown'}.
                  </p>
                  {liveTasks.length ? (
                    <div className='mc-board'>
                      {Array.from(new Set(liveTasks.map(t => t.status))).map(status => (
                        <section key={status} className='mc-board-column'>
                          <div className='mc-board-header'>
                            <span>
                              <i />
                              {status}
                            </span>
                            <b>{liveTasks.filter(t => t.status === status).length}</b>
                          </div>
                          {liveTasks
                            .filter(t => t.status === status)
                            .map((t, index) => (
                              <button
                                className='mc-task'
                                key={t.id || `${t.title}-${index}`}
                                onClick={() => setSelectedTask(t)}
                              >
                                <span>HERMES SNAPSHOT</span>
                                <b>{t.title}</b>
                                <p>{t.description}</p>
                                <div>
                                  <span className='mc-task-avatar'>{t.owner[0]}</span>
                                  {t.owner}
                                  <ArrowUpRight size={14} />
                                </div>
                              </button>
                            ))}
                        </section>
                      ))}
                    </div>
                  ) : (
                    <p className='mc-note'>No tasks in the current snapshot.</p>
                  )}
                </section>
              )}
              <div className='mc-section-title'>
                <div>
                  <span>SAMPLE MISSION / KICKOFF</span>
                  <h2>Agent board</h2>
                </div>
                <span className='mc-count'>READ-ONLY PREVIEW</span>
              </div>
              <p className='mc-note'>Illustrative cards below are not Hermes board data.</p>
              <div className='mc-board'>
                {['To do', 'In progress', 'Needs review', 'Done'].map(status => (
                  <section key={status} className='mc-board-column'>
                    <div className='mc-board-header'>
                      <span>
                        <i />
                        {status}
                      </span>
                      <b>{tasks.filter(t => t.status === status).length}</b>
                    </div>
                    {tasks
                      .filter(t => t.status === status)
                      .map(t => (
                        <button className='mc-task' key={t.title} onClick={() => setSelectedTask(t)}>
                          <span>SAMPLE TASK</span>
                          <b>{t.title}</b>
                          <p>{t.description}</p>
                          <div>
                            <span className='mc-task-avatar'>{t.owner[0]}</span>
                            {t.owner}
                            <ArrowUpRight size={14} />
                          </div>
                        </button>
                      ))}
                  </section>
                ))}
              </div>
            </>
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
                {[
                  ['01', 'Nash routes the mission', 'A sample deal is assigned for scope review.'],
                  ['02', 'Sales reviews the scope', 'The proposed handoff moves to Delivery & Client Ops.'],
                  ['03', 'Delivery prepares the checklist', 'The team drafts the sample kickoff checklist.'],
                  [
                    '04',
                    'Ramon reviews the decision',
                    'An approval would be required before creating the ClickUp task.'
                  ]
                ].map(([n, title, description]) => (
                  <div className='mc-timeline-row' key={n}>
                    <span>{n}</span>
                    <div>
                      <b>{title}</b>
                      <p>{description}</p>
                    </div>
                  </div>
                ))}
                <p className='mc-note'>
                  This is a planned sequence, not a record of events. Runtime and delegation telemetry are unavailable.
                </p>
              </section>
            </>
          )}
          {view === 'approvals' && <KickoffApproval />}
          {view === 'activity' && (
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
                  <b>Hermes and workflow telemetry</b>
                  <p>Live runtime health, receipts, schedules, and usage have not been verified.</p>
                </div>
                <span className='mc-health-label'>UNAVAILABLE</span>
              </div>
            </section>
          )}
        </div>
        <footer className='mc-footer'>
          <span>
            RAMON AI AUTOMATION <i>✳</i> MISSION CONTROL
          </span>
          <span>Made for the work that matters.</span>
        </footer>
      </main>
      {selectedTask && (
        <div className='mc-modal-backdrop' onClick={() => setSelectedTask(null)}>
          <section
            className='mc-modal'
            role='dialog'
            aria-modal='true'
            aria-labelledby='mc-task-title'
            onClick={e => e.stopPropagation()}
          >
            <button className='mc-modal-close' aria-label='Close task details' onClick={() => setSelectedTask(null)}>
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
                    <dd>{selectedTask.parents?.length ? selectedTask.parents.map(id => overview?.tasks.find(task => task.id === id)?.title || id).join(', ') : 'None listed'}</dd>
                  </div>
                  <div>
                    <dt>DEPENDENTS</dt>
                    <dd>{selectedTask.children?.length ? selectedTask.children.map(id => overview?.tasks.find(task => task.id === id)?.title || id).join(', ') : 'None listed'}</dd>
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
          </section>
        </div>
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
          <i>IN PREVIEW</i>
        </span>
        <b>From signed deal to kickoff</b>
        <small>A cross-team workflow for a thoughtful client start.</small>
        <span className='mc-mission-team'>
          <span>N</span>
          <span>S</span>
          <span>D</span>
          <span>F</span>
          <small>Nash + 3 departments</small>
        </span>
      </span>
      <ArrowUpRight size={17} />
    </button>
  )
}
