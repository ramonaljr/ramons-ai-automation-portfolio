// Plain-English labels and small checks for the always-on panels (Inbox, Waiting on you, Timers,
// Outbox, Always-on settings, Rules). Pure functions only, so tests can load this file on its own.

import type {
  AlwaysOnSettingsPatch,
  InboxKind,
  InboxStatus,
  OutboxStatus,
  OwnerRule,
  TimerCreatedBy,
  TimerKind,
  TimerRecurrence,
  WaitingKind
} from '@/lib/mission-control/always-on-types'

/** How often Ask Hermes checks a queued question, and for how long before it stops checking. */
export const HUB_POLL_MS = 3_000
export const HUB_POLL_LIMIT_MS = 180_000

/** "Mute for 2 hours". */
export const MUTE_MINUTES = 120

export const RULE_MAX_CHARS = 500
export const ANSWER_MAX_CHARS = 1_000

const inboxKindLabels: Record<InboxKind, string> = {
  'hub.question': 'Question',
  'hub.task': 'Task',
  'lead.received': 'New lead',
  'client_email.received': 'Client email',
  'n8n.failed': 'n8n failure',
  'timer.fired': 'Timer',
  'owner.answer': 'Your answer'
}

export function inboxKindLabel(kind: string): string {
  return Object.hasOwn(inboxKindLabels, kind) ? inboxKindLabels[kind as InboxKind] : kind.replace(/[._]/g, ' ')
}

const inboxStatusLabels: Record<InboxStatus, string> = {
  pending: 'Waiting',
  done: 'Done',
  skipped: 'Skipped',
  failed: 'Failed'
}

export function inboxStatusLabel(status: string): string {
  return Object.hasOwn(inboxStatusLabels, status) ? inboxStatusLabels[status as InboxStatus] : status
}

/** The extra line under an inbox row: merged batches and skipped repeats. */
export function inboxBatchNote(item: { batchSize?: number | null; duplicateOf?: string | null }): string {
  if (item.duplicateOf) return 'Skipped as duplicate'
  const size = Number(item.batchSize ?? 0)

  return size > 1 ? `Merged ${size} events` : ''
}

export function timerKindLabel(kind: TimerKind | string): string {
  return kind === 'follow_up' ? 'Follow-up' : kind === 'schedule' ? 'Schedule' : kind
}

export function recurrenceLabel(recurrence: TimerRecurrence | 'monthly' | string): string {
  if (recurrence === 'daily') return 'Every day'
  if (recurrence === 'weekly') return 'Every week'
  if (recurrence === 'monthly') return 'Every month'

  return 'Once'
}

export function createdByLabel(createdBy: TimerCreatedBy | string): string {
  if (createdBy === 'agent') return 'Hermes'
  if (createdBy === 'owner') return 'You'
  if (createdBy === 'system') return 'Mission Control'

  return createdBy
}

export function waitingKindLabel(kind: WaitingKind | 'blocked' | 'spawn' | 'task_agent' | string): string {
  if (kind === 'question') return 'Question'
  if (kind === 'action') return 'Approval'
  if (kind === 'review') return 'Review'
  if (kind === 'blocked') return 'Blocked'
  if (kind === 'spawn' || kind === 'task_agent') return 'Task agent'

  return kind
}

const outboxStatusLabels: Record<OutboxStatus, string> = {
  queued: 'Queued',
  held: 'Held for digest',
  sent: 'Sent',
  failed: 'Failed',
  canceled: 'Canceled'
}

export function outboxStatusLabel(status: string): string {
  return Object.hasOwn(outboxStatusLabels, status) ? outboxStatusLabels[status as OutboxStatus] : status
}

/** True while "Mute for 2 hours" is still running. */
export function isMuted(mutedUntil: string | null | undefined, nowMs: number): boolean {
  if (!mutedUntil) return false
  const until = Date.parse(mutedUntil)

  return Number.isFinite(until) && until > nowMs
}

/** The weekly line under the outbox, for example "This week: 12 sent, 5 acted on (42%)". */
export function weeklyActedLine(week: { sent: number; actedOn: number } | null | undefined): string {
  const sent = Math.max(0, Math.round(week?.sent ?? 0))
  const actedOn = Math.max(0, Math.round(week?.actedOn ?? 0))

  if (sent === 0) return 'This week: nothing sent yet.'

  return `This week: ${sent} sent, ${actedOn} acted on (${Math.round((Math.min(actedOn, sent) / sent) * 100)}%)`
}

