'use client'

import { useState } from 'react'

import './agent-board.css'

export type AgentBoardTask = {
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

type AgentBoardProps = {
  tasks: AgentBoardTask[]
  liveTasks: AgentBoardTask[]
  live: { stale: boolean; fetchedAt: string | null } | null
  initialSource?: 'sample'
  onOpenTask: (task: AgentBoardTask) => void
}

const statusesByProgress = [
  'triage',
  'todo',
  'to do',
  'ready',
  'running',
  'in progress',
  'blocked',
  'review',
  'needs review',
  'done',
  'archived'
]

function orderOf(status: string) {
  const index = statusesByProgress.indexOf(status.toLowerCase())

  return index < 0 ? statusesByProgress.length : index
}

function statusTitle(status: string) {
  const names: Record<string, string> = { todo: 'To do', running: 'In progress', review: 'Needs review' }

  return names[status] ?? status.replaceAll('_', ' ')
}

export function AgentBoard({ tasks, liveTasks, live, initialSource, onOpenTask }: AgentBoardProps) {
  const [selectedSource, setSource] = useState<'live' | 'sample' | null>(initialSource ?? null)
  const [query, setQuery] = useState('')
  const [owner, setOwner] = useState('')
  const [status, setStatus] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const source = selectedSource ?? (live ? 'live' : 'sample')
  const activeTasks = source === 'live' ? liveTasks : tasks
  const owners = Array.from(new Set(activeTasks.map(task => task.owner))).sort((a, b) => a.localeCompare(b))
  const statuses = Array.from(new Set(activeTasks.map(task => task.status))).sort((a, b) => orderOf(a) - orderOf(b))
  const selectedOwner = owners.includes(owner) ? owner : ''
  const selectedStatus = statuses.includes(status) ? status : ''
  const normalizedQuery = query.trim().toLowerCase()

  const filtered = activeTasks.filter(
    task =>
      (!selectedOwner || task.owner === selectedOwner) &&
      (!selectedStatus || task.status === selectedStatus) &&
      (!normalizedQuery ||
        [task.title, task.owner, task.status, task.description].some(value =>
          value.toLowerCase().includes(normalizedQuery)
        ))
  )

  const filtering = Boolean(normalizedQuery || selectedOwner || selectedStatus)
  const visibleStatuses = filtering ? statuses.filter(lane => filtered.some(task => task.status === lane)) : statuses

  function clearFilters() {
    setOwner('')
    setStatus('')
    setQuery('')
  }

  function changeSource(next: 'live' | 'sample') {
    if (source === next) return
    setSource(next)
    clearFilters()
  }

  return (
    <section className='agent-board' aria-label='Task board'>
      <div className='agent-board-toolbar'>
        <div className='agent-board-top'>
          <div className='agent-board-sources' role='group' aria-label='Board data source'>
            <button type='button' aria-pressed={source === 'live'} onClick={() => changeSource('live')}>
              Live Hermes
            </button>
            <button type='button' aria-pressed={source === 'sample'} onClick={() => changeSource('sample')}>
              Sample board
            </button>
          </div>
          <span className='agent-board-badge'>Read only</span>
        </div>
        <p className='agent-board-source-note'>
          {source === 'sample' ? (
            'Fictional, read-only kickoff tasks.'
          ) : live ? (
            <>
              {live.stale ? 'Showing the last successful read-only snapshot.' : 'Read-only Hermes snapshot.'}{' '}
              {live.fetchedAt && (
                <>
                  Updated <time dateTime={live.fetchedAt}>{new Date(live.fetchedAt).toLocaleString()}</time>.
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
                placeholder='Title or keyword'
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
                {statuses.map(item => (
                  <option key={item} value={item}>
                    {statusTitle(item)}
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
          <h3>{source === 'live' && !live ? 'Live Hermes is unavailable' : 'No tasks in this snapshot'}</h3>
          <p>
            {source === 'live' && !live
              ? 'Sample tasks are available to explore the board.'
              : 'Tasks will appear here when assigned.'}
          </p>
          {source === 'live' && (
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
              {visibleStatuses.map(lane => {
                const laneTasks = filtered.filter(task => task.status === lane)

                return (
                  <section
                    className='agent-board-lane'
                    key={lane}
                    data-status={lane.toLowerCase()}
                    aria-label={statusTitle(lane)}
                  >
                    <h3>
                      <span>{statusTitle(lane)}</span>
                      <span className='agent-board-count'>{laneTasks.length}</span>
                    </h3>
                    {laneTasks.map((task, index) => (
                      <button
                        type='button'
                        className='agent-board-card'
                        key={task.id || `${task.title}-${index}`}
                        aria-haspopup='dialog'
                        onClick={() => onOpenTask(task)}
                      >
                        <strong>{task.title}</strong>
                        <span className='agent-board-description'>{task.description}</span>
                        <span className='agent-board-owner'>
                          <span aria-hidden='true'>{task.owner.charAt(0).toUpperCase()}</span>
                          {task.owner}
                        </span>
                      </button>
                    ))}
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
