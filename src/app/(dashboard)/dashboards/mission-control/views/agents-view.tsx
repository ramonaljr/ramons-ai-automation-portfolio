'use client'

import { useState } from 'react'

import { Activity } from 'lucide-react'

import type { MissionControlOverview } from '@/lib/mission-control/types'

import { AgentBoard } from '../agent-board'
import type { AgentBoardTask } from '../agent-board'
import { CompanyPerformance } from '../company-performance'
import { LiveMissions } from '../live-missions'

export type AgentsViewProps = {
  overview: MissionControlOverview | null
  sampleTasks: AgentBoardTask[]
  liveTasks: AgentBoardTask[]
  onOpenTask: (task: AgentBoardTask) => void
}

type AgentsTab = 'queues' | 'board' | 'performance'

export function AgentsView({ overview, sampleTasks, liveTasks, onOpenTask }: AgentsViewProps) {
  const [tab, setTab] = useState<AgentsTab>('queues')

  return (
    <div className='mc-tabbed-view'>
      <div className='mc-subtabs' role='tablist' aria-label='Agents sections'>
        <button type='button' role='tab' aria-selected={tab === 'queues'} onClick={() => setTab('queues')}>
          Department Queues
        </button>
        <button type='button' role='tab' aria-selected={tab === 'board'} onClick={() => setTab('board')}>
          Kanban Board
        </button>
        <button type='button' role='tab' aria-selected={tab === 'performance'} onClick={() => setTab('performance')}>
          Performance &amp; Telemetry
        </button>
      </div>

      {tab === 'queues' && <LiveMissions view='agents' />}

      {tab === 'board' && (
        <AgentBoard
          tasks={sampleTasks}
          liveTasks={liveTasks}
          live={overview?.source === 'hermes' ? overview : null}
          onOpenTask={onOpenTask}
        />
      )}

      {tab === 'performance' && (
        <>
          <section className='mc-panel mc-list-panel'>
            <div className='mc-panel-heading'>
              <div>
                <span>TELEMETRY</span>
                <h3>Hermes observations</h3>
              </div>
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
              <span className='mc-health-label'>{overview?.telemetry?.taskHistory?.toUpperCase() ?? 'UNAVAILABLE'}</span>
            </div>
          </section>
          <CompanyPerformance />
        </>
      )}
    </div>
  )
}
