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

  const read = async (): Promise<string | null> => {
    const [missions, actions] = await Promise.all([
      db.rpc('mc_missions_snapshot'),
      db.from('mc_actions').select('id,status,updated_at').eq('owner', owner)
    ])

    if (missions.error || actions.error) return null
    const list = ((missions.data as { missions?: Mission[] } | null)?.missions ?? []) as Mission[]

    return createHash('sha256')
      .update(liveSignature(list, (actions.data ?? []) as PulseAction[]))
      .digest('hex')
      .slice(0, 16)
  }

  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) =>
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))

      const started = Date.now()
      let last = known

      try {
        while (!request.signal.aborted && Date.now() - started < WINDOW_MS) {
          const signature = await read()

          if (!signature) {
            send('error', { error: 'Live updates are unavailable.' })
            break
          }

          if (last === null) send('ready', { signature })
          else if (signature !== last) send('change', { signature })
          last = signature

          await new Promise(resolve => setTimeout(resolve, POLL_MS))
        }

        if (!request.signal.aborted) send('end', { signature: last })
      } catch {
        send('error', { error: 'Live updates are unavailable.' })
      } finally {
        controller.close()
      }
    }
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    }
  })
}
