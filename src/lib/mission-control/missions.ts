import { z } from 'zod'

export const missionTemplates = [
  'client_kickoff',
  'lead_review',
  'founder_brief',
  'proposal_review',
  'milestone_billing',
  'client_issue',
  'scope_change',
  'renewal_review',
  'automation_recovery',
  'weekly_review',
  'content_campaign',
  'ops_audit',
  'outbound_prospecting',
  'pre_call_brief',
  'post_call_proposal',
  'support_triage',
  'custom_mission'
] as const

export const missionAssignees = [
  { id: 'nash', name: 'Nash', department: 'Chief of Staff' },
  { id: 'miku', name: 'Miku', department: 'Orchestrator' },
  { id: 'sales-revenue-ops', name: 'Nami', department: 'Sales & Revenue Ops' },
  { id: 'delivery-client-ops', name: 'Eren', department: 'Delivery & Client Operations' },
  { id: 'finance-back-office', name: 'Mikasa', department: 'Finance & Back Office' },
  { id: 'marketing', name: 'Gojo', department: 'Marketing' },
  { id: 'client-success', name: 'Luffy', department: 'Client Success' },
  { id: 'engineering-data', name: 'Hange', department: 'Engineering & Data' },
  { id: 'qa', name: 'Levi', department: 'Quality Assurance' },
  { id: 'operations', name: 'Erwin', department: 'Operations' }
] as const

const assigneeIds = missionAssignees.map(assignee => assignee.id)
const prioritySchema = z.enum(['low', 'normal', 'high', 'urgent'])

export const swarmTopologies = ['hierarchical', 'pipeline', 'star', 'mesh'] as const
export type SwarmTopology = (typeof swarmTopologies)[number]

export const swarmConfigSchema = z
  .object({
    topology: z.enum(swarmTopologies),
    team: z.array(z.enum(assigneeIds)).min(1).max(8),
    capabilities: z.array(z.string().trim().min(1).max(100)).max(8).optional()
  })
  .strict()

export type SwarmConfig = z.infer<typeof swarmConfigSchema>

const artifactSchema = z
  .object({
    kind: z.enum(['note', 'document', 'record', 'link']),
    reference: z.string().trim().min(1).max(500),
    summary: z.string().trim().min(1).max(16000)
  })
  .strict()
  .refine(artifact => {
    if (artifact.kind !== 'link') return true

    try {
      const url = new URL(artifact.reference)

      return url.protocol === 'https:' && !url.username && !url.password
    } catch {
      return false
    }
  })

export const missionCommandSchema = z.union([
  z
    .object({
      action: z.literal('create'),
      requestId: z.uuid(),
      template: z.enum(missionTemplates),
      engagementId: z.uuid().optional(),
      dueAt: z.iso.datetime({ offset: true }).optional(),
      title: z.string().trim().min(1).max(200).optional(),
      priority: prioritySchema.optional(),
      objective: z.string().trim().min(1).max(3000).optional(),
      definitionOfDone: z.string().trim().min(1).max(3000).optional(),
      sourceContext: z.string().trim().min(1).max(3000).optional(),
      swarmConfig: swarmConfigSchema.optional()
    })
    .strict(),
  z
    .object({
      action: z.literal('reassign'),
      missionId: z.uuid(),
      assignmentId: z.uuid(),
      expectedVersion: z.number().int().positive().max(2147483647),
      assignee: z.enum(assigneeIds),
      note: z.string().trim().min(1).max(3000)
    })
    .strict(),
  z
    .object({
      action: z.literal('replan'),
      missionId: z.uuid(),
      assignmentId: z.uuid(),
      expectedVersion: z.number().int().positive().max(2147483647)
    })
    .strict(),
  z
    .object({
      action: z.literal('retry'),
      missionId: z.uuid(),
      assignmentId: z.uuid(),
      expectedVersion: z.number().int().positive().max(2147483647),
      note: z.string().trim().min(1).max(3000).optional()
    })
    .strict(),
  z
    .object({
      action: z.enum(['start', 'submit', 'accept', 'return', 'block', 'set_due']),
      missionId: z.uuid(),
      assignmentId: z.uuid(),
      expectedVersion: z.number().int().positive().max(2147483647),
      artifact: artifactSchema.optional(),
      note: z.string().trim().min(1).max(3000).optional(),
      dueAt: z.iso.datetime({ offset: true }).nullable().optional()
    })
    .strict()
    .refine(
      command =>
        (command.action === 'submit' ? Boolean(command.artifact) : command.artifact === undefined) &&
        (command.action === 'return' || command.action === 'block' ? Boolean(command.note) : true) &&
        (command.action === 'set_due' ? command.dueAt !== undefined : command.dueAt === undefined)
    ),
  z
    .object({
      action: z.enum(['pause', 'resume', 'cancel', 'reopen', 'set_mission_due', 'set_priority']),
      missionId: z.uuid(),
      expectedVersion: z.number().int().positive().max(2147483647),
      note: z.string().trim().min(1).max(3000).optional(),
      dueAt: z.iso.datetime({ offset: true }).nullable().optional(),
      priority: prioritySchema.optional()
    })
    .strict()
    .refine(
      command =>
        (command.action === 'cancel' || command.action === 'reopen' ? Boolean(command.note) : true) &&
        (command.action === 'set_mission_due' ? command.dueAt !== undefined : command.dueAt === undefined) &&
        (command.action === 'set_priority' ? command.priority !== undefined : command.priority === undefined)
    )
])

