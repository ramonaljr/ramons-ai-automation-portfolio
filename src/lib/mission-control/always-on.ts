import { z } from 'zod'

import { HUB_PROMPT_MAX } from './engine'

// Request bodies for the always-on routes (inbox, timers, Waiting on you, rules, outbox and its
// dispatcher, settings) and the small pure helpers they share. Names and shapes follow
// docs/mission-control/always-on.md. The database checks everything again; these schemas only turn a
// bad request into a plain 400 before it reaches Supabase. No React here: the routes and tests load it.

/** What every always-on route answers while its database functions are not applied yet. */
export const ALWAYS_ON_UNAVAILABLE = 'This needs the always-on database update.'

export type RpcError = { code?: string | null; message?: string | null } | null | undefined

/** PostgREST answers PGRST202 (and Postgres 42883) when a function does not exist in the database. */
export function isMissingRpc(error: RpcError): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883'
}

export type FailureText = {
  unavailable: string
  invalid?: string
  notFound?: string
  conflict?: string
  forbidden?: string
}

/** Maps an owner RPC error to the status and plain message the route sends. */
export function ownerRpcFailure(error: RpcError, text: FailureText): { status: number; error: string } {
  if (isMissingRpc(error)) return { status: 503, error: ALWAYS_ON_UNAVAILABLE }

  switch (error?.code) {
    case '28000':
      return { status: 401, error: 'Sign in to Mission Control.' }
    case '42501':
      return { status: 403, error: text.forbidden ?? 'That is not allowed right now.' }
    case '22023':
      return { status: 400, error: text.invalid ?? 'Check the fields and try again.' }
    case 'P0002':
      return { status: 404, error: text.notFound ?? 'That item was not found. Refresh and try again.' }
    case 'MC409':
      return { status: 409, error: text.conflict ?? 'That changed in the meantime. Refresh and try again.' }
    default:
      return { status: 503, error: text.unavailable }
  }
}

export type ParsedBody = { ok: true; value: unknown } | { ok: false; status: 400 | 413 }

/** Reads a JSON body that was already taken as text, refusing anything over the byte cap. */
export function parseJsonBody(text: string, maxBytes: number): ParsedBody {
  if (Buffer.byteLength(text, 'utf8') > maxBytes) return { ok: false, status: 413 }

  try {
    return { ok: true, value: JSON.parse(text) }
  } catch {
    return { ok: false, status: 400 }
  }
}

// One line of plain text: no control characters at all.
const oneLine = /^[^\u0000-\u001f\u007f]*$/

// Several lines: newlines and tabs are fine, other control characters are not.
const multiLine = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/

const uuidList = z.array(z.uuid()).min(1).max(100)

// ---------------------------------------------------------------------------------------------
// Ask Hermes

export const hubModes = ['answer', 'plan'] as const
export type HubMode = (typeof hubModes)[number]

export const hubCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('ask'),
      prompt: z.string().trim().min(1).max(HUB_PROMPT_MAX),
      mode: z.enum(hubModes).optional()
    })
    .strict(),
  z.object({ action: z.literal('stop'), runId: z.uuid() }).strict()
])

// ---------------------------------------------------------------------------------------------
// Inbox intake (bearer intake key)

export const INBOX_EVENT_MAX_BYTES = 8192

const sourceReference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$/)

// Payload values are flat strings of at most 300 characters. Optional ones may be empty (n8n often
// sends an empty field); inboxEventForRpc drops those before the event goes to the database.
const requiredValue = z.string().trim().min(1).max(300).regex(oneLine)
const optionalValue = z.string().trim().max(300).regex(oneLine).optional()

const eventBase = {
  eventId: sourceReference,
  occurredAt: z.iso.datetime({ offset: true }),
  summary: z.string().trim().min(1).max(1200).regex(multiLine)
}

export const inboxIntakeKinds = ['n8n.failed', 'lead.received', 'client_email.received'] as const
export type InboxIntakeKind = (typeof inboxIntakeKinds)[number]

export const inboxEventSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('n8n.failed'),
      ...eventBase,
      payload: z
        .object({
          workflowId: requiredValue,
          executionId: optionalValue,
          workflowName: optionalValue,
          node: optionalValue
        })
        .strict()
    })
    .strict(),
  z
    .object({
      kind: z.literal('lead.received'),
      ...eventBase,
      payload: z
        .object({
          leadId: optionalValue,
          email: optionalValue,
          domain: optionalValue,
          company: optionalValue,
          name: optionalValue,
          channel: optionalValue
        })
        .strict()
        .refine(payload => Boolean(payload.email || payload.domain || payload.leadId), {
          message: 'A lead needs an email, a domain or a lead id.'
        })
    })
    .strict(),
  z
    .object({
      kind: z.literal('client_email.received'),
      ...eventBase,
      payload: z
        .object({
          messageId: requiredValue,
          threadId: requiredValue,
          from: optionalValue,
          subject: optionalValue
        })
        .strict()
    })
    .strict()
])

export type InboxEvent = z.infer<typeof inboxEventSchema>

