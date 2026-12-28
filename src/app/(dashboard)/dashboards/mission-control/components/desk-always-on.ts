/**
 * Pure helpers for the always-on parts of Leads & Pipeline: Hermes's state per lead, and per client the
 * "Waiting on you" items, client notes and what was drafted for them. No React and no imports, so the
 * tests can load this file on its own. Every parser trusts nothing: rows that do not fit are dropped.
 */

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const dateOnly = /^\d{4}-\d{2}-\d{2}$/
const engagementSession = /^engagement:([0-9a-f-]{36})$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value)
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
}

function uuidOrNull(value: unknown): string | null {
  return isUuid(value) ? value : null
}

/** The always-on APIs answer 503 until the database update is applied and 404 until the route ships. */
export function switchedOff(status: number): boolean {
  return status === 503 || status === 404
}

export const NOT_SWITCHED_ON = 'Not switched on yet.'

/** Mission Control opens the mission named in #workflow:<id> on its Workflows canvas view. */
export function missionHref(missionId: string | null | undefined): string {
  return isUuid(missionId)
    ? `/dashboards/mission-control#workflow:${encodeURIComponent(missionId)}`
    : '/dashboards/mission-control#workflows'
}

/** A date or timestamp as a short Manila day, e.g. "Tue, Dec 15". A plain YYYY-MM-DD is taken as that day. */
export function manilaDay(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  const date = new Date(dateOnly.test(value) ? `${value}T12:00:00+08:00` : value)

  if (Number.isNaN(date.getTime())) return null

  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  }).format(date)
}

/** A timestamp as Manila clock time, e.g. "3:40 PM". */
export function manilaTime(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return null

  return new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(
    date
  )
}

// ---------- Hermes state per lead (mc_lead_states) ----------

export const leadHermesStates = ['queued', 'drafting', 'draft_ready', 'done', 'failed'] as const

export type LeadHermesState = (typeof leadHermesStates)[number]

export const leadStateLabels: Record<LeadHermesState, string> = {
  queued: 'Queued',
  drafting: 'Drafting',
  draft_ready: 'Draft ready',
  done: 'Done',
  failed: 'Failed'
}

export type LeadState = {
  leadId: string
  state: LeadHermesState
  missionId: string | null
  followUpDue: string | null
}

/** mc_lead_states() as a lookup by lead id. */
export function parseLeadStates(value: unknown): Record<string, LeadState> {
  const leads = record(value)?.leads
  const states: Record<string, LeadState> = {}

  if (!Array.isArray(leads)) return states

  for (const item of leads) {
    const row = record(item)

    if (!row || !isUuid(row.leadId) || !leadHermesStates.includes(row.state as LeadHermesState)) continue

    states[row.leadId] = {
      leadId: row.leadId,
      state: row.state as LeadHermesState,
      missionId: uuidOrNull(row.missionId),
      followUpDue: typeof row.followUpDue === 'string' ? row.followUpDue : null
    }
  }

  return states
}

/** "Follow-up due Tue, Dec 15" in Manila time, or null when no follow-up is set. */
export function followUpLabel(state: Pick<LeadState, 'followUpDue'> | null | undefined): string | null {
  const day = manilaDay(state?.followUpDue)

  return day ? `Follow-up due ${day}` : null
}

// ---------- Waiting on you (mc_waiting_on_you) ----------

export type WaitingKind = 'question' | 'action' | 'review' | 'blocked' | 'spawn'

export type WaitingItem = {
  kind: WaitingKind
  id: string
  missionId: string | null
  missionTitle: string | null
  engagementId: string | null
  client: string | null
  title: string | null
  question: string | null
  createdAt: string | null
}

export const waitingKindLabels: Record<WaitingKind, string> = {
  question: 'Question',
  action: 'Approve',
  review: 'Review',
  blocked: 'Blocked',
  spawn: 'Spawn'
}

const waitingKinds = new Set<string>(['question', 'action', 'review', 'blocked', 'spawn'])

