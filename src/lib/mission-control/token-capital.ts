import { isUuid } from './consults'

// Token capital: what each agent has used today against its daily budget. The database
// (mc_agent_capital) owns every number and the reason an agent is held; this file validates what the
// dashboard receives and turns it into the table and bar the Agents view draws. Budgets are
// tokens-first while the profiles run on the ChatGPT login, so USD is a planning estimate only.

export type CapitalHold = 'budget_reached' | 'usage_unknown' | 'fallback_blocked'

export type CapitalDay = { day: string; tokens: number; runs: number }

export type CapitalAgent = {
  id: string
  slug: string
  displayName: string
  kind: string
  department: string
  status: string
  allowApiFallback: boolean
  dailyTokenBudget: number | null
  dailyCostBudgetUsd: number | null
  runs: number
  tokens: number
  costUsd: number
  meteredRuns: number
  hold: CapitalHold | null
  monthTokens: number
  series: CapitalDay[]
}

export type TokenCapital = {
  available: boolean
  day: string | null
  ownerCeiling: { dailyTokenBudget: number | null; dailyCostBudgetUsd: number | null }
  agents: CapitalAgent[]
}

const holds = new Set<string>(['budget_reached', 'usage_unknown', 'fallback_blocked'])
const dayPattern = /^\d{4}-\d{2}-\d{2}$/

function amount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

function budget(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function parseDay(value: unknown): CapitalDay | null {
  const row = record(value)

  if (typeof row.day !== 'string' || !dayPattern.test(row.day)) return null

  return { day: row.day, tokens: amount(row.tokens), runs: Math.trunc(amount(row.runs)) }
}

export function parseTokenCapital(value: unknown): TokenCapital {
  const body = record(value)
  const ceiling = record(body.ownerCeiling)

  const empty: TokenCapital = {
    available: false,
    day: null,
    ownerCeiling: { dailyTokenBudget: null, dailyCostBudgetUsd: null },
    agents: []
  }

  if (!Array.isArray(body.agents)) return empty

  const agents: CapitalAgent[] = []

  for (const item of body.agents) {
    const row = record(item)
    const today = record(row.today)

    if (!isUuid(row.id) || typeof row.slug !== 'string' || typeof row.displayName !== 'string') continue

    agents.push({
      id: row.id,
      slug: row.slug,
      displayName: row.displayName.slice(0, 80),
      kind: typeof row.kind === 'string' ? row.kind : 'specialist',
      department: typeof row.department === 'string' ? row.department.slice(0, 80) : '',
      status: typeof row.status === 'string' ? row.status : 'draft',
      allowApiFallback: row.allowApiFallback === true,
      dailyTokenBudget: budget(row.dailyTokenBudget),
      dailyCostBudgetUsd: budget(row.dailyCostBudgetUsd),
      runs: Math.trunc(amount(today.runs)),
      tokens: amount(today.tokens),
      costUsd: amount(today.costUsd),
      meteredRuns: Math.trunc(amount(today.meteredRuns)),
      hold: typeof row.blockedReason === 'string' && holds.has(row.blockedReason) ? (row.blockedReason as CapitalHold) : null,
      monthTokens: amount(row.monthTokens),
      series: Array.isArray(row.series) ? row.series.map(parseDay).filter((d): d is CapitalDay => d !== null) : []
    })
  }

  return {
    available: true,
    day: typeof body.day === 'string' && dayPattern.test(body.day) ? body.day : null,
    ownerCeiling: { dailyTokenBudget: budget(ceiling.dailyTokenBudget), dailyCostBudgetUsd: budget(ceiling.dailyCostBudgetUsd) },
    agents
  }
}

export type CapitalTone = 'default' | 'accent' | 'danger'

export type CapitalRow = {
  id: string
  name: string
  department: string
  status: string
  used: number
  budget: number | null

  // Share of the daily budget used, 0 to 100. Null when the agent has no token budget.
  percent: number | null
  remaining: number | null
  tone: CapitalTone
  runs: number
  projectedMonth: number
  hold: CapitalHold | null
  label: string
  costUsd: number | null
  meteredRuns: number
}

const holdLabels: Record<CapitalHold, string> = {
  budget_reached: 'Budget reached',
  usage_unknown: 'Usage unknown',
  fallback_blocked: 'API fallback blocked'
}

// Month-to-date tokens spread over the days that have passed, for planning only.
export function projectMonth(monthTokens: number, day: string | null): number {
  const match = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null

  if (!match) return monthTokens

  const elapsed = Number(match[3])
  const daysInMonth = new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate()

  return elapsed > 0 ? Math.round((monthTokens / elapsed) * daysInMonth) : monthTokens
}

export function buildCapitalRows(capital: TokenCapital): CapitalRow[] {
  return capital.agents.map(agent => {
    const limit = agent.dailyTokenBudget
    const percent = limit ? Math.min(100, Math.round((agent.tokens / limit) * 100)) : null

    const tone: CapitalTone =
      agent.hold !== null || (percent !== null && percent >= 100)
        ? 'danger'
        : percent !== null && percent >= 80
          ? 'accent'
          : 'default'

    return {
      id: agent.id,
      name: agent.displayName,
      department: agent.department,
      status: agent.status,
      used: agent.tokens,
      budget: limit,
      percent,
      remaining: limit ? Math.max(0, limit - agent.tokens) : null,
      tone,
      runs: agent.runs,
      projectedMonth: projectMonth(agent.monthTokens, capital.day),
      hold: agent.hold,
      label: agent.hold ? holdLabels[agent.hold] : limit ? 'Within budget' : 'No budget set',

      // Reported cost exists only for metered runs. Null reads as "n/a (subscription)".
      costUsd: agent.costUsd > 0 ? agent.costUsd : null,
      meteredRuns: agent.meteredRuns
    }
  })
}

export type CapitalSummary = {
  tokensToday: number
  budgeted: number
  budgetSum: number
  held: number
  meteredRuns: number

  // Per-agent budgets that add up to more than the owner ceiling. A warning only; not enforced.
  overCeiling: boolean
}

export function summarizeCapital(capital: TokenCapital): CapitalSummary {
  const budgetSum = capital.agents.reduce((sum, agent) => sum + (agent.dailyTokenBudget ?? 0), 0)
  const ceiling = capital.ownerCeiling.dailyTokenBudget

  return {
    tokensToday: capital.agents.reduce((sum, agent) => sum + agent.tokens, 0),
    budgeted: capital.agents.filter(agent => agent.dailyTokenBudget !== null).length,
    budgetSum,
    held: capital.agents.filter(agent => agent.hold !== null).length,
    meteredRuns: capital.agents.reduce((sum, agent) => sum + agent.meteredRuns, 0),
    overCeiling: ceiling !== null && budgetSum > ceiling
  }
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`
  if (value >= 10_000) return `${Math.round(value / 1_000)}k`
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`

  return String(Math.round(value))
}