/** "20 seconds", "2 minutes", "Off" (0 means no batching). */
export function secondsLabel(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Off'
  if (seconds % 60 === 0) return `${seconds / 60} minute${seconds === 60 ? '' : 's'}`

  return `${seconds} second${seconds === 1 ? '' : 's'}`
}

/** "HH:MM" on a 24-hour clock. */
export function isClockTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function isTimeZone(value: string): boolean {
  if (!value.trim()) return false

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value.trim() })

    return true
  } catch {
    return false
  }
}

const ranges = {
  hubBatchSeconds: [0, 300],
  emailBatchSeconds: [0, 900],
  dedupHours: [1, 168],
  urgentDailyCap: [1, 50]
} as const

/** The first problem with a settings draft, in plain words, or null when it can be saved. */
export function settingsProblem(draft: AlwaysOnSettingsPatch): string | null {
  const names: Record<keyof typeof ranges, string> = {
    hubBatchSeconds: 'Ask Hermes batching',
    emailBatchSeconds: 'Client email batching',
    dedupHours: 'Repeat window',
    urgentDailyCap: 'Urgent messages per day'
  }

  for (const key of Object.keys(ranges) as (keyof typeof ranges)[]) {
    const value = draft[key]

    if (value === undefined) continue
    const [min, max] = ranges[key]

    if (!Number.isInteger(value) || value < min || value > max) {
      return `${names[key]} must be a whole number from ${min} to ${max}.`
    }
  }

  if (draft.digestTime !== undefined && !isClockTime(draft.digestTime)) return 'Digest time must look like 20:30.'
  if (draft.timezone !== undefined && !isTimeZone(draft.timezone)) return 'Time zone must be a name like Asia/Manila.'

  const start = draft.quietStart ?? null
  const end = draft.quietEnd ?? null

  if (start !== null && !isClockTime(start)) return 'Quiet hours start must look like 22:00.'
  if (end !== null && !isClockTime(end)) return 'Quiet hours end must look like 07:00.'

  if ((draft.quietStart !== undefined || draft.quietEnd !== undefined) && (start === null) !== (end === null)) {
    return 'Set both ends of quiet hours, or clear both.'
  }

  if (start !== null && start === end) return 'Quiet hours need different start and end times.'

  return null
}

/** Rules in the order Hermes reads them. */
export function sortRules<T extends Pick<OwnerRule, 'position' | 'updatedAt'>>(rules: readonly T[]): T[] {
  return [...rules].sort((a, b) => a.position - b.position || a.updatedAt.localeCompare(b.updatedAt))
}

/**
 * The position to send for "move up" or "move down": the neighbour's position, so the server swaps the
 * two. Null at either end of the list or for an unknown rule.
 */
export function moveTarget(
  rules: readonly Pick<OwnerRule, 'id' | 'position' | 'updatedAt'>[],
  id: string,
  direction: 'up' | 'down'
): number | null {
  const ordered = sortRules(rules)
  const index = ordered.findIndex(rule => rule.id === id)

  if (index === -1) return null
  const neighbour = ordered[direction === 'up' ? index - 1 : index + 1]

  return neighbour ? neighbour.position : null
}

/**
 * The text to show for a direct-answer run: its one step's output, as is. Answer runs have exactly one
 * step; anything else (or a step with no output yet) returns null and keeps the usual display. Before the
 * always-on database update the Hub still starts a planning mission for Answer, so an output that is a
 * valid plan (isPlan) also keeps the usual plan card.
 */
export function directAnswerText(
  run: { steps: readonly { output?: string | null }[] } | null | undefined,
  askedAsAnswer: boolean,
  isPlan?: (text: string) => boolean
): string | null {
  if (!askedAsAnswer || !run || run.steps.length !== 1) return null
  const text = run.steps[0].output?.trim()

  if (!text || isPlan?.(text)) return null

  return text
}

/** Whether a 202 queued question should keep being checked. */
export function keepPolling(startedAtMs: number, nowMs: number, status: string | null | undefined): boolean {
  if (status === 'failed' || status === 'skipped') return false

  return nowMs - startedAtMs < HUB_POLL_LIMIT_MS
}
