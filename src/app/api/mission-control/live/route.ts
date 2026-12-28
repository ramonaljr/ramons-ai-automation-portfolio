import { createHash } from 'node:crypto'

import type { Mission } from '@/lib/mission-control/missions'
import { getMissionOwner } from '@/lib/mission-control/owner'
import { liveSignature, type PulseAction } from '@/lib/mission-control/pulse'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Pushes a "change" event to the page whenever a mission, a step or a connector approval changes,
// so the Board, Bot City and every count update without the page asking on a timer. The server reads
// the records every 3 seconds for up to 25 seconds; the page reconnects with the last signature.

const POLL_MS = 3_000
const WINDOW_MS = 25_000
const signaturePattern = /^[0-9a-f]{16}$/

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const since = new URL(request.url).searchParams.get('since')
  const known = since && signaturePattern.test(since) ? since : null
  const { db, owner } = access

  const watermark = async (
    query: PromiseLike<{ data: Record<string, unknown>[] | null; count: number | null; error: { code?: string } | null }>
  ): Promise<string> => {
    try {
      const { data, count, error } = await query

      // Gracefully skip if always-on tables/migrations are not applied yet.
      if (error) return ''

      const rows = (data ?? [])
        .map(row => Object.values(row).map(v => (v === null || v === undefined ? '' : String(v))).join(','))
        .join(';')

      return `${count ?? 0}:${rows}`
    } catch {
      return ''
    }
  }

  const read = async (): Promise<string | null> => {
    const [missions, actions, inbox, timers, requests, outbox, rules] = await Promise.all([
      db.rpc('mc_missions_snapshot'),
      db.from('mc_actions').select('id,status,updated_at').eq('owner', owner),
      watermark(
        db
          .from('mc_inbox')
          .select('id,status,attempts,done_at', { count: 'exact' })
          .eq('owner', owner)
          .order('received_at', { ascending: false })
          .limit(200)
      ),
      watermark(
        db
          .from('mc_timers')
          .select('id,status,updated_at', { count: 'exact' })
          .eq('owner', owner)
          .order('updated_at', { ascending: false })
          .limit(50)
      ),
      watermark(
        db
          .from('mc_owner_requests')
          .select('id,status,answered_at,created_at', { count: 'exact' })
          .eq('owner', owner)
          .order('created_at', { ascending: false })
          .limit(50)
      ),
      watermark(
        db
          .from('mc_outbox')
          .select('id,status,attempts,sent_at,created_at', { count: 'exact' })
          .eq('owner', owner)
          .order('created_at', { ascending: false })
          .limit(50)
      ),
      watermark(
        db
          .from('mc_owner_rules')
          .select('id,position,enabled,updated_at', { count: 'exact' })
          .eq('owner', owner)
          .order('updated_at', { ascending: false })
          .limit(50)
      )
    ])

    if (missions.error || actions.error) return null
    const list = ((missions.data as { missions?: Mission[] } | null)?.missions ?? []) as Mission[]
    const base = liveSignature(list, (actions.data ?? []) as PulseAction[])

    return createHash('sha256')
      .update(`${base}#${inbox}#${timers}#${requests}#${outbox}#${rules}`)
      .digest('hex')
      .slice(0, 16)
  }

  const encoder = new TextEncoder()
  let stopped = false
  let controllerClosed = false
  let wakeTimer: ReturnType<typeof setTimeout> | null = null
  let wakeResolve: (() => void) | null = null

  const stopSleep = () => {
    if (wakeTimer) {
      clearTimeout(wakeTimer)
      wakeTimer = null
    }

    if (wakeResolve) {
      const resolve = wakeResolve

      wakeResolve = null
      resolve()
    }
  }

  const onAbort = () => {
    stopped = true
    stopSleep()
  }

  request.signal.addEventListener('abort', onAbort, { once: true })

  const sleep = (ms: number) =>
    new Promise<void>(resolve => {
      if (stopped || request.signal.aborted) {
        resolve()

        return
      }

      wakeResolve = resolve
      wakeTimer = setTimeout(() => {
        wakeTimer = null
        wakeResolve = null
        resolve()
      }, ms)
    })

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (stopped || controllerClosed || request.signal.aborted) return

        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          controllerClosed = true
        }
      }

      const safeClose = () => {
        if (controllerClosed) return
        controllerClosed = true

        try {
          controller.close()
        } catch {
          // Controller already closed or errored.
        }
      }

      const started = Date.now()
      let last = known

      try {
        while (!stopped && !request.signal.aborted && Date.now() - started < WINDOW_MS) {
          const signature = await read()

          if (!signature) {
            send('error', { error: 'Live updates are unavailable.' })
            break
          }

          if (last === null) send('ready', { signature })
          else if (signature !== last) send('change', { signature })
          last = signature

          await sleep(POLL_MS)
        }

        if (!stopped && !request.signal.aborted) send('end', { signature: last })
      } catch {
        send('error', { error: 'Live updates are unavailable.' })
      } finally {
        request.signal.removeEventListener('abort', onAbort)
        stopSleep()
        safeClose()
      }
    },
    cancel() {
      stopped = true
      controllerClosed = true
      request.signal.removeEventListener('abort', onAbort)
      stopSleep()
    }
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    }
  })
}
