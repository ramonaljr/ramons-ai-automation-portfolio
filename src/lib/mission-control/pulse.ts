import type { Mission } from './missions'

/**
 * Every count Mission Control shows comes from this one pass over the same data, so the header, the
 * Board, Bot City, Today and the command drawer can never disagree about how many things are waiting.
 */

export type PulseAction = { id?: string; status: string; expires_at?: string | null; updated_at?: string | null }

export type Pulse = {

  /** Missions that are not completed or canceled. */
  openMissions: number

  /** Steps across every mission, for completion rates. */
  steps: { total: number; accepted: number; submitted: number; blocked: number; working: number }

  /** Steps in active missions only: what the owner can act on right now. */
  active: { review: number; blocked: number; working: number; queued: number }

  /** Pending connector approvals that have not expired (an approval with no expiry is not counted). */
  approvals: number

  /** Everything waiting on the owner: approvals plus steps to review in active missions. */
  decisions: number

  /** Agents with a step in progress in an active mission. */
  agentsAtWork: number

  /** Steps that started or finished today (local day of `now`). */
  runsToday: number
}

const BLOCKED = new Set(['blocked', 'returned'])
const WORKING = new Set(['in_progress', 'ready'])

function sameDay(iso: string | null | undefined, now: Date) {
  if (!iso) return false
  const at = new Date(iso)

  return (
    !Number.isNaN(at.getTime()) &&
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate()
  )
}

export function buildPulse(missions: Mission[], actions: PulseAction[] | null, now: Date = new Date()): Pulse {
  const steps = { total: 0, accepted: 0, submitted: 0, blocked: 0, working: 0 }
  const active = { review: 0, blocked: 0, working: 0, queued: 0 }
  const busyAgents = new Set<string>()
  const runsToday = new Set<string>()
  let openMissions = 0

  for (const mission of missions) {
    if (mission.status !== 'completed' && mission.status !== 'canceled') openMissions += 1
    const live = mission.lifecycle === 'active'

    for (const step of mission.assignments) {
      steps.total += 1
      if (step.status === 'accepted') steps.accepted += 1
      if (step.status === 'submitted') steps.submitted += 1
      if (BLOCKED.has(step.status)) steps.blocked += 1
      if (WORKING.has(step.status)) steps.working += 1

      if (!live) continue
      if (step.status === 'submitted') active.review += 1
      if (BLOCKED.has(step.status)) active.blocked += 1

      if (step.status === 'in_progress') {
        active.working += 1
        busyAgents.add(step.assignee)
      }

      if (step.status === 'ready') active.queued += 1
    }

    for (const event of mission.audit) {
      if (!event.assignmentId || !sameDay(event.createdAt, now)) continue
      if (/start|claim|lease|submit|accept/i.test(event.action)) runsToday.add(event.assignmentId)
    }
  }

  const nowMs = now.getTime()

  const approvals = (actions ?? []).filter(
    action =>
      action.status === 'pending' && Boolean(action.expires_at) && new Date(action.expires_at ?? 0).getTime() > nowMs
  ).length

  return {
    openMissions,
    steps,
    active,
    approvals,
    decisions: approvals + active.review,
    agentsAtWork: busyAgents.size,
    runsToday: runsToday.size
  }
}

/**
 * A short, stable description of everything the dashboard shows. The live stream compares it on the
 * server and tells the page to reload only when it changes.
 */
export function liveSignature(
  missions: Pick<Mission, 'id' | 'version' | 'status' | 'lifecycle' | 'assignments'>[],
  actions: PulseAction[]
): string {
  const missionPart = missions
    .map(
      m => `${m.id}:${m.version}:${m.status}:${m.lifecycle}:${m.assignments.map(a => `${a.id}.${a.status}`).join(',')}`
    )
    .sort()
    .join('|')

  const actionPart = actions
    .map(a => `${a.id ?? ''}:${a.status}:${a.updated_at ?? ''}`)
    .sort()
    .join('|')

  return `${missionPart}#${actionPart}`
}
