'use client'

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

export function AgentsView({ overview, sampleTasks, liveTasks, onOpenTask }: AgentsViewProps) {
  return (
    <>
      <LiveMissions view='agents' />
      <AgentBoard
        tasks={sampleTasks}
        liveTasks={liveTasks}
        live={overview?.source === 'hermes' ? overview : null}
        onOpenTask={onOpenTask}
      />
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
  )
}
