import { z } from 'zod'

import { isUuid } from './consults'

// Capabilities and task agents. A capability is a named brief plus a subset of the ten approved
// tools; a task agent is one short-lived run of a capability on a free pool profile. The database
// (mc_capabilities_overview and the commands below) owns every rule and limit. This file only
// validates what the dashboard renders and what the routes accept. The departments are labels: they
// group the catalog and carry no permissions.

export const capabilityDepartments = ['HR', 'Workforce', 'Systems', 'Security'] as const

// The constant list of approved tools. A capability can only narrow it, never add to it.
export const capabilityTools = [
  'crm_lookup',
  'drive_search',
  'drive_read',
  'clickup_task_read',
  'sheet_read',
  'web_fetch',
  'gmail_create_draft',
  'sandbox_sheet_append',
  'sandbox_doc_create',
  'clickup_comment'
] as const

export type CapabilityTool = (typeof capabilityTools)[number]

export type Capability = {
  id: string
  slug: string
  version: number
  department: string
  title: string
  instructions: string
  toolAllowlist: CapabilityTool[]
  modelTier: 'fast' | 'reasoning'
  defaultTokenBudget: number | null
  status: 'draft' | 'approved'
  autoAccept: boolean
  openRuns: number
  createdAt: string
}

export type SpawnRequest = {
  id: string
  missionId: string
  missionTitle: string
  capabilityId: string
  capabilitySlug: string
  capabilityTitle: string
  instruction: string
  startedBy: string
  requestedBy: string | null
  createdAt: string
}

export type TaskRun = {
  id: string
  missionId: string
  status: string
  capabilityTitle: string
  poolSlug: string | null
  startedBy: string
  autoAccepted: boolean
  createdAt: string
  closedAt: string | null
}

export type PoolSlot = {
  id: string
  slug: string
  displayName: string
  status: string
  busy: boolean
  runId: string | null
  capabilityTitle: string | null
  missionTitle: string | null
}

export type CapabilitiesOverview = {
  limits: { poolSize: number; missionOpen: number; missionTotal: number; stepRequests: number }
  capabilities: Capability[]
  requests: SpawnRequest[]
  runs: TaskRun[]
  pool: PoolSlot[]
}

const toolSet = new Set<string>(capabilityTools)
const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/

function count(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null
}

function optionalText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length > 0 ? value.slice(0, max) : null
}