export type MissionTemplate = (typeof missionTemplates)[number]
export type MissionPriority = z.infer<typeof prioritySchema>
export type AssignmentStatus =
  | 'waiting'
  | 'ready'
  | 'in_progress'
  | 'waiting_owner'
  | 'blocked'
  | 'submitted'
  | 'returned'
  | 'accepted'

export const ASSIGNMENT_STATUS_LABELS: Record<AssignmentStatus, string> = {
  waiting: 'Waiting',
  ready: 'Ready',
  in_progress: 'In progress',
  waiting_owner: 'Waiting on you',
  blocked: 'Blocked',
  submitted: 'Needs review',
  returned: 'Returned',
  accepted: 'Accepted'
}
export type MissionStatus = 'planned' | 'in_progress' | 'blocked' | 'needs_review' | 'completed' | 'paused' | 'canceled'

/** Live work only: canceled, paused and completed missions keep their history but no longer need anyone. */
export function isOpenMission(mission: { lifecycle: string; status: string }): boolean {
  return mission.lifecycle === 'active' && mission.status !== 'completed' && mission.status !== 'canceled'
}

export type MissionArtifact = Omit<z.infer<typeof artifactSchema>, 'kind'> & {
  kind: z.infer<typeof artifactSchema>['kind'] | 'receipt'
}
export type MissionAssignment = {
  id: string
  key: string
  department: string
  assignee: string
  title: string
  instructions: string
  executionMode: 'manual' | 'worker' | 'external_receipt'
  status: AssignmentStatus
  version: number
  dependsOn: string[]
  dueAt: string | null
  artifact: MissionArtifact | null
  handoffTo: string[]
}
export type MissionEvent = {
  id: string
  assignmentId: string | null
  action: string
  actor: string
  note: string | null
  artifact: MissionArtifact | null
  createdAt: string
}
export type Mission = {
  id: string
  engagementId: string | null
  template: MissionTemplate
  title: string
  objective: string
  definitionOfDone: string
  sourceContext: string | null
  priority: MissionPriority
  status: MissionStatus
  lifecycle: 'active' | 'paused' | 'canceled'
  version: number
  dueAt: string | null
  createdAt: string
  updatedAt: string
  assignments: MissionAssignment[]
  audit: MissionEvent[]
}
export type MissionEngagement = { id: string; client: string; project: string }
export type MissionsResponse = { missions: Mission[]; engagements: MissionEngagement[] }

/** Open missions with a step that is blocked or sent back: work that has stopped and needs someone. */
export function blockedOpenMissions(missions: Mission[]): Mission[] {
  return missions.filter(
    m => isOpenMission(m) && m.assignments.some(a => a.status === 'blocked' || a.status === 'returned')
  )
}

const errorCodeLabels: Record<string, string> = {
  rate_limited: 'Rate limited',
  auth_error: 'Auth error',
  provider_error: 'Provider error',
  timeout: 'Timeout',
  missing_evidence: 'Missing evidence',
  admission: 'Admission',
  reporting: 'Reporting',
  output: 'Output',
  execution: 'Execution'
}

export function formatErrorCode(code?: string | null): string | null {
  if (!code) return null

  return errorCodeLabels[code] || code.replaceAll('_', ' ')
}

const BLOCK_ACTIONS = ['block', 'hermes_blocked', 'hermes_expired', 'return']

export function getLatestBlockReason(mission: Mission, assignmentId: string): string | null {
  const event = mission.audit
    .filter(e => e.assignmentId === assignmentId && BLOCK_ACTIONS.includes(e.action))
    .at(-1)

  return event?.note || null
}

/** Every blocked or returned step in an open mission, with the latest reason recorded for it. */
export function blockedSteps(missions: Mission[]): { mission: Mission; assignment: MissionAssignment; reason: string | null }[] {
  return missions.filter(isOpenMission).flatMap(mission =>
    mission.assignments
      .filter(a => a.status === 'blocked' || a.status === 'returned')
      .map(assignment => ({
        mission,
        assignment,
        reason: getLatestBlockReason(mission, assignment.id)
      }))
  )
}
