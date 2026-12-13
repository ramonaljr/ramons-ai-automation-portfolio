// The Hub's engine contract. Hermes is the only engine: it holds the AI keys on the VPS, and the
// Mission Control worker leases each step to it. The website never calls a model itself; it starts a
// run by creating a mission (a one-step direct answer, or a custom mission to plan), reads the run
// back from the mission record, and stops it by cancelling the mission. This file holds the pure parts
// so they can be tested without a database.

export const HUB_SOURCE_PREFIX = 'Hub ask · '
export const HUB_PROMPT_MAX = 3000

export type EngineState = 'ready' | 'paused' | 'offline' | 'not_configured'

export type EngineLimitHold = 'paused' | 'token_budget' | 'cost_budget'

export type EngineUsage = {
  day: string | null
  tokens: number
  costUsd: number
  runs: number
  dailyTokenBudget: number | null
  dailyCostBudgetUsd: number | null
  dispatchPaused: boolean
}

export type RunStep = {
  id: string
  title: string
  assignee: string
  status: string
  output: string | null
}

export type RunEvent = { id: string; at: string; actor: string; action: string; note: string | null }

export type RunView = {
  id: string
  title: string
  prompt: string
  status: string
  version: number
  done: boolean
  createdAt: string
  steps: RunStep[]
  events: RunEvent[]
}

type MissionLike = {
  id: string
  title: string
  objective: string
  status: string
  lifecycle?: string
  version: number
  createdAt: string
  sourceContext: string | null
  assignments: {
    id: string
    title: string
    assignee: string
    status: string
    artifact: { summary?: string } | null
  }[]
  audit: { id: string; action: string; actor: string; note: string | null; createdAt: string }[]
}

const terminal = new Set(['completed', 'canceled', 'needs_review'])

/** A short title for the mission list, taken from the first line of the question. */
export function askTitle(prompt: string): string {
  const line =
    prompt
      .trim()
      .split(/\r?\n/)
      .find(part => part.trim()) ?? ''

  const clean = line.replace(/\s+/g, ' ').trim()

  return clean.length > 80 ? `${clean.slice(0, 77).trimEnd()}...` : clean || 'Hub question'
}

export function hubSource(requestId: string): string {
  return `${HUB_SOURCE_PREFIX}${requestId}`
}

/** The one-step template a quick question uses (Nash answers; the answer is accepted automatically). */
export const DIRECT_ANSWER_TEMPLATE = 'direct_answer'

// A run started from the Hub carries the "Hub ask" source line. A direct answer is always a Hub run,
// also when the always-on inbox made it from several batched questions.
export function isHubRun(mission: { sourceContext: string | null; template?: string }): boolean {
  if (mission.template === DIRECT_ANSWER_TEMPLATE) return true

  return typeof mission.sourceContext === 'string' && mission.sourceContext.startsWith(HUB_SOURCE_PREFIX)
}

/**
 * Checked before a run starts, on top of the lease-time check in the database, so a question asked
 * after the day's limit is refused at once instead of waiting in the queue.
 */
export function limitHold(usage: EngineUsage): EngineLimitHold | null {
  if (usage.dispatchPaused) return 'paused'
  if (usage.dailyTokenBudget !== null && usage.tokens >= usage.dailyTokenBudget) return 'token_budget'
  if (usage.dailyCostBudgetUsd !== null && usage.costUsd >= usage.dailyCostBudgetUsd) return 'cost_budget'

  return null
}

export function holdMessage(hold: EngineLimitHold): string {
  if (hold === 'paused') return 'Hermes is paused. Turn on "Accept new leases" in Settings to ask.'
  if (hold === 'token_budget') return "Today's token limit is used up. Raise it in Settings or ask tomorrow."

  return "Today's USD limit is used up. Raise it in Settings or ask tomorrow."
}

export function engineState(runtimeStatus: string | undefined, paused: boolean | undefined): EngineState {
  if (runtimeStatus === 'not_configured') return 'not_configured'
  if (runtimeStatus !== 'current') return 'offline'

  return paused ? 'paused' : 'ready'
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function cap(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/** Totals today's usage from the agent capital snapshot and the owner's dispatch settings. */
export function usageFromCapital(
  capital: unknown,
  settings: { dispatchPaused: boolean; dailyTokenBudget: number | null; dailyCostBudgetUsd: number | null } | null
): EngineUsage {
  const root = capital && typeof capital === 'object' ? (capital as Record<string, unknown>) : {}
  const agents = Array.isArray(root.agents) ? root.agents : []
  let tokens = 0
  let costUsd = 0
  let runs = 0

  for (const value of agents) {
    const agent = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}


    // mc_agent_capital() puts each agent's usage for the day under "today".
    const today =
      agent.today && typeof agent.today === 'object' ? (agent.today as Record<string, unknown>) : agent

    tokens += num(today.tokens)
    costUsd += num(today.costUsd)
    runs += Math.trunc(num(today.runs))
  }

  const ceiling =
    root.ownerCeiling && typeof root.ownerCeiling === 'object' ? (root.ownerCeiling as Record<string, unknown>) : {}

  return {
    day: typeof root.day === 'string' ? root.day : null,
    tokens,
    costUsd: Number(costUsd.toFixed(6)),
    runs,
    dailyTokenBudget: settings ? settings.dailyTokenBudget : cap(ceiling.dailyTokenBudget),
    dailyCostBudgetUsd: settings ? settings.dailyCostBudgetUsd : cap(ceiling.dailyCostBudgetUsd),
    dispatchPaused: settings ? settings.dispatchPaused : true
  }
}

/** The run as the Hub shows it: steps with their output, and the event log after a cursor. */
export function toRunView(mission: MissionLike, afterEventId?: string | null): RunView {
  const audit = [...mission.audit].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))

  // A cursor that is no longer in the audit sends nothing again, so the page never shows a step twice.
  const found = afterEventId ? audit.findIndex(event => event.id === afterEventId) : -1
  const start = !afterEventId ? 0 : found === -1 ? audit.length : found + 1

  return {
    id: mission.id,
    title: mission.title,
    prompt: mission.objective,
    status: mission.status,
    version: mission.version,
    done: terminal.has(mission.status) || mission.lifecycle === 'canceled',
    createdAt: mission.createdAt,
    steps: mission.assignments.map(step => ({
      id: step.id,
      title: step.title,
      assignee: step.assignee,
      status: step.status,
      output: step.artifact?.summary ?? null
    })),
    events: audit.slice(start).map(event => ({
      id: event.id,
      at: event.createdAt,
      actor: event.actor,
      action: event.action,
      note: event.note
    }))
  }
}

/** A cheap fingerprint so the stream only sends when something in the run changed. */
export function runFingerprint(run: RunView): string {
  return [run.status, run.version, run.steps.map(s => `${s.id}:${s.status}:${s.output?.length ?? 0}`).join(',')].join(
    '|'
  )
}