function asRow(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function parseCapability(value: unknown): Capability | null {
  const row = asRow(value)

  if (!row || !isUuid(row.id) || typeof row.slug !== 'string' || !slugPattern.test(row.slug)) return null
  if (row.status !== 'draft' && row.status !== 'approved') return null
  const title = text(row.title, 120)
  const department = text(row.department, 80)
  const instructions = text(row.instructions, 6000)

  if (!title || !department || !instructions) return null

  const tools = Array.isArray(row.toolAllowlist)
    ? row.toolAllowlist.filter((tool): tool is CapabilityTool => typeof tool === 'string' && toolSet.has(tool))
    : []

  return {
    id: row.id,
    slug: row.slug,
    version: Math.max(1, count(row.version)),
    department,
    title,
    instructions,
    toolAllowlist: tools,
    modelTier: row.modelTier === 'fast' ? 'fast' : 'reasoning',
    defaultTokenBudget:
      typeof row.defaultTokenBudget === 'number' && row.defaultTokenBudget > 0 ? row.defaultTokenBudget : null,
    status: row.status,
    autoAccept: row.autoAccept === true && row.status === 'approved',
    openRuns: count(row.openRuns),
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : ''
  }
}

function parseRequest(value: unknown): SpawnRequest | null {
  const row = asRow(value)

  if (!row || !isUuid(row.id) || !isUuid(row.missionId) || !isUuid(row.capabilityId)) return null
  const slug = text(row.capabilitySlug, 40)
  const title = text(row.capabilityTitle, 120)
  const instruction = text(row.instruction, 1500)

  if (!slug || !title || !instruction) return null

  return {
    id: row.id,
    missionId: row.missionId,
    missionTitle: optionalText(row.missionTitle, 200) ?? 'Mission',
    capabilityId: row.capabilityId,
    capabilitySlug: slug,
    capabilityTitle: title,
    instruction,
    startedBy: typeof row.startedBy === 'string' ? row.startedBy : 'worker_agent',
    requestedBy: optionalText(row.requestedBy, 80),
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : ''
  }
}

function parseRun(value: unknown): TaskRun | null {
  const row = asRow(value)

  if (!row || !isUuid(row.id) || !isUuid(row.missionId) || typeof row.status !== 'string') return null

  return {
    id: row.id,
    missionId: row.missionId,
    status: row.status.slice(0, 20),
    capabilityTitle: optionalText(row.capabilityTitle, 120) ?? 'Task agent',
    poolSlug: optionalText(row.poolSlug, 40),
    startedBy: typeof row.startedBy === 'string' ? row.startedBy.slice(0, 20) : 'owner',
    autoAccepted: row.autoAccepted === true,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : '',
    closedAt: typeof row.closedAt === 'string' ? row.closedAt : null
  }
}

function parsePoolSlot(value: unknown): PoolSlot | null {
  const row = asRow(value)

  if (!row || !isUuid(row.id) || typeof row.slug !== 'string') return null

  return {
    id: row.id,
    slug: row.slug.slice(0, 40),
    displayName: optionalText(row.displayName, 80) ?? row.slug,
    status: typeof row.status === 'string' ? row.status.slice(0, 20) : 'draft',
    busy: row.busy === true,
    runId: isUuid(row.runId) ? row.runId : null,
    capabilityTitle: optionalText(row.capabilityTitle, 120),
    missionTitle: optionalText(row.missionTitle, 200)
  }
}

function parseList<T>(value: unknown, parse: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(parse).filter((item): item is T => item !== null) : []
}

export function parseCapabilitiesOverview(value: unknown): CapabilitiesOverview {
  const body = asRow(value) ?? {}
  const limits = asRow(body.limits) ?? {}

  return {
    limits: {
      poolSize: count(limits.poolSize),
      missionOpen: count(limits.missionOpen),
      missionTotal: count(limits.missionTotal),
      stepRequests: count(limits.stepRequests)
    },
    capabilities: parseList(body.capabilities, parseCapability),
    requests: parseList(body.requests, parseRequest),
    runs: parseList(body.runs, parseRun),
    pool: parseList(body.pool, parsePoolSlot)
  }
}

const slug = z.string().min(1).max(40).regex(slugPattern)
const toolList = z.array(z.enum(capabilityTools)).max(capabilityTools.length)

// One command per owner action. The route maps each to its database function; the database
// re-checks everything (approved-only, limits, immutability) and answers in plain language.
export const capabilityCommandSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('save'),
    capabilityId: z.string().uuid().optional(),
    slug: slug.optional(),
    title: z.string().trim().min(1).max(120).optional(),
    department: z.string().trim().min(1).max(80).optional(),
    instructions: z.string().trim().min(20).max(6000).optional(),
    toolAllowlist: toolList.optional(),
    modelTier: z.enum(['fast', 'reasoning']).optional(),
    defaultTokenBudget: z.number().int().min(1).max(1_000_000_000).nullable().optional()
  }),
  z.object({ action: z.literal('approve'), capabilityId: z.string().uuid() }),
  z.object({ action: z.literal('retire'), capabilityId: z.string().uuid() }),
  z.object({ action: z.literal('auto_accept'), capabilityId: z.string().uuid(), enabled: z.boolean() }),
  z.object({
    action: z.literal('start'),
    missionId: z.string().uuid(),
    capabilityId: z.string().uuid(),
    instruction: z.string().trim().min(10).max(1500)
  }),
  z.object({
    action: z.literal('decide'),
    runId: z.string().uuid(),
    approve: z.boolean(),
    reason: z.string().trim().min(1).max(500).optional()
  })
])

export type CapabilityCommand = z.infer<typeof capabilityCommandSchema>

// The payload mc_capability_save takes: only the fields the owner supplied.
export function saveCommandPayload(command: Extract<CapabilityCommand, { action: 'save' }>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(command).filter(([key, value]) => key !== 'action' && value !== undefined))
}

export function toolLabel(tool: string): string {
  const spaced = tool.replaceAll('_', ' ')

  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function poolUsage(overview: CapabilitiesOverview): { busy: number; total: number } {
  return { busy: overview.pool.filter(slot => slot.busy).length, total: overview.pool.length }
}

export function startedByLabel(startedBy: string, requestedBy: string | null): string {
  if (startedBy === 'owner') return 'You'

  return requestedBy ?? (startedBy === 'nash' ? 'Nash' : 'A worker agent')
}