export function parseWaiting(value: unknown): WaitingItem[] {
  const items = record(value)?.items

  if (!Array.isArray(items)) return []

  return items.flatMap(item => {
    const row = record(item)

    if (!row || !isUuid(row.id) || typeof row.kind !== 'string' || !waitingKinds.has(row.kind)) return []

    return [
      {
        kind: row.kind as WaitingKind,
        id: row.id,
        missionId: uuidOrNull(row.missionId),
        missionTitle: text(row.missionTitle, 200),
        engagementId: uuidOrNull(row.engagementId),
        client: text(row.client, 160),
        title: text(row.title, 200) ?? text(row.stepTitle, 200) ?? text(row.capabilityName, 200),
        question: text(row.question, 500) ?? text(row.reason, 500),
        createdAt: typeof row.createdAt === 'string' ? row.createdAt : null
      }
    ]
  })
}

/** What one client's card shows: their items only, oldest first as the queue orders them. */
export function waitingFor(items: WaitingItem[], engagementId: string): WaitingItem[] {
  return items.filter(item => item.engagementId === engagementId)
}

/** Waiting items not yet linked to a Client Desk client (lead-stage or general missions). */
export function unlinkedWaiting(items: WaitingItem[]): WaitingItem[] {
  return items.filter(item => item.engagementId === null)
}

/** The line a waiting item shows: the question or reason if it is one, otherwise its title, otherwise the mission. */
export function waitingText(item: WaitingItem): string {
  return (
    (item.kind === 'question' || item.kind === 'blocked' || item.kind === 'spawn' ? item.question : null) ??
    item.title ??
    item.missionTitle ??
    'Needs you'
  )
}

// ---------- History: what was drafted for a client (mc_outbox_snapshot) ----------

export type OutboxStatus = 'queued' | 'sent' | 'held' | 'failed' | 'canceled'

export type HistoryItem = {
  id: string
  audience: string
  channel: string
  status: OutboxStatus
  title: string
  missionId: string | null
  engagementId: string | null
  createdAt: string | null
  sentAt: string | null
}

export const historyStatusLabels: Record<OutboxStatus, string> = {
  queued: 'Queued',
  sent: 'Draft in Gmail',
  held: 'Held',
  failed: 'Failed',
  canceled: 'Canceled'
}

const outboxStatuses = new Set<string>(['queued', 'sent', 'held', 'failed', 'canceled'])

/**
 * The outbox snapshot's items. Which client a row is for comes from its engagementId when the snapshot
 * gives one, otherwise from its session key ("engagement:<id>").
 */
export function parseOutboxItems(value: unknown): HistoryItem[] {
  const items = record(value)?.items

  if (!Array.isArray(items)) return []

  return items.flatMap(item => {
    const row = record(item)

    if (!row || !isUuid(row.id) || typeof row.status !== 'string' || !outboxStatuses.has(row.status)) return []
    const session = typeof row.sessionKey === 'string' ? engagementSession.exec(row.sessionKey) : null

    return [
      {
        id: row.id,
        audience: typeof row.audience === 'string' ? row.audience : '',
        channel: typeof row.channel === 'string' ? row.channel : '',
        status: row.status as OutboxStatus,
        title: text(row.title, 160) ?? 'Email draft',
        missionId: uuidOrNull(row.missionId),
        engagementId: uuidOrNull(row.engagementId) ?? uuidOrNull(session?.[1]),
        createdAt: typeof row.createdAt === 'string' ? row.createdAt : null,
        sentAt: typeof row.sentAt === 'string' ? row.sentAt : null
      }
    ]
  })
}

/** Client email drafts for one client, newest first. */
export function clientHistory(items: HistoryItem[], engagementId: string): HistoryItem[] {
  return items
    .filter(item => item.audience === 'client' && item.channel === 'email_draft' && item.engagementId === engagementId)
    .sort((a, b) => (b.sentAt ?? b.createdAt ?? '').localeCompare(a.sentAt ?? a.createdAt ?? ''))
}

// ---------- Client notes (existing /api/mission-control/memories) ----------

export type ClientNote = {
  id: string
  kind: string
  content: string
  status: 'proposed' | 'active'
  profile: string
  createdAt: string
}

