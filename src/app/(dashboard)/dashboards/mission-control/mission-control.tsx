'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'

import Link from 'next/link'
import { Bot, Compass, LayoutGrid, LockKeyhole, SlidersHorizontal, Sun, X } from 'lucide-react'

import { getSupabase } from '@/lib/supabase'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import { missionControlSample } from '@/lib/mission-control/sample'
import { parseView, type View } from '@/lib/mission-control/views'

import { type AgentBoardTask } from './agent-board'
import { AppearanceSettings, useMissionAppearance } from './appearance'
import { AgentsView } from './views/agents-view'
import { MissionsView } from './views/missions-view'
import { SettingsView } from './views/settings-view'
import { TodayView } from './views/today-view'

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


const nav: { id: View; label: string; icon: typeof Sun }[] = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'missions', label: 'Missions', icon: Compass },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal }
]

const titles: Record<View, string> = {
  today: 'Good to see you, Ramon.',
  missions: 'Missions',
  agents: 'Agents',
  settings: 'Settings'
}

const viewDescriptions: Record<View, string> = {
  today: 'What needs you, what is moving, and what it costs.',
  missions: 'Objectives, tasks, approvals and their timeline.',
  agents: 'Who is working, the board, and how the company performs.',
  settings: 'Limits, rhythms and the knowledge library.'
}

export function MissionControl() {
  const [view, setView] = useState<View>('today')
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
      url.hash = 'agents'
      window.history.pushState(null, '', url)
    }
  }

  useEffect(() => {
    if (view !== 'agents' || overview?.source !== 'hermes') return
    const id = new URLSearchParams(window.location.search).get('task')
    const task = liveTasks.find(item => item.id === id)

    if (task) setSelectedTask(task)
    else if (!id && taskDialog.current?.open) taskDialog.current.close()

    // The task snapshot changes only when the overview changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, overview, locationVersion])

  const description = viewDescriptions[view]

  return (
    <div
      className='mc mc-shell'
      data-wallpaper={appearance.wallpaper}
      data-motion={motionEnabled ? 'on' : 'off'}
      style={{ '--mc-wall-dim': appearance.dim / 100 } as CSSProperties}
    >
      <div className='mc-wallpaper' aria-hidden='true' />
      <header className='mc-topbar'>
        <div className='mc-wrap mc-header-grid'>
          <button type='button' className='mc-brand' onClick={() => setView('today')}>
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
                    event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
                  }}
                  aria-current={view === id ? 'page' : undefined}
                >
                  <Icon size={17} aria-hidden='true' />
                  <span className='mc-nav-label'>{label}</span>
                  <span className='mc-nav-short'>{label}</span>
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
              {view === 'today' && <p className='mc-eyebrow'>Today</p>}
              <h1>{titles[view]}</h1>
              {description && <p>{description}</p>}
            </div>
          </div>
          {view === 'today' && <TodayView overview={overview} connection={connection} />}
          {view === 'missions' && <MissionsView />}
          {view === 'agents' && (
            <AgentsView overview={overview} sampleTasks={tasks} liveTasks={liveTasks} onOpenTask={openTask} />
          )}
          {view === 'settings' && <SettingsView overview={overview} connection={connection} />}
        </div>
        <footer className='mc-footer'>Ramon AI Automation</footer>
      </main>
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
