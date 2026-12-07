import { z } from 'zod'

import { capabilityTools, type CapabilityTool } from './capabilities'
import { isUuid } from './consults'

// Governance: what each agent may do, what it did that it should not have, and who is due a look.
// The database (mc_governance) owns every number and rule, including the auto-pause; this file validates
// what the dashboard receives, derives the policy matrix the section draws, and validates the three
// owner commands the routes accept.

export type ViolationKind = 'tool_refused' | 'check_failed' | 'api_fallback' | 'budget_breach'

export type Violation = {
  agentId: string
  agentSlug: string
  agentName: string
  kind: ViolationKind
  at: string
  detail: string
}

export type PolicyAgent = {
  id: string
  slug: string
  displayName: string
  kind: string
  department: string
  status: string
  toolPolicy: string
  toolAllowlist: CapabilityTool[]
  violations24h: number
}

export type PendingReview = {
  id: string
  slug: string
  displayName: string
  department: string
  status: string
  reviewDueAt: string
  overdue: boolean
}

export type KillSwitch = { scope: 'kind' | 'department'; value: string; engagedAt: string }

export type Governance = {
  available: boolean
  autoPauseThreshold: number
  violations: Violation[]
  tools: CapabilityTool[]
  agents: PolicyAgent[]
  pendingReviews: PendingReview[]
  killSwitches: KillSwitch[]
  kinds: string[]
  departments: string[]
}

const violationKinds = new Set<string>(['tool_refused', 'check_failed', 'api_fallback', 'budget_breach'])
const tools = new Set<string>(capabilityTools)

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function text(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function strings(value: unknown, max = 80): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map(item => item.slice(0, max))
    : []
}

function isTool(value: string): value is CapabilityTool {
  return tools.has(value)
}

export function emptyGovernance(): Governance {
  return {
    available: false,
    autoPauseThreshold: 3,
    violations: [],
    tools: [...capabilityTools],
    agents: [],
    pendingReviews: [],
    killSwitches: [],
    kinds: ['worker', 'task', 'specialist'],
    departments: []
  }
}

export function parseGovernance(value: unknown): Governance {
  const body = record(value)
  const matrix = record(body.policyMatrix)

  if (!Array.isArray(matrix.agents)) return emptyGovernance()

  const threshold = record(body.settings).autoPauseThreshold
  const options = record(body.options)

  const violations: Violation[] = []

  for (const item of Array.isArray(body.violations) ? body.violations : []) {
    const row = record(item)

    if (!isUuid(row.agentId) || typeof row.kind !== 'string' || !violationKinds.has(row.kind)) continue
    if (typeof row.at !== 'string' || Number.isNaN(Date.parse(row.at))) continue

    violations.push({
      agentId: row.agentId,
      agentSlug: text(row.agentSlug, 40),
      agentName: text(row.agentName, 80),
      kind: row.kind as ViolationKind,
      at: row.at,
      detail: text(row.detail, 300)
    })
  }

  const agents: PolicyAgent[] = []

  for (const item of matrix.agents) {
    const row = record(item)

    if (!isUuid(row.id) || typeof row.slug !== 'string' || typeof row.displayName !== 'string') continue

    agents.push({
      id: row.id,
      slug: row.slug,
      displayName: row.displayName.slice(0, 80),
      kind: text(row.kind, 20) || 'specialist',
      department: text(row.department, 80),
      status: text(row.status, 20) || 'draft',
      toolPolicy: text(row.toolPolicy, 30) || 'inference_only',
      toolAllowlist: strings(row.toolAllowlist).filter(isTool),
      violations24h: typeof row.violations24h === 'number' && row.violations24h > 0 ? Math.trunc(row.violations24h) : 0
    })
  }

  const pendingReviews: PendingReview[] = []

  for (const item of Array.isArray(body.pendingReviews) ? body.pendingReviews : []) {
    const row = record(item)

    if (!isUuid(row.id) || typeof row.reviewDueAt !== 'string' || Number.isNaN(Date.parse(row.reviewDueAt))) continue

    pendingReviews.push({
      id: row.id,
      slug: text(row.slug, 40),
      displayName: text(row.displayName, 80),
      department: text(row.department, 80),
      status: text(row.status, 20),
      reviewDueAt: row.reviewDueAt,
      overdue: row.overdue === true
    })
  }

  const killSwitches: KillSwitch[] = []

  for (const item of Array.isArray(body.killSwitches) ? body.killSwitches : []) {
    const row = record(item)

    if ((row.scope !== 'kind' && row.scope !== 'department') || typeof row.value !== 'string') continue
    killSwitches.push({ scope: row.scope, value: row.value.slice(0, 80), engagedAt: text(row.engagedAt, 40) })
  }

  const listed = strings(matrix.tools).filter(isTool)

  return {
    available: true,
    autoPauseThreshold: typeof threshold === 'number' && threshold >= 1 && threshold <= 50 ? Math.trunc(threshold) : 3,
    violations,
    tools: listed.length > 0 ? listed : [...capabilityTools],
    agents,
    pendingReviews,
    killSwitches,
    kinds: strings(options.kinds, 20),
    departments: strings(options.departments)
  }
}

