'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'

import Link from 'next/link'

import {
  ArrowLeft,
  Bell,
  Check,
  FileText,
  OctagonAlert,
  PanelLeft,
  RotateCcw,
  Search,
  UserCheck,
  Workflow
} from 'lucide-react'
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react'

import { BRIGHTFOLD_DATASET } from './brightfold-dataset'
import { DatasetProvider, useDataset } from './dataset-context'
import { DashboardProvider, useDashboard } from './store'
import type { DashboardDataset, DashboardView } from './types'
import { RunIcon, UiIcon } from './ui'
import { AgentsView } from './views/agents-view'
import { AnalyticsView } from './views/analytics-view'
import { AuditView } from './views/audit-view'
import { AutosView } from './views/autos-view'
import { BrainView } from './views/brain-view'
import { ChatView } from './views/chat-view'
import { HomeView } from './views/home-view'
import { KanbanView } from './views/kanban-view'
import { KnowView } from './views/know-view'
import { IntegrationsView } from './views/links-view'
import { NotesView } from './views/notes-view'
import { PromptsView } from './views/prompts-view'
import { SettingsView } from './views/settings-view'
import { TeamView } from './views/team-view'
import { WorkflowsView } from './workflows/workflows-view'
import './agent-dashboard.css'

type SearchHit =
  | { key: string; kind: 'page'; label: string; meta: string; view: DashboardView; icon: string }
  | { key: string; kind: 'role'; label: string; meta: string; deptSlug: string; icon: string }
  | { key: string; kind: 'task'; label: string; meta: string; taskId: string; waiting: boolean }

function renderView(view: DashboardView): ReactNode {
  switch (view) {
    case 'home':
      return <HomeView />
    case 'agents':
      return <AgentsView />
    case 'brain':
      return <BrainView />
    case 'chat':
      return <ChatView />
    case 'flows':
      return <WorkflowsView />
    case 'kanban':
      return <KanbanView />
    case 'know':
      return <KnowView />
    case 'prompts':
      return <PromptsView />
    case 'links':
      return <IntegrationsView />
    case 'autos':
      return <AutosView />
    case 'numbers':
      return <AnalyticsView />
    case 'team':
      return <TeamView />
    case 'notes':
      return <NotesView />
    case 'audit':
      return <AuditView />
    case 'settings':
      return <SettingsView />
    default:
      return <HomeView />
  }
}

const subscribeNoop = () => () => {}

