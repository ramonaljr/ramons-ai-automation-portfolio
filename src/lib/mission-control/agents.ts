import { z } from 'zod'

import { agentDepartment, agentName } from './agent-identity'
import { isUuid } from './consults'

export type AgentKind = 'worker' | 'task' | 'specialist'
export type AgentStatus = 'draft' | 'onboarding' | 'active' | 'paused' | 'retired'
export type AgentModelTier = 'fast' | 'reasoning'

// The last --check result the worker reported for an agent. "passed" is computed by the database.
export type AgentCheckResult = {
  reachable: boolean
  toolsetsOk: boolean
  toolPolicyOk: boolean
  allowlistMatches: boolean
  model: string | null
  configVersion: number | null
  stale: boolean
  passed: boolean
  reportedAt: string | null
}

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

  // Configuration shown by the onboarding screen.
  modelTier: AgentModelTier
  toolAllowlist: string[]
  dailyTokenBudget: number | null
  dailyCostBudgetUsd: number | null

  /** How many steps this agent may run at once (1 to 3), the limit on its sub-runs. */
  maxConcurrent: number
  configVersion: number
  instructionVersion: number | null
  checkResult: AgentCheckResult | null

  // The newest lifecycle audit event, when the registry reports one.
  lastEvent: AgentLastEvent | null
}

export type AgentLastEvent = { event: string; fromStatus: string | null; toStatus: string | null; at: string }

const kinds = new Set<string>(['worker', 'task', 'specialist'])
const statuses = new Set<string>(['draft', 'onboarding', 'active', 'paused', 'retired'])
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

// The ten approved agent tools, as a constant (the database repeats it in a check constraint). Reads
// touch data; safe writes create drafts or sandbox records a human can delete. Nothing here sends,
// deletes, pays, signs or changes a CRM stage, and the wizard cannot add to this list.
export const approvedTools = [
  { id: 'crm_lookup', label: 'CRM lookup', access: 'read' },
  { id: 'drive_search', label: 'Drive search', access: 'read' },
  { id: 'drive_read', label: 'Drive read', access: 'read' },
  { id: 'clickup_task_read', label: 'ClickUp task read', access: 'read' },
  { id: 'sheet_read', label: 'Sheet read', access: 'read' },
  { id: 'web_fetch', label: 'Web fetch', access: 'read' },
  { id: 'gmail_create_draft', label: 'Gmail draft', access: 'safe write' },
  { id: 'sandbox_sheet_append', label: 'Sandbox sheet row', access: 'safe write' },
  { id: 'sandbox_doc_create', label: 'Sandbox doc', access: 'safe write' },
  { id: 'clickup_comment', label: 'ClickUp comment', access: 'safe write' }
] as const

export type ApprovedToolId = (typeof approvedTools)[number]['id']
const approvedToolIds = new Set<string>(approvedTools.map(tool => tool.id))
const approvedToolTuple = approvedTools.map(tool => tool.id) as [ApprovedToolId, ...ApprovedToolId[]]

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

function parseCheckResult(value: unknown): AgentCheckResult | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>

  if (
    typeof row.reachable !== 'boolean' ||
    typeof row.toolsetsOk !== 'boolean' ||
    typeof row.toolPolicyOk !== 'boolean' ||
    typeof row.allowlistMatches !== 'boolean'
  ) {
    return null
  }

  return {
    reachable: row.reachable,
    toolsetsOk: row.toolsetsOk,
    toolPolicyOk: row.toolPolicyOk,
    allowlistMatches: row.allowlistMatches,
    model: typeof row.model === 'string' ? row.model.slice(0, 120) : null,
    configVersion: Number.isSafeInteger(row.configVersion) ? (row.configVersion as number) : null,
    stale: row.stale === true,
    passed: row.passed === true,
    reportedAt: typeof row.reportedAt === 'string' && !Number.isNaN(Date.parse(row.reportedAt)) ? row.reportedAt : null
  }
}

function positiveNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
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
        displayName: agentName(row.slug, row.displayName).slice(0, 80),
        department: agentDepartment(row.slug, row.department).slice(0, 80),
        hermesProfile: row.hermesProfile.slice(0, 60),
        toolPolicy: typeof row.toolPolicy === 'string' ? row.toolPolicy : 'inference_only',
        allowApiFallback: row.allowApiFallback === true,
        status: row.status as AgentStatus,
        modelTier: row.modelTier === 'fast' ? 'fast' : 'reasoning',
        toolAllowlist: Array.isArray(row.toolAllowlist)
          ? row.toolAllowlist.filter((tool): tool is string => approvedToolIds.has(tool as string))
          : [],
        dailyTokenBudget: positiveNumber(row.dailyTokenBudget),
        dailyCostBudgetUsd: positiveNumber(row.dailyCostBudgetUsd),
        maxConcurrent:
          Number.isSafeInteger(row.maxConcurrent) && (row.maxConcurrent as number) >= 1
            ? Math.min(3, row.maxConcurrent as number)
            : 1,
        configVersion: Number.isSafeInteger(row.configVersion) ? (row.configVersion as number) : 1,
        instructionVersion: Number.isSafeInteger(row.instructionVersion) ? (row.instructionVersion as number) : null,
        checkResult: parseCheckResult(row.checkResult),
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