/** The event as mc_inbox_ingest takes it: empty optional payload values are left out. */
export function inboxEventForRpc(event: InboxEvent): {
  kind: InboxIntakeKind
  eventId: string
  occurredAt: string
  summary: string
  payload: Record<string, string>
} {
  const payload: Record<string, string> = {}

  for (const [key, value] of Object.entries(event.payload)) {
    if (typeof value === 'string' && value !== '') payload[key] = value
  }

  return { kind: event.kind, eventId: event.eventId, occurredAt: event.occurredAt, summary: event.summary, payload }
}

// ---------------------------------------------------------------------------------------------
// Owner commands

/** The contract's `POST /api/mission-control/inbox {action: "retry", id}`; the retry route also takes `{id}`. */
export const inboxOwnerCommandSchema = z.object({ action: z.literal('retry'), id: z.uuid() }).strict()

export const inboxRetrySchema = z.union([inboxOwnerCommandSchema, z.object({ id: z.uuid() }).strict()])

export const timersCommandSchema = z.object({ action: z.literal('cancel'), id: z.uuid() }).strict()

export const waitingCommandSchema = z
  .object({
    action: z.literal('answer'),
    requestId: z.uuid(),
    answer: z.string().trim().min(1).max(1000).regex(multiLine)
  })
  .strict()

const ruleContent = z.string().trim().min(1).max(500).regex(multiLine)

export const ruleCommandSchema = z.union([
  z.object({ action: z.literal('add'), content: ruleContent }).strict(),
  z
    .object({
      action: z.literal('update'),
      id: z.uuid(),
      content: ruleContent.optional(),
      enabled: z.boolean().optional()
    })
    .strict()
    .refine(command => command.content !== undefined || command.enabled !== undefined, {
      message: 'Change the text or switch the rule on or off.'
    }),
  z.object({ action: z.literal('delete'), id: z.uuid() }).strict(),
  z.object({ action: z.literal('move'), id: z.uuid(), position: z.number().int().min(1).max(50) }).strict()
])

export type RuleCommand = z.infer<typeof ruleCommandSchema>

// Muting is for a while, not for ever: at most a day. 0 unmutes.
export const outboxCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('mute'), minutes: z.number().int().min(0).max(1440) }).strict(),
  z.object({ action: z.literal('cancel'), id: z.uuid() }).strict()
])

// ---------------------------------------------------------------------------------------------
// Outbox dispatcher (bearer intake key with source "outbox")

export const outboxModes = ['urgent', 'digest'] as const

export const outboxDispatchSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('claim'), mode: z.enum(outboxModes) }).strict(),
  z
    .object({
      action: z.literal('mark'),
      claimToken: z.uuid(),
      ids: uuidList,
      status: z.enum(['sent', 'failed']),
      error: z.string().trim().min(1).max(500).regex(multiLine).optional()
    })
    .strict()
])

export type OutboxDispatchCommand = z.infer<typeof outboxDispatchSchema>

/** The same id twice in one mark is one row. */
export function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids.map(id => id.toLowerCase()))]
}

// ---------------------------------------------------------------------------------------------
// Settings

export const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/

/** An IANA time zone name the server knows, e.g. Asia/Manila. */
export function isTimeZone(name: string): boolean {
  if (!/^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/.test(name)) return false
  if (name === 'UTC') return true

  if (typeof Intl.supportedValuesOf === 'function') {
    try {
      return Intl.supportedValuesOf('timeZone').includes(name)
    } catch {
      // Fall through to the formatter check below.
    }
  }

  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: name }).format(0).length > 0
  } catch {
    return false
  }
}

const settingsKeys = [
  'inboxEnabled',
  'hubBatchSeconds',
  'emailBatchSeconds',
  'dedupHours',
  'timersEnabled',
  'outboxEnabled',
  'digestTime',
  'timezone',
  'quietStart',
  'quietEnd',
  'urgentDailyCap',
  'mutedUntil'
] as const

export const alwaysOnSettingsSchema = z
  .object({
    inboxEnabled: z.boolean(),
    hubBatchSeconds: z.number().int().min(0).max(300),
    emailBatchSeconds: z.number().int().min(0).max(900),
    dedupHours: z.number().int().min(1).max(168),
    timersEnabled: z.boolean(),
    outboxEnabled: z.boolean(),
    digestTime: z.string().regex(clockTime),
    timezone: z.string().refine(isTimeZone, 'Choose a time zone such as Asia/Manila.'),
    quietStart: z.string().regex(clockTime).nullable(),
    quietEnd: z.string().regex(clockTime).nullable(),
    urgentDailyCap: z.number().int().min(1).max(50),
    mutedUntil: z.iso.datetime({ offset: true }).nullable()
  })
  .partial()
  .strict()
  .refine(settings => settingsKeys.some(key => settings[key] !== undefined), {
    message: 'Change at least one setting.'
  })
  .refine(
    settings => {
      const hasStart = settings.quietStart !== undefined
      const hasEnd = settings.quietEnd !== undefined

      if (hasStart !== hasEnd) return false
      if (hasStart && (settings.quietStart === null) !== (settings.quietEnd === null)) return false

      return true
    },
    { message: 'Set both quiet hours start and end, or clear both.' }
  )

export type AlwaysOnSettingsInput = z.infer<typeof alwaysOnSettingsSchema>
