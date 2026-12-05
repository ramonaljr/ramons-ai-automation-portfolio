import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createBoardBridge } from './board-bridge.mjs'

const token = 'a'.repeat(64)
const dashboardToken = 'b'.repeat(64)

function fixture(fetcher = async () => Response.json({ columns: [] })) {
  const bridge = createBoardBridge({
    upstream: 'http://127.0.0.1:9119',
    token,
    dashboardToken,
    boardSlug: 'ramon-mission-control',
    fetcher
  })

  return (url, { method = 'GET', authorization = `Bearer ${token}` } = {}) =>
    new Promise((resolve, reject) => {
      let status
      let headers

      if (
        !bridge.emit(
          'request',
          { method, url, headers: { authorization } },
          {
            writeHead(code, responseHeaders) {
              status = code
              headers = responseHeaders

              return this
            },
            end(body) {
              resolve({ status, headers, body: body.toString() })
            }
          }
        )
      )
        reject(new Error('Bridge did not register its HTTP handler'))
    })
}

test('reads the dedicated board with the dashboard token, never the bridge credential', async () => {
  const send = fixture(async (url, options) => {
    assert.equal(url.href, 'http://127.0.0.1:9119/api/plugins/kanban/board?board=ramon-mission-control')
    assert.deepEqual(options.headers, { Accept: 'application/json', 'X-Hermes-Session-Token': dashboardToken })
    assert.equal(options.redirect, 'error')

    return Response.json({ columns: [{ name: 'ready', tasks: [] }] })
  })

  const result = await send('/api/plugins/kanban/board?board=ramon-mission-control')

  assert.equal(result.status, 200)
  assert.equal(result.headers['Cache-Control'], 'private, no-store')
  assert.deepEqual(JSON.parse(result.body).columns, [{ name: 'ready', tasks: [] }])
})

test('rejects missing credentials, other boards, duplicate query parameters, and writes', async () => {
  const send = fixture(async () => assert.fail('Unauthorized request reached upstream'))

  assert.equal((await send('/api/plugins/kanban/board?board=ramon-mission-control', { authorization: '' })).status, 401)
  assert.equal((await send('/api/plugins/kanban/board?board=default')).status, 404)
  assert.equal((await send('/api/plugins/kanban/board?board=ramon-mission-control&board=default')).status, 404)
  assert.equal(
    (await send('/api/plugins/kanban/tasks/t_fixture?board=ramon-mission-control', { method: 'POST' })).status,
    404
  )
  assert.equal((await send('/api/plugins/kanban/runs?board=ramon-mission-control')).status, 404)
})

test('rejects oversized native task detail', async () => {
  const send = fixture(async () => Response.json({ comment: 'x'.repeat(256_001) }))

  assert.equal((await send('/api/plugins/kanban/tasks/t_fixture?board=ramon-mission-control')).status, 502)
})

test('refuses to start without a separate dashboard token', () => {
  const base = { upstream: 'http://127.0.0.1:9119', token, boardSlug: 'ramon-mission-control' }

  assert.throws(() => createBoardBridge(base), /dashboard session token/)
  assert.throws(() => createBoardBridge({ ...base, dashboardToken: token }), /dashboard session token/)
  assert.throws(() => createBoardBridge({ ...base, dashboardToken: 'short' }), /dashboard session token/)
})
