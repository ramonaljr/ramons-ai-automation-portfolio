import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { actionConfiguration } from '@/lib/mission-control/actions'

export const dynamic = 'force-dynamic'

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

  if (Number(request.headers.get('content-length') ?? 0) > 16384) {
    return privateJson({ error: 'Request too large.' }, 413)
  }

  let input: Record<string, unknown> | null = null

  try {
    const raw = await request.text()

    if (Buffer.byteLength(raw, 'utf8') > 16384) return privateJson({ error: 'Request too large.' }, 413)
    const parsed = JSON.parse(raw)

    input = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return privateJson({ error: 'Invalid setting.' }, 400)
  }

  if (typeof input?.enabled !== 'boolean') return privateJson({ error: 'Invalid setting.' }, 400)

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

  if (
    input.action !== 'schedule' ||
    ![
      'founder_brief',
      'weekly_review',
      'lead_review',
      'milestone_billing',
      'renewal_review',
      'outbound_prospecting',
      'content_campaign',
      'ops_audit'
    ].includes(String(input.template ?? '')) ||
    ![1, 7, 30].includes(Number(input.days)) ||
    typeof input.nextAt !== 'string' ||
    !Number.isFinite(Date.parse(input.nextAt))
  )
    return privateJson({ error: 'Choose a supported workflow, interval, and start time.' }, 400)

  const result = await ctx.db.rpc('mc_schedule_save', {
    p_template: input.template,
    p_days: input.days,
    p_next: input.nextAt,
    p_enabled: input.enabled
  })

  return result.error ? privateJson({ error: 'The schedule could not be saved.' }, 503) : privateJson({ saved: true })
}
