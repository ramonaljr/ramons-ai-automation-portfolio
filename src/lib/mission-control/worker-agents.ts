import { z } from 'zod'

import { agentName } from './agent-identity'
import { isUuid } from './consults'

// Ramon's persistent worker agents (Nash, Chief of Staff, and Miku, Orchestrator): the inbox, the always-on triggers routed to them
// and the shared owner memory. The database (mc_worker_agents_overview) owns the numbers; this file
// only validates what the dashboard renders and what the routing route accepts.

export type WorkerAgentSchedule = { template: string; cadenceDays: number; enabled: boolean }
export type WorkerAgentEventSource = { id: string; source: string }

export type WorkerAgent = {
  id: string
  slug: string
  displayName: string
  status: string
  inboxOpen: number
  schedules: WorkerAgentSchedule[]
  eventSources: WorkerAgentEventSource[]
}

export type WorkerAgentsOverview = {
  agents: WorkerAgent[]
  ownerMemory: { active: number; proposed: number }
}

const templatePattern = /^[a-z0-9_]{1,60}$/
const sourcePattern = /^[a-z]{1,20}$/

function count(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function parseSchedule(value: unknown): WorkerAgentSchedule | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>

  if (typeof row.template !== 'string' || !templatePattern.test(row.template)) return null
  if (row.cadenceDays !== 1 && row.cadenceDays !== 7) return null

  return { template: row.template, cadenceDays: row.cadenceDays, enabled: row.enabled === true }
}

function parseEventSource(value: unknown): WorkerAgentEventSource | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>

  if (!isUuid(row.id) || typeof row.source !== 'string' || !sourcePattern.test(row.source)) return null

  return { id: row.id, source: row.source }
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(parse).filter((item): item is T => item !== null) : []
}

export function parseWorkerAgentsOverview(value: unknown): WorkerAgentsOverview {
  const empty = { agents: [], ownerMemory: { active: 0, proposed: 0 } }

  if (!value || typeof value !== 'object') return empty
  const body = value as Record<string, unknown>
  const memory = (body.ownerMemory ?? {}) as Record<string, unknown>
  const agents: WorkerAgent[] = []

  for (const item of Array.isArray(body.agents) ? body.agents : []) {
    if (!item || typeof item !== 'object') continue
    const row = item as Record<string, unknown>

    if (!isUuid(row.id) || typeof row.slug !== 'string' || typeof row.displayName !== 'string') continue

    agents.push({
      id: row.id,
      slug: row.slug,
      displayName: agentName(row.slug, row.displayName).slice(0, 80),
      status: typeof row.status === 'string' ? row.status : 'draft',
      inboxOpen: count(row.inboxOpen),
      schedules: parseList(row.schedules, parseSchedule),
      eventSources: parseList(row.eventSources, parseEventSource)
    })
  }

  return { agents, ownerMemory: { active: count(memory.active), proposed: count(memory.proposed) } }
}

// Route a schedule or an event-intake credential to a worker agent, or clear the route (agentId null).
// The database refuses any target that is not an active worker agent of this owner.
export const workerRouteSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('schedule'),
    template: z.string().regex(templatePattern),
    agentId: z.string().uuid().nullable()
  }),
  z.object({
    kind: z.literal('event_source'),
    credentialId: z.string().uuid(),
    agentId: z.string().uuid().nullable()
  })
])

export type WorkerRouteCommand = z.infer<typeof workerRouteSchema>

// "weekly_review" -> "Weekly review"
export function templateLabel(template: string): string {
  const spaced = template.replaceAll('_', ' ')

  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function triggerSummary(agent: WorkerAgent): string[] {
  return [
    ...agent.schedules.map(
      schedule =>
        `${templateLabel(schedule.template)} · ${schedule.cadenceDays === 1 ? 'daily' : 'weekly'}${schedule.enabled ? '' : ' (off)'}`
    ),
    ...agent.eventSources.map(source => `${source.source} events`)
  ]
}