const getIsEmbedded = () => {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

const getServerIsEmbedded = () => false

function DashboardShellInner() {
  const dataset = useDataset()

  const {
    view,
    unreadCount,
    pendingApprovalCount,
    pendingProposedCount,
    emergencyPaused,
    toggleEmergencyPause,
    queuedTasks,
    chatThreads,
    approvedIds,
    toast,
    goView,
    openSwarm,
    openTaskCanvas,
    resetDemo
  } = useDashboard()

  const [collapsed, setCollapsed] = useState(false)
  const embedded = useSyncExternalStore(subscribeNoop, getIsEmbedded, getServerIsEmbedded)
  const [query, setQuery] = useState('')
  const [openHits, setOpenHits] = useState(false)
  const [activeHit, setActiveHit] = useState(0)

  const searchWrapRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()

  const allItems = useMemo<SearchHit[]>(() => {
    const pages: SearchHit[] = dataset.navGroups.flatMap(group =>
      group.items.map(item => ({
        key: `page-${item.id}`,
        kind: 'page',
        label: item.label,
        meta: 'Page',
        view: item.id,
        icon: item.icon
      }))
    )

    const roles: SearchHit[] = dataset.roles.map(role => ({
      key: `role-${role.id}`,
      kind: 'role',
      label: role.name,
      meta: role.deptName,
      deptSlug: role.deptSlug,
      icon: role.icon
    }))

    const seenTasks = new Set<string>()
    const tasks: SearchHit[] = []

    for (const task of dataset.taskRuns) {
      seenTasks.add(task.id)
      const isWaiting = task.status === 'waiting' && !approvedIds.has(task.id)

      tasks.push({
        key: `task-${task.id}`,
        kind: 'task',
        label: task.title,
        meta: `${task.customer} task`,
        taskId: task.id,
        waiting: isWaiting
      })
    }

    for (const task of queuedTasks) {
      if (seenTasks.has(task.id)) continue

      tasks.push({
        key: `kanban-${task.id}`,
        kind: 'task',
        label: task.title,
        meta: `${task.roleName} task`,
        taskId: task.canvasId,
        waiting: task.column === 'n'
      })
    }

    return [...pages, ...roles, ...tasks]
  }, [approvedIds, dataset.navGroups, dataset.roles, dataset.taskRuns, queuedTasks])

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase()

    if (!q) return []

    return allItems
      .filter(item => `${item.label} ${item.meta}`.toLowerCase().includes(q))
      .slice(0, 8)
  }, [allItems, query])

  const clampedActive = hits.length > 0 ? Math.min(activeHit, hits.length - 1) : 0

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchInputRef.current?.focus()
        setOpenHits(true)
      }
    }

    const handlePointer = (event: PointerEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target as Node)) {
        setOpenHits(false)
      }
    }

    window.addEventListener('keydown', handleKey)
    window.addEventListener('pointerdown', handlePointer)

    return () => {
      window.removeEventListener('keydown', handleKey)
      window.removeEventListener('pointerdown', handlePointer)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth > 800 || !navRef.current) return
    const activeButton = navRef.current.querySelector<HTMLButtonElement>('[aria-current="page"]')

    if (activeButton) {
      navRef.current.scrollTo({
        left: Math.max(0, activeButton.offsetLeft - 36),
        behavior: reduced ? 'auto' : 'smooth'
      })
    }
  }, [reduced, view])

  const selectHit = (hit: SearchHit) => {
    setQuery('')
    setOpenHits(false)
    setActiveHit(0)

    if (hit.kind === 'page') {
      goView(hit.view)

      return
    }

    if (hit.kind === 'role') {
      openSwarm(hit.deptSlug)

      return
    }

    openTaskCanvas(hit.taskId, hit.waiting ? 'waiting' : 'play')
  }

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setQuery('')
      setOpenHits(false)
      setActiveHit(0)
      searchInputRef.current?.blur()

      return
    }

    if (hits.length === 0) return

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpenHits(true)
      setActiveHit(prev => (prev + 1) % hits.length)

      return
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setOpenHits(true)
      setActiveHit(prev => (prev - 1 + hits.length) % hits.length)

      return
    }

    if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = hits[clampedActive] ?? hits[0]

      if (chosen) selectHit(chosen)
    }
  }

  const progressPct = Math.round((dataset.builtRolesCount / Math.max(dataset.plannedTotalRoles, 1)) * 100)
  const rootClassName = dataset.themeClass ? `bfs-app ${dataset.themeClass}` : 'bfs-app'

  return (
    <div className={rootClassName}>
      <div className={`bfs-shell ${collapsed ? 'bfs-app-min' : ''}`}>
        <aside className="bfs-aside" aria-label="Sidebar">
          <div className="bfs-brand">
            <span className="bfs-brand-mark" aria-hidden="true">
              <UiIcon name={dataset.brandIcon} />
            </span>
            <span className="bfs-nl">{dataset.brandName}</span>
            <button
              type="button"
              className="bfs-fold"
              aria-label={collapsed ? 'Open the menu' : 'Fold the menu'}
              onClick={() => setCollapsed(prev => !prev)}
            >
              <PanelLeft aria-hidden="true" />
            </button>
          </div>

          <nav ref={navRef} className="bfs-nav" aria-label="Dashboard">
            {dataset.navGroups.map(group => (
              <div key={group.title} className="contents">
                <small>{group.title}</small>
                {group.items.map(item => {
                  const active = view === item.id

                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => goView(item.id)}
                    >
                      {active && (
                        <motion.span
                          layoutId="bfs-nav-pill"
                          className="bfs-nav-pill"
                          transition={
                            reduced
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 460, damping: 36 }
                          }
                          aria-hidden="true"
                        />
                      )}
                      <UiIcon name={item.icon} />
                      <span className="bfs-nl bfs-nav-label">{item.label}</span>
                      {typeof item.count === 'number' && (
                        <span className="bfs-cnt">
                          {item.id === 'chat' ? chatThreads.length : item.count}
                        </span>
                      )}
                      {item.showUnreadBadge && (
                        <span
                          className="bfs-nav-badge"
                          data-n={unreadCount}
                          aria-label={`${unreadCount} unread notifications`}
                        >
                          {unreadCount}
                        </span>
                      )}
                      {item.showProposedBadge && pendingProposedCount > 0 && (
                        <span
                          className="bfs-nav-badge"
                          data-n={pendingProposedCount}
                          aria-label={`${pendingProposedCount} proposed memories waiting review`}
                        >
                          {pendingProposedCount}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            ))}
          </nav>

          <div className="bfs-foot">
            <b>
              Sample data · {dataset.builtRolesCount} roles
            </b>
            <span>
              {dataset.brandSubtitle}
            </span>
            <div className="bfs-bar" aria-hidden="true">
              <i style={{ width: `${progressPct}%` }} />
            </div>
            <div className="bfs-foot-actions">
              {!embedded && (
                <Link href={dataset.backHref} className="bfs-foot-link">
                  <ArrowLeft aria-hidden="true" />
                  {dataset.backLabel}
                </Link>
              )}
              <button type="button" className="bfs-foot-reset" onClick={resetDemo}>
                <RotateCcw aria-hidden="true" />
                Reset demo
              </button>
            </div>
          </div>
        </aside>

        <div className="bfs-col">
          <div className="bfs-mobile-actions">
            {!embedded && (
              <Link href={dataset.backHref} className="bfs-mobile-back">
                <ArrowLeft aria-hidden="true" />
                {dataset.backLabel}
              </Link>
            )}
            <button type="button" className="bfs-mobile-back" onClick={resetDemo}>
              <RotateCcw aria-hidden="true" />
              Reset demo
            </button>
          </div>

          <div className="bfs-tb">
            <div ref={searchWrapRef} className="bfs-find">
              <label>
                <Search aria-hidden="true" />
                <span className="bfs-sr">Search pages, roles, and tasks</span>
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  placeholder="Search pages, roles, and tasks"
                  autoComplete="off"
                  onFocus={() => setOpenHits(true)}
                  onChange={event => {
                    setQuery(event.target.value)
                    setActiveHit(0)
                    setOpenHits(true)
                  }}
                  onKeyDown={handleSearchKeyDown}
                />
                <kbd>⌘K</kbd>
              </label>

              {openHits && query.trim().length > 0 && (
                <div className="bfs-hits" role="listbox" aria-label="Search results">
                  {hits.length === 0 ? (
                    <p>Nothing found</p>
                  ) : (
                    hits.map((hit, idx) => (
                      <button
                        key={hit.key}
                        type="button"
                        role="option"
                        aria-selected={idx === clampedActive}
                        data-active={idx === clampedActive ? 'true' : undefined}
                        onMouseEnter={() => setActiveHit(idx)}
                        onClick={() => selectHit(hit)}
                      >
                        {hit.kind === 'page' && <UiIcon name={hit.icon} />}
                        {hit.kind === 'role' && (
                          <RunIcon name={hit.icon as Parameters<typeof RunIcon>[0]['name']} />
                        )}
                        {hit.kind === 'task' && (
                          hit.waiting ? (
                            <Workflow aria-hidden="true" />
                          ) : (
                            <FileText aria-hidden="true" />
                          )
                        )}
                        <span className="truncate">{hit.label}</span>
                        <small>{hit.meta}</small>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              className="bfs-bell"
              aria-label={`Approvals (${pendingApprovalCount} waiting)`}
              data-n={pendingApprovalCount}
              onClick={() => goView('notes')}
            >
              <Bell aria-hidden="true" />
              <i className="bfs-bell-dot" aria-hidden="true" />
            </button>

            <div className="bfs-me">
              <span className="bfs-ic" aria-hidden="true">
                <UserCheck />
              </span>
              <b>{dataset.ownerLabel}</b>
            </div>
          </div>

          <main className="bfs-main" id="bfs-main-content">
            {emergencyPaused && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
                style={{
                  background: 'var(--bfs-bad-bg, #fde2de)',
                  borderColor: 'var(--bfs-bad-border, #e58e80)',
                  color: 'var(--bfs-bad, #9f2d20)'
                }}
              >
                <span className="flex items-center gap-2 font-medium">
                  <OctagonAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Emergency Pause active: all AI agents are paused while fixed safety checks stay online.
                </span>
                <button type="button" className="bfs-sm" onClick={toggleEmergencyPause}>
                  Resume agents
                </button>
              </div>
            )}
            <motion.div
              key={view}
              initial={reduced ? false : { opacity: 0.01, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                reduced
                  ? { duration: 0 }
                  : { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }
              }
              className="min-w-0"
            >
              {renderView(view)}
            </motion.div>
          </main>
        </div>
      </div>

      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast}
            className="bfs-toast"
            role="status"
            aria-live="polite"
            initial={reduced ? false : { opacity: 0, y: 20, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 12, x: '-50%' }}
            transition={{ duration: reduced ? 0 : 0.26, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <Check aria-hidden="true" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function AgentDashboardShell({ dataset = BRIGHTFOLD_DATASET }: { dataset?: DashboardDataset }) {
  return (
    <MotionConfig reducedMotion="user">
      <DatasetProvider dataset={dataset}>
        <DashboardProvider>
          <DashboardShellInner />
        </DashboardProvider>
      </DatasetProvider>
    </MotionConfig>
  )
}
