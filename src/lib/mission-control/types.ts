import type { RuntimeDispatchSettings } from './runtime-limits'

export type MissionControlStatus = 'connected' | 'sample' | 'disconnected' | 'error'

export type MissionControlTask = {
  id: string
  title: string
  body?: string
  status: string
  assignee?: string
  priority?: number
  createdAt?: string
  updatedAt?: string
  parents: string[]
  children: string[]
  blockers: string[]
  reviewRequested: boolean
}

export type MissionControlEvent = {
  id: string
  taskId?: string
  kind: string
  at: string
  summary?: string
}

export type HermesBoardAgent = {
  profile: string
  status: 'working' | 'idle' | 'unknown'
  runningTaskIds: string[]
  lastTaskActivityAt?: string
}

export type HermesTelemetry = {
  board: 'live' | 'stale' | 'unavailable' | 'sample'
  boardCoverage?: 'complete' | 'partial'
  taskHistory: 'available' | 'partial' | 'unavailable' | 'sample'
  runStream: 'unavailable'
  agents: HermesBoardAgent[]
  detailCoverage: { requested: number; received: number }
}

export type MissionControlOverview = {
  status: MissionControlStatus
  source: 'hermes' | 'sample' | 'unavailable'
  board: { slug: string; name: string }
  fetchedAt: string | null
  stale: boolean
  tasks: MissionControlTask[]
  events: MissionControlEvent[]
  message?: string
  telemetry?: HermesTelemetry
}

export type HermesAssignmentAttempt = {
  missionId: string
  assignmentId: string
  purpose: 'assignment' | 'review'
  startedAt: string
  leaseUntil: string
  runId: string | null
  finishedAt?: string | null
  errorCode?: string | null
  modelServed?: string | null
  usage?: Partial<
    Record<
      'input_tokens' | 'output_tokens' | 'total_tokens' | 'cache_read_tokens' | 'cache_write_tokens' | 'cost_usd',
      number
    >
  > | null
  status: 'leased' | 'running' | 'submitted' | 'blocked' | 'expired' | 'superseded'
}

export type HermesWorkerDiagnostics = {
  status: 'current' | 'stale' | 'not_configured' | 'unavailable'
  lastPollAt: string | null
  settings?: RuntimeDispatchSettings | null
  dispatchPaused?: boolean
  maxConcurrent?: number
  dailyTokenBudget?: number | null
  dailyCostBudgetUsd?: number | null
  profiles: {
    profile: string
    lastCheck: 'ready' | 'unavailable' | 'tools_enabled' | null
    active: HermesAssignmentAttempt[]
    latest: HermesAssignmentAttempt | null
  }[]
}
