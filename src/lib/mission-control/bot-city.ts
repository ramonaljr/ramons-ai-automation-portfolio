import { approvedTools, type AgentRosterEntry } from './agents'
import type { Mission, MissionAssignment } from './missions'

/**
 * Bot City places every agent on a map from its real state. Each department is a district, and inside
 * a district an agent stands at one of four spots: home when idle, the workshop while working, the
 * gate when its work waits on the owner, and the repair shop when it is blocked. Everything here is
 * pure so the same data always draws the same city.
 */

export type CitySpot = 'home' | 'workshop' | 'gate' | 'repair'

export type CityState = 'idle' | 'queued' | 'working' | 'waiting_engine' | 'needs_you' | 'blocked' | 'paused'

export type CityStep = {
  missionId: string
  missionTitle: string
  assignmentId: string
  title: string
  version: number
  status: MissionAssignment['status']
  canReturn: boolean
}

export type CityAgent = {
  slug: string
  name: string
  job: string
  engine: string
  skills: string[]
  maxAtOnce: number
  state: CityState
  spot: CitySpot
  bubble: string
  step: CityStep | null
  openSteps: number
}

export type CityDistrict = { id: string; name: string; engine: string; agents: CityAgent[] }

export type CityInput = {
  roster: AgentRosterEntry[]
  missions: Mission[]
  engineOnline: boolean
  engineName?: string
}

const skillLabels = new Map<string, string>(approvedTools.map(tool => [tool.id, tool.label]))

const spotFor: Record<CityState, CitySpot> = {
  idle: 'home',
  paused: 'home',
  queued: 'workshop',
  working: 'workshop',
  waiting_engine: 'workshop',
  needs_you: 'gate',
  blocked: 'repair'
}

export function districtId(department: string) {
  return (
    department
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'general'
  )
}

function bubbleFor(state: CityState, step: CityStep | null): string {
  switch (state) {
    case 'needs_you':
      return `Ready for your review: ${step?.title ?? 'a step'}`
    case 'blocked':
      return `Stuck on: ${step?.title ?? 'a step'}`
    case 'working':
      return `Working on: ${step?.title ?? 'a step'}`
    case 'waiting_engine':
      return `Waiting for Hermes to come online: ${step?.title ?? 'a step'}`
    case 'queued':
      return `Up next: ${step?.title ?? 'a step'}`
    case 'paused':
      return 'Paused'
    default:
      return 'Free for new work'
  }
}

/** The single step that decides where an agent stands, most urgent first. */
function pickStep(steps: CityStep[]): CityStep | null {
  const order: MissionAssignment['status'][] = ['submitted', 'blocked', 'returned', 'in_progress', 'ready']

  for (const status of order) {
    const found = steps.find(step => step.status === status)

    if (found) return found
  }

  return null
}

export function agentState(
  status: AgentRosterEntry['status'],
  step: CityStep | null,
  engineOnline: boolean
): CityState {
  if (step?.status === 'submitted') return 'needs_you'
  if (step && (step.status === 'blocked' || step.status === 'returned')) return 'blocked'
  if (status === 'paused') return 'paused'
  if (step?.status === 'in_progress') return engineOnline ? 'working' : 'waiting_engine'
  if (step?.status === 'ready') return engineOnline ? 'queued' : 'waiting_engine'

  return 'idle'
}

export function buildCity({ roster, missions, engineOnline, engineName = 'Hermes' }: CityInput): CityDistrict[] {
  const stepsByAgent = new Map<string, CityStep[]>()

  for (const mission of missions) {
    if (mission.lifecycle !== 'active') continue

    for (const a of mission.assignments) {
      if (a.status === 'accepted' || a.status === 'waiting') continue
      const list = stepsByAgent.get(a.assignee) ?? []

      list.push({
        missionId: mission.id,
        missionTitle: mission.title,
        assignmentId: a.id,
        title: a.title,
        version: a.version,
        status: a.status,
        canReturn: a.executionMode !== 'external_receipt'
      })
      stepsByAgent.set(a.assignee, list)
    }
  }

  const districts = new Map<string, CityDistrict>()

  for (const entry of roster) {
    if (entry.status === 'retired' || entry.status === 'draft') continue
    const steps = stepsByAgent.get(entry.slug) ?? []
    const step = pickStep(steps)
    const state = agentState(entry.status, step, engineOnline)
    const id = districtId(entry.department)
    const district = districts.get(id) ?? { id, name: entry.department, engine: engineName, agents: [] }

    district.agents.push({
      slug: entry.slug,
      name: entry.displayName,
      job: entry.department,
      engine: engineName,
      skills: entry.toolAllowlist.map(tool => skillLabels.get(tool) ?? tool),
      maxAtOnce: entry.maxConcurrent,
      state,
      spot: spotFor[state],
      bubble: bubbleFor(state, step),
      step,
      openSteps: steps.length
    })
    districts.set(id, district)
  }

  const rank: Record<CityState, number> = {
    needs_you: 0,
    blocked: 1,
    working: 2,
    waiting_engine: 3,
    queued: 4,
    idle: 5,
    paused: 6
  }

  return Array.from(districts.values())
    .map(d => ({
      ...d,
      agents: d.agents.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name))
    }))
    .sort((a, b) => {
      const urgent = (d: CityDistrict) => Math.min(...d.agents.map(agent => rank[agent.state]))

      return urgent(a) - urgent(b) || a.name.localeCompare(b.name)
    })
}

/** Where on the district tile an agent stands, as percentages, spread out so agents at one spot don't overlap. */
export function spotPosition(spot: CitySpot, index: number): { x: number; y: number } {
  const anchors: Record<CitySpot, { x: number; y: number }> = {
    home: { x: 16, y: 70 },
    workshop: { x: 48, y: 38 },
    gate: { x: 82, y: 70 },
    repair: { x: 48, y: 82 }
  }

  const base = anchors[spot]

  const ring = [
    { x: 0, y: 0 },
    { x: 10, y: -8 },
    { x: -10, y: -8 },
    { x: 10, y: 8 },
    { x: -10, y: 8 }
  ]

  const offset = ring[index % ring.length]
  const lap = Math.floor(index / ring.length) * 4

  return { x: Math.max(6, Math.min(94, base.x + offset.x + lap)), y: Math.max(14, Math.min(90, base.y + offset.y)) }
}
