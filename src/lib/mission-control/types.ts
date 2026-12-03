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

export type MissionControlOverview = {
  status: MissionControlStatus
  source: 'hermes' | 'sample'
  board: { slug: string; name: string }
  fetchedAt: string | null
  stale: boolean
  tasks: MissionControlTask[]
  events: MissionControlEvent[]
  message?: string
}