export type PolicyCell = 'allowed' | 'denied'

export type PolicyRow = {
  id: string
  name: string
  status: string
  policy: string
  policyLabel: string
  violations24h: number
  cells: { tool: CapabilityTool; cell: PolicyCell }[]
  allowedCount: number
}

const policyLabels: Record<string, string> = {
  inference_only: 'No tools',
  read_only_tools: 'Read only',
  read_safe_write: 'Read and safe write'
}

// A tool is allowed for an agent only when it is on the agent's list and the policy is not "no tools".
// This is the same rule the tool gate applies; the database stays the authority.
export function buildPolicyMatrix(governance: Governance): PolicyRow[] {
  return governance.agents.map(agent => {
    const cells = governance.tools.map(tool => ({
      tool,
      cell: (agent.toolPolicy !== 'inference_only' && agent.toolAllowlist.includes(tool)
        ? 'allowed'
        : 'denied') as PolicyCell
    }))

    return {
      id: agent.id,
      name: agent.displayName,
      status: agent.status,
      policy: agent.toolPolicy,
      policyLabel: policyLabels[agent.toolPolicy] ?? agent.toolPolicy,
      violations24h: agent.violations24h,
      cells,
      allowedCount: cells.filter(item => item.cell === 'allowed').length
    }
  })
}

export const violationLabels: Record<ViolationKind, string> = {
  tool_refused: 'Tool refused',
  check_failed: 'Check failed',
  api_fallback: 'API fallback',
  budget_breach: 'Budget hold'
}

export type ViolationGroup = { agentSlug: string; agentName: string; count: number; kinds: ViolationKind[] }

// Violations per agent, most first, for the one-line summary above the feed.
export function groupViolations(violations: Violation[]): ViolationGroup[] {
  const groups = new Map<string, ViolationGroup>()

  for (const item of violations) {
    const group = groups.get(item.agentId) ?? {
      agentSlug: item.agentSlug,
      agentName: item.agentName,
      count: 0,
      kinds: []
    }

    group.count += 1
    if (!group.kinds.includes(item.kind)) group.kinds.push(item.kind)
    groups.set(item.agentId, group)
  }

  return Array.from(groups.values()).sort((a, b) => b.count - a.count || a.agentName.localeCompare(b.agentName))
}

export type ReviewLabel = { text: string; overdue: boolean }

export function reviewLabel(review: PendingReview, now: number): ReviewLabel {
  const days = Math.round((Date.parse(review.reviewDueAt) - now) / 86_400_000)

  if (days < 0) return { text: `${-days} ${days === -1 ? 'day' : 'days'} overdue`, overdue: true }
  if (days === 0) return { text: 'Due today', overdue: false }

  return { text: `Due in ${days} ${days === 1 ? 'day' : 'days'}`, overdue: false }
}

export const governanceCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('set_threshold'), threshold: z.number().int().min(1).max(50) }),
  z.object({
    action: z.literal('kill_switch'),
    scope: z.enum(['kind', 'department']),
    value: z.string().trim().min(1).max(80),
    paused: z.boolean()
  })
])

export type GovernanceCommand = z.infer<typeof governanceCommandSchema>

export const reviewCommandSchema = z.object({
  agentId: z.string().refine(isUuid),
  note: z.string().trim().max(500).optional()
})

export type ReviewCommand = z.infer<typeof reviewCommandSchema>
