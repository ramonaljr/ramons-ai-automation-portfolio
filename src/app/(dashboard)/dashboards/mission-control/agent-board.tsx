'use client'

import { useState } from 'react'

import { formatStamp } from '@/lib/mission-control/time'

import './agent-board.css'

export type AgentBoardTask = {
  title: string
  owner: string
  status: string
  description: string
  evidence: string
  source?: 'mission' | 'hermes' | 'sample'
  rawStatus?: string
  id?: string
  missionId?: string
  missionTitle?: string
  priority?: string
  outputSummary?: string
  parents?: string[]
  children?: string[]

  /** How many identical cards (same mission, step title and lane) this one stands for. */
  repeatCount?: number
}

type AgentBoardProps = {
  tasks: AgentBoardTask[]
  liveTasks: AgentBoardTask[]
  missionTasks?: AgentBoardTask[]
  live: { stale: boolean; fetchedAt: string | null } | null
  initialSource?: 'missions' | 'live' | 'sample'
  onOpenTask: (task: AgentBoardTask) => void
}

export const KANBAN_LANES = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'review', label: 'Needs Review' },
  { id: 'done', label: 'Done' }
] as const

const CANONICAL_LANE_ORDER = new Map<string, number>(KANBAN_LANES.map((lane, index) => [lane.id, index]))
const CANONICAL_LANE_LABELS = new Map<string, string>(KANBAN_LANES.map(lane => [lane.id, lane.label]))

const STATUS_TO_LANE: Record<string, string> = {
  triage: 'backlog',
  waiting: 'backlog',
  queued: 'backlog',
  backlog: 'backlog',
  planned: 'backlog',
  todo: 'todo',
  'to do': 'todo',
  ready: 'todo',
  open: 'todo',
  in_progress: 'in_progress',
  'in progress': 'in_progress',
  running: 'in_progress',
  active: 'in_progress',
  blocked: 'blocked',
  returned: 'blocked',
  changes_requested: 'blocked',
  failed: 'blocked',
  review: 'review',
  'needs review': 'review',
  needs_review: 'review',
  submitted: 'review',
  awaiting_review: 'review',
  done: 'done',
  accepted: 'done',
  completed: 'done',
  archived: 'done'
}

export function normalizeKanbanStatus(status: string): string {
  const normalized = status.trim().toLowerCase()

  if (!normalized) return 'backlog'

  return STATUS_TO_LANE[normalized] ?? normalized
}

export function kanbanLaneLabel(laneId: string): string {
  return CANONICAL_LANE_LABELS.get(laneId) ?? laneId.replaceAll('_', ' ')
}

function orderOf(laneId: string) {
  return CANONICAL_LANE_ORDER.get(laneId) ?? KANBAN_LANES.length
}

