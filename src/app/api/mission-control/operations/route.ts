import { z } from 'zod'

import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { actionConfiguration } from '@/lib/mission-control/actions'

export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 16384

const scheduleTemplates = [
  'founder_brief',
  'weekly_review',
  'lead_review',
  'milestone_billing',
  'renewal_review',
  'outbound_prospecting',
  'content_campaign',
  'ops_audit'
] as const

const operationSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('destination'),
      enabled: z.boolean()
    })
    .strict(),
  z
    .object({
      action: z.literal('schedule'),
      template: z.enum(scheduleTemplates),
      days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
      nextAt: z.string().refine(value => Number.isFinite(Date.parse(value)), 'Invalid start time.'),
      enabled: z.boolean()
    })
    .strict()
])

export async function GET(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response

  const [schedules, destination] = await Promise.all([
    ctx.db
      .from('mc_schedules')
      .select('template,cadence_days,enabled,next_at,last_at,last_mission')
      .eq('owner', ctx.owner)
      .order('next_at'),
    ctx.db.from('mc_proposal_destinations').select('list_id').eq('owner', ctx.owner).maybeSingle()
  ])

  if (schedules.error || destination.error) return privateJson({ error: 'Operating settings are unavailable.' }, 503)

  return privateJson({
    schedules: schedules.data,
    proposalList: destination.data?.list_id ?? null,
    configuredList: actionConfiguration()?.list ?? null
  })
}

export async function POST(request: Request) {
  const ctx = await getMissionOwner(request)

  if (ctx.response) return ctx.response

  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
    return privateJson({ error: 'Request too large.' }, 413)
  }

  let parsedBody: unknown

  try {
    const raw = await request.text()

    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return privateJson({ error: 'Request too large.' }, 413)
    parsedBody = JSON.parse(raw)
  } catch {
    return privateJson({ error: 'Invalid setting.' }, 400)
  }

  const parsed = operationSchema.safeParse(parsedBody)

  if (!parsed.success) {
    return privateJson({ error: 'Choose a supported workflow, interval, and start time.' }, 400)
  }

  const input = parsed.data

  if (input.action === 'destination') {
    const config = actionConfiguration()

    if (!config || (input.enabled && !config.list)) {
      return privateJson({ error: 'Configure the control key and ClickUp list first.' }, 503)
    }

    const result = await ctx.db.rpc('mc_proposal_destination_save', {
      p_key: config.key,
      p_list: input.enabled ? config.list : null
    })

    return result.error
      ? privateJson({ error: 'The destination could not be saved.' }, 503)
      : privateJson({ saved: true })
  }

  const result = await ctx.db.rpc('mc_schedule_save', {
    p_template: input.template,
    p_days: input.days,
    p_next: input.nextAt,
    p_enabled: input.enabled
  })

  return result.error ? privateJson({ error: 'The schedule could not be saved.' }, 503) : privateJson({ saved: true })
}
