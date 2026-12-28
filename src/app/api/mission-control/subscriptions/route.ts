import { liveUsdPhp } from '@/lib/mission-control/fx'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import {
  parseRate,
  parseSubscriptions,
  subscriptionCommandSchema,
  toStoredSubscription
} from '@/lib/mission-control/subscriptions'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Subscriptions the owner pays for. When the tables aren't set up yet, `available` is false.

export async function GET(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response
    const [{ data, error }, live] = await Promise.all([ctx.db.rpc('mc_subscriptions_get'), liveUsdPhp()])
    const record = (data ?? {}) as { items?: unknown; usdRate?: unknown }
    const rateSet = !error && record.usdRate != null

    return privateJson({
      items: error ? [] : parseSubscriptions(record.items),

      // A rate the owner saved wins; otherwise today's reference rate, then the built-in fallback.
      usdRate: rateSet ? parseRate(record.usdRate) : (live?.rate ?? parseRate(null)),
      rateSet,
      liveRate: live?.rate ?? null,
      liveRateDay: live?.day ?? null,
      available: !error
    })
  } catch {
    return privateJson({ error: 'Subscriptions are unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await getMissionOwner(request)

    if (ctx.response) return ctx.response

    if (Number(request.headers.get('content-length')) > 2048) {
      return privateJson({ error: 'Request too large.' }, 413)
    }

    const raw = await request.text()

    if (Buffer.byteLength(raw, 'utf8') > 2048) return privateJson({ error: 'Request too large.' }, 413)
    let body: unknown

    try {
      body = JSON.parse(raw)
    } catch {
      return privateJson({ error: 'Invalid request.' }, 400)
    }

    const parsed = subscriptionCommandSchema.safeParse(body)

    if (!parsed.success)
      return privateJson({ error: 'Check the name, price, how often it bills and what it covers.' }, 400)

    const command = parsed.data

    if (command.action === 'delete') {
      const { error } = await ctx.db.rpc('mc_subscription_delete', { p_id: command.id })

      if (error?.code === 'P0002') return privateJson({ error: 'That subscription was not found.' }, 404)
      if (error) return privateJson({ error: 'Could not remove the subscription.' }, 503)

      return privateJson({ deleted: true })
    }

    if (command.action === 'rate') {
      const { error } = await ctx.db.rpc('mc_subscription_rate_set', { p_rate: command.usdRate })

      if (error) return privateJson({ error: 'Could not save the rate.' }, 503)

      return privateJson({ usdRate: command.usdRate })
    }

    const { data, error } = await ctx.db.rpc('mc_subscription_save', { p_item: toStoredSubscription(command.item) })

    if (error?.code === 'P0001') return privateJson({ error: 'You can keep up to 100 subscriptions.' }, 409)
    if (error?.code === '22023' || error?.code === '23514')
      return privateJson({ error: 'Check the fields and try again.' }, 400)
    if (error?.code === 'P0002') return privateJson({ error: 'That subscription was not found.' }, 404)
    if (error) return privateJson({ error: 'Subscriptions are not set up yet, or it could not be saved.' }, 503)

    return privateJson({ saved: data }, command.item.id ? 200 : 201)
  } catch {
    return privateJson({ error: 'Subscriptions are unavailable.' }, 503)
  }
}
