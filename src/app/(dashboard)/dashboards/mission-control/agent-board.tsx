'use client'

import { useState } from 'react'

import { formatStamp } from '@/lib/mission-control/time'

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
  liveUpdates?: boolean
  initialSource?: 'missions' | 'live' | 'sample'
  ownerFilter?: string
  onOwnerFilterChange?: (next: string) => void
  onOpenTask: (task: AgentBoardTask) => void
  onNewMission?: () => void
}

// A long lane shows its newest few; the rest open in place.
const FIRST_CARDS = 5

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
  waiting_owner: 'review',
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
  liveUpdates = false,
  initialSource,
  ownerFilter,
  onOwnerFilterChange,
  onOpenTask,
  onNewMission
}: AgentBoardProps) {
  const [selectedSource, setSource] = useState<'missions' | 'live' | 'sample' | null>(initialSource ?? null)
  const [query, setQuery] = useState('')
  const [internalOwner, setInternalOwner] = useState('')
  const [status, setStatus] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [openLanes, setOpenLanes] = useState<string[]>([])

  const controlledOwner = ownerFilter !== undefined
  const owner = controlledOwner ? ownerFilter : internalOwner

  function setOwner(next: string) {
    if (controlledOwner) onOwnerFilterChange?.(next)
    else setInternalOwner(next)
  }

  const defaultSource: 'missions' | 'live' | 'sample' =
    missionTasks.length > 0 ? 'missions' : live && liveTasks.length > 0 ? 'live' : 'missions'

  const source = selectedSource ?? defaultSource
  const activeTasks = source === 'missions' ? missionTasks : source === 'live' ? liveTasks : tasks

  const owners = Array.from(new Set(activeTasks.map(task => task.owner))).sort((a, b) => a.localeCompare(b))

  const extraLanes = Array.from(
    new Set(activeTasks.map(task => normalizeKanbanStatus(task.status)).filter(lane => !CANONICAL_LANE_ORDER.has(lane)))
  )

  const allLanes = [...KANBAN_LANES.map(lane => lane.id), ...extraLanes].sort((a, b) => orderOf(a) - orderOf(b))

  const selectedOwner = owner
  const selectedStatus = allLanes.includes(status) ? status : ''
  const normalizedQuery = query.trim().toLowerCase()

  const filtered = activeTasks.filter(task => {
    const taskLane = normalizeKanbanStatus(task.status)
    const ownerMatch = !selectedOwner || task.owner.toLowerCase() === selectedOwner.toLowerCase()

    return (
      ownerMatch &&
      (!selectedStatus || taskLane === selectedStatus) &&
      (!normalizedQuery ||
        [task.title, task.owner, task.status, task.rawStatus ?? '', taskLane, task.description, task.missionTitle ?? ''].some(
          value => value.toLowerCase().includes(normalizedQuery)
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
      <div className='mc-board-bar'>
        {activeTasks.length > 0 && (
          <input
            type='search'
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder='Find a task'
            aria-label='Search tasks by title, mission or keyword'
          />
        )}
        <button
          type='button'
          className='mc-btn-ghost'
          aria-expanded={filtersOpen}
          aria-controls='mc-board-filters'
          onClick={() => setFiltersOpen(open => !open)}
        >
          {filtersOpen ? 'Hide filters' : 'Filters'}
        </button>
        {filtering && (
          <button type='button' className='mc-btn-ghost' onClick={clearFilters}>
            Clear filters
          </button>
        )}
        <p aria-live='polite'>
          {filtering ? `${filtered.length} of ${activeTasks.length} tasks · ` : ''}
          {source === 'missions'
            ? liveUpdates
              ? 'Updates live'
              : 'Updates every minute'
            : source === 'sample'
              ? 'Sample tasks, for looking around'
              : live
                ? `Read only${live.stale ? ', last good copy' : ''}${live.fetchedAt ? ` · ${formatStamp(live.fetchedAt)}` : ''}`
                : 'Hermes board unavailable'}
        </p>
      </div>

      {filtersOpen && (
        <div id='mc-board-filters' className='mc-board-filters'>
          <label>
            Assignee
            <select value={selectedOwner} onChange={event => setOwner(event.target.value)}>
              <option value=''>Everyone</option>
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
              <option value=''>Any status</option>
              {allLanes.map(item => (
                <option key={item} value={item}>
                  {kanbanLaneLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tasks from
            <select value={source} onChange={event => changeSource(event.target.value as 'missions' | 'live' | 'sample')}>
              <option value='missions'>Missions</option>
              <option value='live'>Hermes board</option>
              {tasks.length > 0 && <option value='sample'>Sample tasks</option>}
            </select>
          </label>
        </div>
      )}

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
              ? 'Launch a mission to see assignments flow across all six lanes.'
              : source === 'live' && !live
                ? 'Switch back to Missions to inspect active work.'
                : 'Tasks will appear here when assigned.'}
          </p>
          {source === 'missions' && onNewMission && (
            <button type='button' onClick={onNewMission}>
              New mission
            </button>
          )}
        </div>
      ) : (
        <>
          {filtered.length === 0 ? (
            <div className='agent-board-empty'>
              <h3>No matching tasks</h3>
              <p>Try a different keyword or clear the filters.</p>
              <button type='button' onClick={clearFilters}>
                Clear filters
              </button>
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
                      (openLanes.includes(lane) ? laneTasks : laneTasks.slice(0, FIRST_CARDS)).map((task, index) => (
                        <button
                          type='button'
                          className='agent-board-card'
                          key={task.id || `${task.title}-${index}`}
                          aria-haspopup='dialog'
                          onClick={() => onOpenTask(task)}
                        >
                          <div className='agent-board-card-meta'>
                            {task.rawStatus === 'waiting_owner' && (
                              <span className='agent-board-waiting-pill'>Waiting on you</span>
                            )}
                            {task.priority && task.priority !== 'normal' && (
                              <span className='agent-board-priority' data-priority={task.priority}>
                                {task.priority}
                              </span>
                            )}
                          </div>
                          <strong>
                            {task.missionTitle || task.title}
                            {task.repeatCount && task.repeatCount > 1 ? ` ×${task.repeatCount}` : ''}
                          </strong>
                          {task.missionTitle && <span className='agent-board-description'>{task.title}</span>}
                          <span className='agent-board-owner'>{task.owner}</span>
                        </button>
                      ))
                    )}
                    {laneTasks.length > FIRST_CARDS && (
                      <button
                        type='button'
                        className='mc-btn-ghost mc-show-all'
                        onClick={() =>
                          setOpenLanes(lanes =>
                            lanes.includes(lane) ? lanes.filter(item => item !== lane) : [...lanes, lane]
                          )
                        }
                      >
                        {openLanes.includes(lane) ? 'Show fewer' : `${laneTasks.length - FIRST_CARDS} more`}
                      </button>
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
