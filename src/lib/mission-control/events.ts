import { z } from 'zod'

export const missionEventTypes = [
  'crm.lead_received',
  'crm.deal_won',
  'crm.proposal_requested',
  'crm.scope_changed',
  'crm.renewal_due',
  'clickup.milestone_completed',
  'service.issue_opened',
  'incident.workflow_failed',
  'billing.payment_received',
  'billing.payment_failed',
  'contract.signed',
  'onboarding.form_submitted',
  'sales.call_booked',
  'sales.call_completed',
  'support.ticket_received'
] as const

const sourceReference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$/)

export const businessEventSchema = z
  .object({
    type: z.enum(missionEventTypes),
    eventId: sourceReference,
    occurredAt: z.iso.datetime({ offset: true }),
    summary: z
      .string()
      .trim()
      .min(1)
      .max(1200)
      .regex(/^[^\u0000-\u001f\u007f]+$/),
    references: z.array(sourceReference).min(1).max(5)
  })
  .strict()

/**
 * The event sources an intake key can cover, with the event types each one may send. An `outbox` key
 * sends no events: the n8n Outbox dispatcher uses it to claim and mark notifications.
 */
export const intakeSources = [
  'crm',
  'clickup',
  'service',
  'incident',
  'billing',
  'esign',
  'onboarding',
  'sales',
  'support',
  'outbox'
] as const

export type IntakeSource = (typeof intakeSources)[number]

export const intakeKeyCommandSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create'),
      source: z.enum(intakeSources),
      label: z
        .string()
        .trim()
        .max(80)
        .regex(/^[^\u0000-\u001f\u007f]*$/)
        .optional()
    })
    .strict(),
  z.object({ action: z.literal('revoke'), id: z.uuid() }).strict()
])

export type IntakeKey = {
  id: string
  source: IntakeSource
  label: string | null
  createdAt: string
  revokedAt: string | null
}
