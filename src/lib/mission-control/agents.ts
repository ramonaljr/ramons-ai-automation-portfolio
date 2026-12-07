import { isUuid } from './consults'

export type AgentKind = 'worker' | 'task' | 'specialist'
export type AgentStatus = 'draft' | 'onboarding' | 'active' | 'paused' | 'retired'

// One row of the agent registry (mc_agents). The roster is data: the dashboard builds its agent
// list, names and departments from these rows instead of a fixed list.
export type AgentRosterEntry = {
  id: string
  slug: string
  kind: AgentKind
  displayName: string
  department: string
  hermesProfile: string
  toolPolicy: string
  allowApiFallback: boolean
  status: AgentStatus
}

const kinds = new Set<string>(['worker', 'task', 'specialist'])
const statuses = new Set<string>(['draft', 'onboarding', 'active', 'paused', 'retired'])
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

export function parseAgentRoster(value: unknown): AgentRosterEntry[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>

    if (
      !isUuid(row.id) ||
      typeof row.slug !== 'string' ||
      !slugPattern.test(row.slug) ||
      typeof row.kind !== 'string' ||
      !kinds.has(row.kind) ||
      typeof row.status !== 'string' ||
      !statuses.has(row.status) ||
      typeof row.displayName !== 'string' ||
      typeof row.department !== 'string' ||
      typeof row.hermesProfile !== 'string'
    ) {
      return []
    }

    return [
      {
        id: row.id,
        slug: row.slug,
        kind: row.kind as AgentKind,
        displayName: row.displayName.slice(0, 80),
        department: row.department.slice(0, 80),
        hermesProfile: row.hermesProfile.slice(0, 60),
        toolPolicy: typeof row.toolPolicy === 'string' ? row.toolPolicy : 'inference_only',
        allowApiFallback: row.allowApiFallback === true,
        status: row.status as AgentStatus
      }
    ]
  })
}

// The roster the dashboard shows: every agent that has not been retired, in registry order.
export function visibleRoster(roster: AgentRosterEntry[]) {
  return roster.filter(agent => agent.status !== 'retired')
}