/**
 * The memories route's answer, kept to notes for this one client (the route also returns general memories).
 * available is false while the memory migration is not applied.
 */
export function parseClientNotes(
  value: unknown,
  engagementId: string
): { available: boolean; active: ClientNote[]; proposed: ClientNote[] } {
  const body = record(value)
  const memories: unknown[] = body && Array.isArray(body.memories) ? body.memories : []
  const notes: ClientNote[] = []

  for (const item of memories) {
    const row = record(item)

    if (
      !row ||
      !isUuid(row.id) ||
      row.engagementId !== engagementId ||
      (row.status !== 'proposed' && row.status !== 'active') ||
      typeof row.content !== 'string' ||
      typeof row.kind !== 'string'
    ) {
      continue
    }

    notes.push({
      id: row.id,
      kind: row.kind,
      content: row.content.slice(0, 500),
      status: row.status as 'proposed' | 'active',
      profile: typeof row.profile === 'string' ? row.profile.slice(0, 64) : '',
      createdAt: typeof row.createdAt === 'string' ? row.createdAt : ''
    })
  }

  return {
    available: body?.available !== false,
    active: notes.filter(note => note.status === 'active'),
    proposed: notes.filter(note => note.status === 'proposed')
  }
}

/**
 * Parses one GET /api/mission-control/memories response into per-engagement note buckets so
 * the Clients tab never issues N+1 per-client fetches.
 */
export function parseAllClientNotes(value: unknown): {
  available: boolean
  byEngagement: Record<string, { active: ClientNote[]; proposed: ClientNote[] }>
} {
  const body = record(value)
  const memories: unknown[] = body && Array.isArray(body.memories) ? body.memories : []
  const byEngagement: Record<string, { active: ClientNote[]; proposed: ClientNote[] }> = {}

  for (const item of memories) {
    const row = record(item)

    if (
      !row ||
      !isUuid(row.id) ||
      !isUuid(row.engagementId) ||
      (row.status !== 'proposed' && row.status !== 'active') ||
      typeof row.content !== 'string' ||
      typeof row.kind !== 'string'
    ) {
      continue
    }

    const bucket = (byEngagement[row.engagementId] ??= { active: [], proposed: [] })

    const note: ClientNote = {
      id: row.id,
      kind: row.kind,
      content: row.content.slice(0, 500),
      status: row.status as 'proposed' | 'active',
      profile: typeof row.profile === 'string' ? row.profile.slice(0, 64) : '',
      createdAt: typeof row.createdAt === 'string' ? row.createdAt : ''
    }

    if (note.status === 'active') bucket.active.push(note)
    else bucket.proposed.push(note)
  }

  return {
    available: body?.available !== false,
    byEngagement
  }
}

// ---------- Clients on this page ----------

export type DeskClient = { engagementId: string; name: string }

type ClientSource = { name: string; company: string | null; engagementId?: string | null }
type EngagementSource = { id?: unknown; client?: unknown }

/**
 * Every client this page knows: Client Desk engagements, leads and outreach rows made into clients,
 * plus any client that has something waiting on Ramon. Sorted by name.
 */
export function deskClients(
  snapshot: { leads: ClientSource[]; outreach: ClientSource[]; engagements?: EngagementSource[] },
  waiting: WaitingItem[] = []
): DeskClient[] {
  const clients = new Map<string, string>()

  if (Array.isArray(snapshot.engagements)) {
    for (const engagement of snapshot.engagements) {
      if (isUuid(engagement?.id) && !clients.has(engagement.id)) {
        const label = typeof engagement.client === 'string' && engagement.client.trim() ? engagement.client.trim() : 'Client'

        clients.set(engagement.id, label)
      }
    }
  }

  for (const row of [...snapshot.leads, ...snapshot.outreach]) {
    if (isUuid(row.engagementId) && !clients.has(row.engagementId)) {
      clients.set(row.engagementId, row.company?.trim() || row.name)
    }
  }

  for (const item of waiting) {
    if (item.engagementId && !clients.has(item.engagementId)) clients.set(item.engagementId, item.client ?? 'Client')
  }

  return [...clients]
    .map(([engagementId, name]) => ({ engagementId, name }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
