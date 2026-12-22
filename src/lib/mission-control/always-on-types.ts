// Response shapes for the always-on build (docs/mission-control/always-on.md). The routes under
// /api/mission-control/... answer with these RPC jsonb bodies as they are, so the dashboard reads them
// directly. Pure types only: parsing stays in the routes.

import type { RunView } from './engine'

// Switches: mc_always_on_settings

export type AlwaysOnSettings = {
  inboxEnabled: boolean
  hubBatchSeconds: number
  emailBatchSeconds: number
  dedupHours: number
  timersEnabled: boolean
  outboxEnabled: boolean

  /** Local time, "20:30". */
  digestTime: string
  timezone: string

  /** Local time, "22:00", or null for no quiet hours. */
  quietStart: string | null
  quietEnd: string | null
  urgentDailyCap: number
  mutedUntil: string | null
  lastDigestOn: string | null
}

/** Any subset of the settings, as mc_always_on_settings_save takes them (never lastDigestOn). */
export type AlwaysOnSettingsPatch = Partial<Omit<AlwaysOnSettings, 'lastDigestOn'>>

// Phase 1: event inbox

export type InboxSource =
  | 'hub'
  | 'lead'
  | 'client_email'
  | 'n8n'
  | 'incident'
  | 'crm'
  | 'support'
  | 'timer'
  | 'owner_answer'
  | 'schedule'

export type InboxKind =
  | 'hub.question'
  | 'hub.task'
  | 'lead.received'
  | 'client_email.received'
  | 'n8n.failed'
  | 'timer.fired'
  | 'owner.answer'

export type InboxStatus = 'pending' | 'done' | 'skipped' | 'failed'

export type InboxCounts = Record<InboxStatus, number>

export type InboxItem = {
  id: string
  source: InboxSource
  kind: InboxKind
  sessionKey: string
  summary: string
  status: InboxStatus
  note: string | null
  attempts: number
  missionId: string | null
  missionTitle: string | null
  batchId: string | null
  batchSize: number
  duplicateOf: string | null
  receivedAt: string
  notBefore: string | null
  doneAt: string | null
}

export type InboxSnapshot = {
  settings: AlwaysOnSettings
  counts: InboxCounts
  items: InboxItem[]
}

/** mc_inbox_item: what Ask Hermes polls while a question waits in the inbox. */
export type InboxItemState = {
  id: string
  status: InboxStatus
  missionId: string | null
  note: string | null
}

export type InboxIngestResult = {
  inboxId: string
  status: 'pending' | 'skipped'
  duplicate: boolean
  duplicateOf: string | null
}

// Ask Hermes

export type HubMode = 'answer' | 'plan'

/** POST /api/mission-control/hub with the inbox switch on. */
export type HubQueued = { queued: { inboxId: string; notBefore: string | null } }

/** POST /api/mission-control/hub with the inbox switch off (unchanged). */
export type HubStarted = { run: RunView }

/** GET /api/mission-control/hub?inbox=<id>. */
export type HubInboxPoll = { inbox: InboxItemState; run?: RunView }

export type LeadState = {
  leadId: string
  state: 'queued' | 'drafting' | 'draft_ready' | 'done' | 'failed'
  missionId: string | null
  followUpDue: string | null
}

export type LeadStates = { leads: LeadState[] }

// Phase 2: timers

export type TimerKind = 'follow_up' | 'schedule'
export type TimerRecurrence = 'none' | 'daily' | 'weekly' | 'monthly'
export type TimerStatus = 'pending' | 'fired' | 'canceled'
export type TimerCreatedBy = 'agent' | 'owner' | 'system'

export type MissionTimer = {
  id: string
  kind: TimerKind
  title: string
  note: string | null
  dueAt: string
  recurrence: TimerRecurrence
  status: TimerStatus
  createdBy: TimerCreatedBy
  missionId: string | null
  missionTitle: string | null
  template: string | null
  firedCount: number
  lastFiredAt: string | null
}

export type TimersSnapshot = { timers: MissionTimer[] }

// Phase 3: waiting on you

export type WaitingKind = 'question' | 'action' | 'review' | 'blocked' | 'spawn'

export type WaitingCounts = {
  total: number
  questions: number
  actions: number
  reviews: number
  blocked: number
  spawns: number
}

export type WaitingItem = {
  kind: WaitingKind
  id: string
  missionId: string | null
  missionTitle: string | null
  engagementId: string | null
  client: string | null
  title: string | null
  question: string | null
  options: string[] | null
  context: string | null
  assignee: string | null
  actionType: string | null
  createdAt: string
  expiresAt: string | null

  // Fields for kind === 'blocked'
  assignmentId?: string | null
  stepTitle?: string | null
  reason?: string | null
  lastError?: string | null
  canRetry?: boolean

  // Fields for kind === 'spawn'
  requestId?: string | null
  capabilityId?: string | null
  capabilityName?: string | null
  requestedBy?: string | null
}

export type WaitingOnYouItem = WaitingItem

export type WaitingOnYou = { count: number; counts?: WaitingCounts; items: WaitingItem[] }

export type WaitingOnYouSnapshot = WaitingOnYou

export type OwnerAnswerCommand = { action: 'answer'; requestId: string; answer: string }

// Phase 4: memory in layers

export type OwnerRule = {
  id: string
  content: string
  position: number
  enabled: boolean
  updatedAt: string
}

export type ClientIndexEntry = {
  client: string | null
  project: string | null
  engagementId: string | null
  notes: string | null
}

export type ReportedEntry = {
  summary: string
  channel: string | null
  sessionKey: string | null
  missionId: string | null
  at: string
}

export type MissionProgressEntry = {
  missionId: string
  missionTitle: string | null
  done: string | null
  remaining: string | null
  nextStep: string | null
  updatedAt: string
}

export type MemoryLayers = {
  rules: OwnerRule[]
  index: ClientIndexEntry[]
  reported: ReportedEntry[]
  progress: MissionProgressEntry[]
}

export type OwnerRuleCommand =
  | { action: 'add'; content: string }
  | { action: 'update'; id: string; content?: string; enabled?: boolean }
  | { action: 'delete'; id: string }
  | { action: 'move'; id: string; position: number }

// Phase 5: outbox

export type OutboxAudience = 'owner' | 'client'
export type OutboxChannel = 'dashboard' | 'slack' | 'email_draft'
export type OutboxPriority = 'urgent' | 'normal' | 'low'
export type OutboxStatus = 'queued' | 'sent' | 'held' | 'failed' | 'canceled'

/**
 * One row of mc_outbox as the owner snapshot lists it. The contract names the table columns but not
 * the snapshot's item keys, so everything beyond id, title, status and createdAt is optional here.
 */
export type OutboxItem = {
  id: string
  title: string
  status: OutboxStatus
  createdAt: string
  priority?: OutboxPriority
  audience?: OutboxAudience
  channel?: OutboxChannel
  body?: string | null
  missionId?: string | null
  missionTitle?: string | null
  engagementId?: string | null
  sessionKey?: string | null
  actionId?: string | null
  sendAfter?: string | null
  sentAt?: string | null
  attempts?: number
  error?: string | null
}

export type OutboxSnapshot = {
  settings: AlwaysOnSettings
  today: { queued: number; held: number; sent: number; failed: number }
  items: OutboxItem[]
  week: { sent: number; actedOn: number }
}

export type OutboxCommand = { action: 'mute'; minutes: number } | { action: 'cancel'; id: string }