export function AgentBoard({
  tasks,
  liveTasks,
  missionTasks = [],
  live,
  initialSource,
  onOpenTask
}: AgentBoardProps) {
  const [selectedSource, setSource] = useState<'missions' | 'live' | 'sample' | null>(initialSource ?? null)
  const [query, setQuery] = useState('')
  const [owner, setOwner] = useState('')
  const [status, setStatus] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)

  const defaultSource: 'missions' | 'live' | 'sample' =
    missionTasks.length > 0 ? 'missions' : live && liveTasks.length > 0 ? 'live' : 'sample'

  const source = selectedSource ?? defaultSource
  const activeTasks = source === 'missions' ? missionTasks : source === 'live' ? liveTasks : tasks

  const owners = Array.from(new Set(activeTasks.map(task => task.owner))).sort((a, b) => a.localeCompare(b))

  const extraLanes = Array.from(
    new Set(activeTasks.map(task => normalizeKanbanStatus(task.status)).filter(lane => !CANONICAL_LANE_ORDER.has(lane)))
  )

  const allLanes = [...KANBAN_LANES.map(lane => lane.id), ...extraLanes].sort((a, b) => orderOf(a) - orderOf(b))

  const selectedOwner = owners.includes(owner) ? owner : ''
  const selectedStatus = allLanes.includes(status) ? status : ''
  const normalizedQuery = query.trim().toLowerCase()

  const filtered = activeTasks.filter(task => {
    const taskLane = normalizeKanbanStatus(task.status)

    return (
      (!selectedOwner || task.owner === selectedOwner) &&
      (!selectedStatus || taskLane === selectedStatus) &&
      (!normalizedQuery ||
        [task.title, task.owner, task.status, taskLane, task.description, task.missionTitle ?? ''].some(value =>
          value.toLowerCase().includes(normalizedQuery)
        ))
    )
  })

  const filtering = Boolean(normalizedQuery || selectedOwner || selectedStatus)

  const visibleLanes = selectedStatus
    ? [selectedStatus]
    : filtering
      ? allLanes.filter(lane => filtered.some(task => normalizeKanbanStatus(task.status) === lane))
      : allLanes

  function clearFilters() {
    setOwner('')
    setStatus('')
    setQuery('')
  }

  function changeSource(next: 'missions' | 'live' | 'sample') {
    if (source === next) return
    setSource(next)
    clearFilters()
  }

  return (
    <section className='agent-board' aria-label='Task board'>
      <div className='agent-board-toolbar'>
        <div className='agent-board-top'>
          <div className='agent-board-sources' role='group' aria-label='Board data source'>
            <button type='button' aria-pressed={source === 'missions'} onClick={() => changeSource('missions')}>
              Live Missions
            </button>
            <button type='button' aria-pressed={source === 'live'} onClick={() => changeSource('live')}>
              Live Hermes
            </button>
            <button type='button' aria-pressed={source === 'sample'} onClick={() => changeSource('sample')}>
              Sample board
            </button>
          </div>
          <span className='agent-board-badge'>{source === 'missions' ? 'Live missions' : 'Read only'}</span>
        </div>
        <p className='agent-board-source-note'>
          {source === 'missions' ? (
            'Active mission assignments mapped across all 6 workflow stages.'
          ) : source === 'sample' ? (
            'Fictional, read-only Agency OS sample tasks across all 6 workflow stages.'
          ) : live ? (
            <>
              {live.stale ? 'Showing the last successful read-only snapshot.' : 'Read-only Hermes snapshot.'}{' '}
              {live.fetchedAt && (
                <>
                  Updated <time dateTime={live.fetchedAt}>{formatStamp(live.fetchedAt)}</time>.
                </>
              )}
            </>
          ) : (
            'A live Hermes snapshot is unavailable.'
          )}
        </p>
        {activeTasks.length > 0 && (
          <div id='mc-board-filters' className='agent-board-filters' data-expanded={filtersOpen}>
            <label>
              Search tasks
              <input
                type='search'
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder='Title, mission, or keyword'
              />
            </label>
            <label>
              Assignee
              <select value={selectedOwner} onChange={event => setOwner(event.target.value)}>
                <option value=''>All assignees</option>
                {owners.map(item => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select value={selectedStatus} onChange={event => setStatus(event.target.value)}>
                <option value=''>All statuses</option>
                {allLanes.map(item => (
                  <option key={item} value={item}>
                    {kanbanLaneLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {activeTasks.length > 0 && (
          <div className='agent-board-results'>
            <p aria-live='polite'>
              Showing {filtered.length} of {activeTasks.length} {activeTasks.length === 1 ? 'task' : 'tasks'}
            </p>
            <div>
              <button
                className='agent-board-filter-toggle'
                type='button'
                aria-label={filtersOpen ? 'Hide filters' : 'Filter tasks'}
                aria-expanded={filtersOpen}
                aria-controls='mc-board-filters'
                onClick={() => setFiltersOpen(open => !open)}
              >
                {filtersOpen ? 'Hide filters' : 'Filters'}
              </button>
              {filtering && (
                <button type='button' onClick={clearFilters}>
                  Clear filters
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {activeTasks.length === 0 ? (
        <div className='agent-board-empty'>
          <h3>
            {source === 'missions'
              ? 'No active mission assignments yet'
              : source === 'live' && !live
                ? 'Live Hermes is unavailable'
                : 'No tasks in this snapshot'}
          </h3>
          <p>
            {source === 'missions'
              ? 'Launch a mission with Add Task or explore the sample board.'
              : source === 'live' && !live
                ? 'Sample tasks are available to explore the board.'
                : 'Tasks will appear here when assigned.'}
          </p>
          {(source === 'live' || source === 'missions') && (
            <button type='button' onClick={() => changeSource('sample')}>
              Open sample board
            </button>
          )}
        </div>
      ) : (
        <>
          {filtered.length === 0 ? (
            <div className='agent-board-empty'>
              <h3>No matching tasks</h3>
              <p>Try a different keyword or clear the filters.</p>
            </div>
          ) : (
            <div className='agent-board-lanes'>
              {visibleLanes.map(lane => {
                const laneTasks = filtered.filter(task => normalizeKanbanStatus(task.status) === lane)

                return (
                  <section
                    className='agent-board-lane'
                    key={lane}
                    data-status={lane}
                    aria-label={kanbanLaneLabel(lane)}
                  >
                    <h3>
                      <span>{kanbanLaneLabel(lane)}</span>
                      <span className='agent-board-count'>{laneTasks.length}</span>
                    </h3>
                    {laneTasks.length === 0 ? (
                      <p className='agent-board-lane-empty'>No tasks</p>
                    ) : (
                      laneTasks.map((task, index) => (
                        <button
                          type='button'
                          className='agent-board-card'
                          key={task.id || `${task.title}-${index}`}
                          aria-haspopup='dialog'
                          onClick={() => onOpenTask(task)}
                        >
                          {(task.missionTitle || task.priority) && (
                            <span className='agent-board-card-meta'>
                              {task.missionTitle && (
                                <span className='agent-board-mission-tag'>{task.missionTitle}</span>
                              )}
                              {task.priority && (
                                <span className='agent-board-priority' data-priority={task.priority}>
                                  {task.priority}
                                </span>
                              )}
                            </span>
                          )}
                          <strong>
                            {task.title}
                            {task.repeatCount && task.repeatCount > 1 ? (
                              <span
                                className='agent-board-repeat'
                                title={`${task.repeatCount} identical steps in this lane`}
                              >
                                {' '}
                                ×{task.repeatCount}
                              </span>
                            ) : null}
                          </strong>
                          <span className='agent-board-description'>{task.description}</span>
                          <span className='agent-board-owner'>
                            <span aria-hidden='true'>{task.owner.charAt(0).toUpperCase()}</span>
                            {task.owner}
                          </span>
                        </button>
                      ))
                    )}
                  </section>
                )
              })}
            </div>
          )}
        </>
      )}
    </section>
  )
}
