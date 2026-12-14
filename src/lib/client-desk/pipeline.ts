import { z } from 'zod'

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable()

const optionalEmail = z
  .string()
  .trim()
  .pipe(z.union([z.literal(''), z.email().max(254)]))
  .optional()
  .nullable()

const optionalDate = z
  .union([z.iso.date(), z.literal('')])
  .optional()
  .nullable()

export const leadStatuses = ['new', 'contacted', 'qualified', 'won', 'lost', 'dismissed'] as const

export const outreachStatuses = [
  'to_contact',
  'contacted',
  'replied',
  'call_booked',
  'proposal',
  'won',
  'lost',
  'paused'
] as const

export const upworkStatuses = ['sent', 'viewed', 'interview', 'hired', 'declined', 'archived'] as const

export const outreachStatusLabels: Record<(typeof outreachStatuses)[number], string> = {
  to_contact: 'To contact',
  contacted: 'Contacted',
  replied: 'Replied',
  call_booked: 'Call booked',
  proposal: 'Proposal',
  won: 'Won',
  lost: 'Lost',
  paused: 'Paused'
}

/** Pipeline stages, in order, built from the outreach tracker's statuses. */
export const pipelineStages = ['to_contact', 'contacted', 'replied', 'call_booked', 'proposal', 'won'] as const

const count = z.number().int().min(0).max(1000).optional()

export const clientDeskCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('lead_add'),
      name: z.string().trim().min(1).max(160),
      company: optionalText(160),
      email: optionalEmail,
      channel: optionalText(60),
      note: optionalText(2000)
    })
    .strict(),
  z
    .object({
      action: z.literal('lead_edit'),
      id: z.uuid(),
      name: z.string().trim().min(1).max(160),
      company: optionalText(160),
      email: optionalEmail,
      channel: optionalText(60),
      note: optionalText(2000),
      status: z.enum(leadStatuses).optional()
    })
    .strict(),
  z.object({ action: z.literal('lead_status'), id: z.uuid(), status: z.enum(leadStatuses) }).strict(),
  z.object({ action: z.literal('lead_to_outreach'), id: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('outreach_save'),
      id: z.uuid().optional().nullable(),
      name: z.string().trim().min(1).max(160),
      relationship: optionalText(120),
      company: optionalText(160),
      likelyProblem: optionalText(500),
      channel: optionalText(60),
      status: z.enum(outreachStatuses).optional(),
      lastTouch: optionalDate,
      nextAction: optionalText(300),
      nextActionOn: optionalDate
    })
    .strict(),
  z.object({ action: z.literal('outreach_delete'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('lead_delete'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('lead_to_client'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('outreach_to_client'), id: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('scorecard_save'),
      day: z.iso.date(),
      outreachSent: count,
      replies: count,
      callsBooked: count,
      proposalsSent: count,
      upworkProposals: count,
      note: optionalText(1000)
    })
    .strict(),
  z
    .object({
      action: z.literal('upwork_save'),
      id: z.uuid().optional().nullable(),
      jobTitle: z.string().trim().min(1).max(200),
      jobUrl: z
        .union([z.url({ protocol: /^https$/ }).max(500), z.literal('')])
        .optional()
        .nullable(),
      sentOn: optionalDate,
      connects: z.number().int().min(0).max(500).optional().nullable(),
      bid: optionalText(60),
      status: z.enum(upworkStatuses).optional(),
      note: optionalText(1000)
    })
    .strict(),
  z.object({ action: z.literal('upwork_delete'), id: z.uuid() }).strict(),
  z
    .object({
      action: z.literal('upwork_edit'),
      id: z.uuid(),
      jobTitle: z.string().trim().min(1).max(200),
      jobUrl: z
        .union([z.url({ protocol: /^https$/ }).max(500), z.literal('')])
        .optional()
        .nullable(),
      sentOn: optionalDate,
      connects: z.number().int().min(0).max(500).optional().nullable(),
      bid: optionalText(60),
      status: z.enum(upworkStatuses).optional(),
      note: optionalText(1000)
    })
    .strict()
])

export type ClientDeskCommand = z.infer<typeof clientDeskCommandSchema>

/** What a lead source (n8n, a form) sends to the Leads inbox. leadKey makes repeats harmless. */
export const leadIngestSchema = z
  .object({
    leadKey: z.string().regex(/^[A-Za-z0-9._:@+-]{1,160}$/),
    name: z.string().trim().min(1).max(160),
    company: optionalText(160),
    email: optionalEmail,
    source: optionalText(60),
    channel: optionalText(60),
    note: optionalText(2000),
    isSample: z.boolean().optional()
  })
  .strict()

export type Lead = {
  id: string
  leadKey: string
  name: string
  company: string | null
  email: string | null
  source: string
  channel: string | null
  note: string | null
  isSample: boolean
  status: (typeof leadStatuses)[number]

  /** The Client Desk client made from this lead, if any. */
  engagementId?: string | null
  receivedAt: string
  updatedAt: string
}

export type OutreachRow = {
  id: string
  leadId: string | null
  name: string
  relationship: string | null
  company: string | null
  likelyProblem: string | null
  channel: string | null
  status: (typeof outreachStatuses)[number]
  lastTouch: string | null
  nextAction: string | null
  nextActionOn: string | null
  isSample: boolean

  /** The Client Desk client made from this row, if any. */
  engagementId?: string | null
  updatedAt: string
}

export type ScorecardDay = {
  day: string
  outreachSent: number
  replies: number
  callsBooked: number
  proposalsSent: number
  upworkProposals: number
  note: string | null
}

export type UpworkProposal = {
  id: string
  jobTitle: string
  jobUrl: string | null
  sentOn: string
  connects: number | null
  bid: string | null
  status: (typeof upworkStatuses)[number]
  note: string | null
  updatedAt: string
}

export type ClientDeskEngagement = {
  id: string
  client: string
  project: string
  stage: string | null
  updatedAt: string
  kickoffMissionId: string | null
}

export type LeadIngestResult = {
  accepted: boolean
  duplicate: boolean
  leadId?: string | null
}

export type ClientDeskSnapshot = {
  ingestKeySet: boolean
  leads: Lead[]
  outreach: OutreachRow[]
  scorecard: ScorecardDay[]
  upwork: UpworkProposal[]
  engagements?: ClientDeskEngagement[]
}

/** Counts outreach rows per pipeline stage, in stage order. */
export function pipelineCounts(rows: Pick<OutreachRow, 'status'>[]) {
  return pipelineStages.map(stage => ({
    stage,
    label: outreachStatusLabels[stage],
    count: rows.filter(row => row.status === stage).length
  }))
}

/** Outreach rows whose next action is due on or before the given day (YYYY-MM-DD), soonest first. */
export function dueFollowUps<T extends Pick<OutreachRow, 'nextActionOn' | 'status'>>(rows: T[], today: string) {
  return rows
    .filter(row => row.nextActionOn && row.nextActionOn <= today && !['won', 'lost', 'paused'].includes(row.status))
    .sort((a, b) => (a.nextActionOn ?? '').localeCompare(b.nextActionOn ?? ''))
}

/** Sums a run of scorecard days into one set of totals. */
export function scorecardTotals(days: ScorecardDay[]) {
  return days.reduce(
    (total, day) => ({
      outreachSent: total.outreachSent + day.outreachSent,
      replies: total.replies + day.replies,
      callsBooked: total.callsBooked + day.callsBooked,
      proposalsSent: total.proposalsSent + day.proposalsSent,
      upworkProposals: total.upworkProposals + day.upworkProposals
    }),
    { outreachSent: 0, replies: 0, callsBooked: 0, proposalsSent: 0, upworkProposals: 0 }
  )
}

/** Today's date in Manila as YYYY-MM-DD. */
export function manilaToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now)
}

