import { runFingerprint } from '@/lib/mission-control/engine'
import { EngineError, readRun } from '@/lib/mission-control/hermes-engine'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Streams one Hub run as server-sent events. Hermes writes progress into the mission record through
// the worker, so this reads that record every 2 seconds and sends only what changed. Each response
// lasts up to 25 seconds; the page reconnects with the last event id until the run is done.

const POLL_MS = 2_000
const WINDOW_MS = 25_000
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Mission event ids are bigint identities, sent as text.
const eventId = /^\d{1,19}$/

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const url = new URL(request.url)
  const runId = url.searchParams.get('run') ?? ''
  const after = url.searchParams.get('after')

  if (!uuid.test(runId) || (after !== null && !eventId.test(after))) {
    return privateJson({ error: 'A run id is required.' }, 400)
  }

  try {
    await readRun(access.db, runId)
  } catch (error) {
    if (error instanceof EngineError) return privateJson({ error: error.message }, error.status)

    return privateJson({ error: 'The Hub is unavailable.' }, 503)
  }

  const encoder = new TextEncoder()
  const db = access.db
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
      let cursor = after
      let last = ''
      let finished = false

      try {
        while (!stopped && !request.signal.aborted && Date.now() - started < WINDOW_MS) {
          const run = await readRun(db, runId, cursor)
          const fingerprint = runFingerprint(run)

          if (fingerprint !== last || run.events.length > 0) {
            send('run', run)
            last = fingerprint
            cursor = run.events.at(-1)?.id ?? cursor
          }

          if (run.done) {
            send('end', { done: true })
            finished = true
            break
          }

          await sleep(POLL_MS)
        }

        if (!finished && !stopped && !request.signal.aborted) send('end', { done: false, after: cursor })
      } catch {
        send('error', { error: 'The run could not be read.' })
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