// ---------------------------------------------------------------------------------------------
// Onboarding (Phase 7 S3). Every command is validated here and again by the database.
// ---------------------------------------------------------------------------------------------

export const agentToolPolicyFor = (toolAllowlist: readonly string[]) =>
  toolAllowlist.length === 0 ? 'inference_only' : 'read_safe_write'

export const reservedAgentSlugs = new Set(['default', 'nash'])

// A slug suggestion from a display name: lowercase letters, digits and single hyphens, up to 40.
export function slugFromName(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')

  return reservedAgentSlugs.has(slug) ? '' : slug
}

const agentIdField = z.string().refine(isUuid, 'A valid agent id is required')
const noControlChars = (value: string) => !/[\u0000-\u001f\u007f]/.test(value)

const instructionsField = z
  .string()
  .trim()
  .min(20, 'Instructions need at least 20 characters')
  .max(8000, 'Instructions are limited to 8000 characters')
  .refine(value => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), 'Instructions must be plain text')

export const agentSaveSchema = z
  .object({
    action: z.literal('save'),

    // Absent when creating a draft; present when editing a draft or an agent in onboarding.
    agentId: agentIdField.optional(),
    slug: z
      .string()
      .max(40)
      .regex(slugPattern, 'Use lowercase letters, digits and hyphens')
      .refine(value => !reservedAgentSlugs.has(value), 'That slug is reserved')
      .optional(),
    displayName: z.string().trim().min(1).max(80).refine(noControlChars, 'Name must be plain text'),
    department: z.string().trim().min(1).max(80).refine(noControlChars, 'Department must be plain text'),
    instructions: instructionsField,
    toolAllowlist: z.array(z.enum(approvedToolTuple)).max(approvedTools.length),
    modelTier: z.enum(['fast', 'reasoning']),
    dailyTokenBudget: z.number().int().positive().max(1_000_000_000_000).nullable(),
    dailyCostBudgetUsd: z.number().positive().max(100_000).multipleOf(0.0001).nullable(),
    expectedStatus: z.enum(['draft', 'onboarding']).optional()
  })
  .strict()
  .refine(command => command.agentId !== undefined || command.slug !== undefined, {
    message: 'A new agent needs a slug',
    path: ['slug']
  })

export const agentSubmitSchema = z
  .object({ action: z.literal('submit'), agentId: agentIdField, expectedStatus: z.enum(['draft']).optional() })
  .strict()

export const agentActivateSchema = z
  .object({ action: z.literal('activate'), agentId: agentIdField, expectedStatus: z.enum(['onboarding']).optional() })
  .strict()

export const agentOnboardingSchema = z.discriminatedUnion('action', [
  agentSaveSchema,
  agentSubmitSchema,
  agentActivateSchema
])

export const agentPackRequestSchema = z.object({ agentId: agentIdField }).strict()

export type AgentSaveCommand = z.infer<typeof agentSaveSchema>
export type AgentOnboardingCommand = z.infer<typeof agentOnboardingSchema>

// The jsonb the mc_agent_save RPC takes: the command without its action discriminator, and without
// a slug when editing (the slug and profile never change).
export function agentSavePayload(command: AgentSaveCommand) {
  const { action: _action, slug, agentId, ...rest } = command

  void _action

  return agentId ? { agentId, ...rest } : { slug, ...rest }
}

// The check must be a pass, for the configuration as it is now, reported within the last 24 hours.
// The database re-checks all of this when the owner activates; this only decides the button.
export const checkFreshnessMs = 24 * 60 * 60 * 1000

export type CheckGate = { open: boolean; reason: string }

export function evaluateCheckGate(
  agent: Pick<AgentRosterEntry, 'status' | 'configVersion' | 'checkResult' | 'toolAllowlist' | 'toolPolicy'>,
  now: number = Date.now()
): CheckGate {
  if (agent.status !== 'onboarding') return { open: false, reason: 'Start onboarding first.' }
  const check = agent.checkResult

  if (!check) return { open: false, reason: 'No check reported yet. Run the check on the Hermes host.' }
  const reportedAt = check.reportedAt ? Date.parse(check.reportedAt) : Number.NaN

  if (Number.isNaN(reportedAt) || now - reportedAt > checkFreshnessMs) {
    return { open: false, reason: 'The last check is older than 24 hours. Run it again.' }
  }

  if (check.configVersion !== agent.configVersion || check.stale) {
    return { open: false, reason: 'The configuration changed after the last check. Run it again.' }
  }

  if (!check.passed) return { open: false, reason: 'The last check did not pass.' }

  if (agentToolPolicyFor(agent.toolAllowlist) !== agent.toolPolicy) {
    return { open: false, reason: 'The tool policy does not match the tool list.' }
  }

  return { open: true, reason: 'The check passed.' }
}
