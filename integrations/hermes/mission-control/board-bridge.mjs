import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const route = /^\/api\/plugins\/kanban\/(board|tasks\/t_[a-zA-Z0-9_-]{1,64})$/
const digest = value => createHash('sha256').update(value).digest()

export function createBoardBridge({ upstream, token, dashboardToken, boardSlug, fetcher = fetch }) {
  const base = new URL(upstream)

  if (
    base.protocol !== 'http:' ||
    !['127.0.0.1', '[::1]'].includes(base.hostname) ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    base.username ||
    base.password
  ) {
    throw new Error('The Hermes board upstream must be a loopback HTTP origin')
  }

  if (
    !/^[a-f0-9]{64}$/.test(token ?? '') ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(boardSlug ?? '') ||
    boardSlug === 'default'
  ) {
    throw new Error('A dedicated board and a random hex bridge credential are required')
  }

  // The gated Hermes Dashboard accepts its deployment session token in this header. It is a
  // separate secret from the bridge credential, so the site's key never opens the dashboard.
  if (!/^[a-f0-9]{64}$/.test(dashboardToken ?? '') || dashboardToken === token) {
    throw new Error('A separate random hex dashboard session token is required')
  }

  const secret = digest(`Bearer ${token}`)

  return createServer(async (request, response) => {
    const headers = { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json' }
    const reject = status => response.writeHead(status, headers).end('{}')

    if (!timingSafeEqual(digest(request.headers.authorization ?? ''), secret)) return reject(401)
    let target

    try {
      target = new URL(request.url ?? '/', 'http://localhost')
    } catch {
      return reject(404)
    }

    if (
      request.method !== 'GET' ||
      !route.test(target.pathname) ||
      target.origin !== 'http://localhost' ||
      target.searchParams.size !== 1 ||
      target.searchParams.get('board') !== boardSlug
    ) {
      return reject(404)
    }

    try {
      // Construct the target from the validated path. The bridge key is never
      // forwarded; only the dashboard's own session token goes to the loopback upstream.
      const destination = new URL(target.pathname, base)

      destination.searchParams.set('board', boardSlug)

      const upstreamResponse = await fetcher(destination, {
        headers: { Accept: 'application/json', 'X-Hermes-Session-Token': dashboardToken },
        redirect: 'error',
        signal: AbortSignal.timeout(4_000)
      })

      if (!upstreamResponse.ok || !upstreamResponse.body) return reject(502)
      const reader = upstreamResponse.body.getReader()
      const limit = target.pathname.endsWith('/board') ? 2_000_000 : 256_000
      const chunks = []
      let length = 0

      try {
        while (true) {
          const { value, done } = await reader.read()

          if (done) break

          length += value.byteLength
          if (length > limit) return reject(502)
          chunks.push(value)
        }
      } finally {
        await reader.cancel().catch(() => {})
      }

      response.writeHead(200, headers).end(Buffer.concat(chunks, length))
    } catch {
      reject(502)
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.MISSION_CONTROL_HERMES_BOARD_BRIDGE_PORT ?? 9120)

    // Loopback by default. A reverse proxy on a private container network may need the
    // bridge on that network's interface; the bridge enforces its own bearer either way.
    const host = process.env.MISSION_CONTROL_HERMES_BOARD_BRIDGE_HOST ?? '127.0.0.1'

    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid bridge port')
    if (!['127.0.0.1', '::1', '0.0.0.0'].includes(host)) throw new Error('Invalid bridge host')

    createBoardBridge({
      upstream: process.env.MISSION_CONTROL_HERMES_BOARD_UPSTREAM ?? 'http://127.0.0.1:9119',
      token: process.env.HERMES_DASHBOARD_SESSION_TOKEN,
      dashboardToken: process.env.MISSION_CONTROL_HERMES_DASHBOARD_TOKEN,
      boardSlug: process.env.HERMES_KANBAN_BOARD
    }).listen(port, host, () =>
      console.log(`Mission Control read-only Hermes board bridge is listening on ${host}:${port}.`)
    )
  } catch {
    console.error('Mission Control Hermes board bridge configuration is invalid.')
    process.exitCode = 1
  }
}
