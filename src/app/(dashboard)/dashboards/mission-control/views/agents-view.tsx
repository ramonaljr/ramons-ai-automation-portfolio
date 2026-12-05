'use client'

import type { MissionControlOverview } from '@/lib/mission-control/types'

import type { AgentBoardTask } from '../agent-board'

export type AgentsViewProps = {
  overview: MissionControlOverview | null
  sampleTasks: AgentBoardTask[]
  liveTasks: AgentBoardTask[]
  onOpenTask: (task: AgentBoardTask) => void
}

export function AgentsView({ liveTasks }: AgentsViewProps) {
  return <p className='mc-note'>{liveTasks.length} live tasks</p>
}
