'use client'

import { useEffect, useRef, useState } from 'react'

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
  const taskDialog = useRef<HTMLDialogElement>(null)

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
            setConnection('Hermes offline')
          } else {
            setOverview(data)
            setConnection(
              data.source === 'hermes'
                ? data.stale
                  ? 'Hermes data stale'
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
          evidence: `Blockers: ${t.blockers.length} · Review requested: ${t.reviewRequested ? 'Yes' : 'No'}`
        }))
      : []

  return (
    <div className='mc'>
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
              {nav.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type='button'
                  aria-label={label}
                  title={label}
                  onClick={event => {
                    setView(id)
                    setSelectedTask(null)
                    setSelectedDepartment(null)
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                  }}
                  aria-current={view === id ? 'page' : undefined}
                >
                  <Icon size={17} aria-hidden='true' />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </div>
          <div className='mc-top-right'>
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
            <LockKeyhole size={16} aria-hidden='true' /> Private workspace
          </span>
          <span className='mc-status' data-live={overview?.source === 'hermes' && !overview.stale} role='status'>
            <span aria-hidden='true' /> {connection}
          </span>
        </div>
        <div className='mc-page-heading'>
          <div>
            {view === 'brief' && <p className='mc-eyebrow'>Owner Brief</p>}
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
        </div>
        {view === 'brief' && (
          <>
            <div className='mc-stats' aria-label='Sample workspace summary'>
              <button onClick={() => setView('missions')}>
                <small>Sample missions</small>
                <strong>1</strong>
                <span>Client kickoff</span>
              </button>
              <button onClick={() => setView('board')}>
                <small>Sample tasks</small>
                <strong>{tasks.length}</strong>
                <span>Sales, Delivery, Finance, and Ramon</span>
              </button>
              <button onClick={() => setView('approvals')}>
                <small>Sample decisions</small>
                <strong>1</strong>
                <span>ClickUp kickoff review</span>
              </button>
            </div>
            <div className='mc-overview-grid'>
              <section className='mc-hero' aria-labelledby='mc-brief-title'>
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
                <h2>Departments</h2>
              </div>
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
                <h2>Sample mission</h2>
              </div>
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
                <button onClick={() => setView('board')}>Open sample board</button>
                <button onClick={() => setView('timeline')}>View timeline</button>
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
                  {overview.stale ? 'Refresh failed; showing the last successful snapshot.' : overview.message} Last
                  seen: {overview.fetchedAt ? new Date(overview.fetchedAt).toLocaleString() : 'unknown'}.
                </p>
                {liveTasks.length ? (
                  <div className='mc-board'>
                    {Array.from(new Set(liveTasks.map(t => t.status))).map(status => (
                      <section key={status} className='mc-board-column' data-status={status.toLowerCase()}>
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
                <section key={status} className='mc-board-column' data-status={status.toLowerCase()}>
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
                ['04', 'Ramon reviews the decision', 'An approval would be required before creating the ClickUp task.']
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
        <footer className='mc-footer'>Ramon AI Automation</footer>
      </main>
      {selectedTask && (
        <dialog
          ref={taskDialog}
          className='mc-modal'
          aria-labelledby='mc-task-title'
          onClose={() => setSelectedTask(null)}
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
