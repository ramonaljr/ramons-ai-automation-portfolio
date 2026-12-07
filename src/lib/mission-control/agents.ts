import { z } from 'zod'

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

  // The newest lifecycle audit event, when the registry reports one.
  lastEvent: AgentLastEvent | null
}

export type AgentLastEvent = { event: string; fromStatus: string | null; toStatus: string | null; at: string }

const kinds = new Set<string>(['worker', 'task', 'specialist'])
const statuses = new Set<string>(['draft', 'onboarding', 'active', 'paused', 'retired'])
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

function parseLastEvent(value: unknown): AgentLastEvent | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>

  if (typeof row.event !== 'string' || typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) return null

  return {
    event: row.event.slice(0, 60),
    fromStatus: typeof row.fromStatus === 'string' ? row.fromStatus : null,
    toStatus: typeof row.toStatus === 'string' ? row.toStatus : null,
    at: row.at
  }
}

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
        status: row.status as AgentStatus,
        lastEvent: parseLastEvent(row.lastEvent)
      }
    ]
  })
}

// The roster the dashboard shows: every agent that has not been retired, in registry order.
export function visibleRoster(roster: AgentRosterEntry[]) {
  return roster.filter(agent => agent.status !== 'retired')
}

// Owner lifecycle commands. Resume is a move back to active; onboarding and the check gate that
// leads to active belong to the onboarding flow, so this endpoint accepts only these three.
export const agentTransitionSchema = z
  .object({
    agentId: z.string().refine(isUuid, 'A valid agent id is required'),
    action: z.enum(['pause', 'resume', 'retire']),

    // The status the screen last showed; the database refuses the change if it moved since.
    expectedStatus: z.enum(['draft', 'onboarding', 'active', 'paused', 'retired']).optional(),
    note: z.string().trim().max(500).optional()
  })
  .strict()

export type AgentTransitionCommand = z.infer<typeof agentTransitionSchema>
export type AgentAction = AgentTransitionCommand['action']

export const agentActionTarget: Record<AgentAction, AgentStatus> = {
  pause: 'paused',
  resume: 'active',
  retire: 'retired'
}

// The actions the Roster offers for a status. Retired is terminal and offers none.
export function availableAgentActions(status: AgentStatus): AgentAction[] {
  if (status === 'active') return ['pause', 'retire']
  if (status === 'paused') return ['resume', 'retire']
  if (status === 'draft' || status === 'onboarding') return ['retire']

  return []
}

export type RosterTableRow = {
  id: string
  name: string
  kind: AgentKind
  department: string
  profile: string
  status: AgentStatus
  lastEvent: string
  lastEventAt: string | null
  actions: AgentAction[]
}

export function describeLastEvent(event: AgentLastEvent | null) {
  if (!event) return 'No events yet'
  if (event.event === 'status_change' && event.toStatus) return `Moved to ${event.toStatus}`
  if (event.event === 'seeded') return 'Added to the roster'

  return event.event.replace(/_/g, ' ')
}

// The Roster table model: every agent, retired ones last, with the actions the owner may take.
export function buildRosterTable(roster: AgentRosterEntry[]): RosterTableRow[] {
  const live = roster.filter(agent => agent.status !== 'retired')
  const retired = roster.filter(agent => agent.status === 'retired')

  return [...live, ...retired].map(agent => ({
    id: agent.id,
    name: agent.displayName,
    kind: agent.kind,
    department: agent.department,
    profile: agent.hermesProfile,
    status: agent.status,
    lastEvent: describeLastEvent(agent.lastEvent),
    lastEventAt: agent.lastEvent?.at ?? null,
    actions: availableAgentActions(agent.status)
  }))
}
