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