/** Whole days from one YYYY-MM-DD date to another. */
function daysBetween(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`)
  const end = Date.parse(`${to}T00:00:00Z`)

  if (Number.isNaN(start) || Number.isNaN(end)) return null

  return Math.round((end - start) / 86_400_000)
}

export const FOLLOW_UP_AFTER_DAYS = 4

/** True for someone marked contacted whose last touch was at least four days ago, with no reply yet. */
export function needsFollowUp(row: Pick<OutreachRow, 'status' | 'lastTouch'>, today: string) {
  if (row.status !== 'contacted' || !row.lastTouch) return false
  const days = daysBetween(row.lastTouch, today)

  return days !== null && days >= FOLLOW_UP_AFTER_DAYS
}

const clip = (value: string | null, max: number) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** The Hermes prompt for a follow-up draft. It asks for a draft only; nothing is sent from Client Desk. */
export function followUpPrompt(
  row: Pick<OutreachRow, 'name' | 'company' | 'relationship' | 'likelyProblem' | 'channel' | 'lastTouch'>
) {
  const lines = [
    'Draft a short, friendly follow-up message for me to review. Do not send anything and do not contact anyone.',
    `Who: ${clip(row.name, 120)}${row.company ? ` at ${clip(row.company, 120)}` : ''}`,
    row.relationship ? `How we know each other: ${clip(row.relationship, 200)}` : '',
    row.likelyProblem ? `What they likely need help with: ${clip(row.likelyProblem, 400)}` : '',
    row.channel ? `Channel: ${clip(row.channel, 60)}` : '',
    row.lastTouch ? `I last reached out on ${row.lastTouch} and have not heard back.` : '',
    'Keep it under 90 words, first person, no pressure, and offer one simple next step.'
  ]

  return lines.filter(Boolean).join('\n')
}

const OPEN_UPWORK = new Set(['sent', 'viewed', 'interview'])

export type DeskSummary = {
  newLeads: number
  dueToday: number
  needsNudge: number
  openProposals: number
  sentThisWeek: number
}

/** What the desk opens on: new leads, follow-ups due, people to nudge, open Upwork bids and the last 7 days. */
export function deskSummary(snapshot: ClientDeskSnapshot, today: string): DeskSummary {
  const weekStart = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10)

  return {
    newLeads: snapshot.leads.filter(lead => lead.status === 'new').length,
    dueToday: dueFollowUps(snapshot.outreach, today).length,
    needsNudge: snapshot.outreach.filter(row => needsFollowUp(row, today)).length,
    openProposals: snapshot.upwork.filter(item => OPEN_UPWORK.has(item.status)).length,
    sentThisWeek: scorecardTotals(snapshot.scorecard.filter(day => day.day >= weekStart && day.day <= today))
      .outreachSent
  }
}

/** The kickoff mission Mission Control starts for a client made from a won lead. */
export function kickoffCommand(row: { name: string; company: string | null; engagementId: string }, requestId: string) {
  const who = row.company?.trim() || row.name

  return {
    action: 'create' as const,
    requestId,
    template: 'client_kickoff' as const,
    engagementId: row.engagementId,
    title: `Client kickoff · ${who}`.slice(0, 200),
    sourceContext: `Won lead from Client Desk: ${row.name}${row.company ? ` (${row.company})` : ''}`.slice(0, 3000)
  }
}
