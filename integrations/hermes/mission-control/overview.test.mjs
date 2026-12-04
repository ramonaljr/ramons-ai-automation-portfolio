import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import ts from 'typescript'

const source = await readFile(new URL('../../../src/lib/mission-control/hermes.ts', import.meta.url), 'utf8')

const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
})

const { readHermesOverview, normalizeBoard } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`
)

test('retains valid native columns when unknown or malformed rows are present', () => {
  const outcome = normalizeBoard({
    columns: [
      {
        name: 'running',
        tasks: [
          { id: 't_running', title: 'Work', status: 'running', created_at: 1e30 },
          { id: 'invalid', title: 'Broken', status: 'running' }
        ]
      },
      { name: 'scheduled', tasks: [{ id: 't_scheduled', title: 'Future', status: 'scheduled' }] },
      { name: 'unknown', tasks: [] }
    ]
  })

  assert.equal(outcome.partial, true)
  assert.deepEqual(
    outcome.tasks.map(({ id }) => id),
    ['t_running', 't_scheduled']
  )
  assert.equal(outcome.tasks[0].createdAt, undefined)
})

test('separates live board observations from partial detail history and unknown agents', async t => {
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.searchParams.get('board'), 'fixture')

    if (url.pathname.endsWith('/board')) {
      return Response.json({
        assignees: ['nash', 'miku'],
        columns: [
          { name: 'running', tasks: [{ id: 't_work', title: 'Work', status: 'running', assignee: 'nash' }] },
          { name: 'done', tasks: [{ id: 't_done', title: 'History', status: 'done', assignee: 'miku' }] }
        ]
      })
    }

    if (url.pathname.endsWith('/t_work'))
      return Response.json({
        task: { id: 't_work' },
        links: { parents: ['t_done', 't_other'] },
        events: [{ id: 1, task_id: 't_work', created_at: 1760000400, kind: 'claimed', payload: 'private' }]
      })

    return Response.json({}, { status: 403 })
  })

  const overview = await readHermesOverview({
    baseUrl: 'https://private.example',
    boardSlug: 'fixture',
    boardName: 'Fixture',
    token: 'fixture'
  })

  assert.equal(overview.telemetry.board, 'live')
  assert.equal(overview.telemetry.taskHistory, 'partial')
  assert.deepEqual(overview.telemetry.detailCoverage, { requested: 2, received: 1 })
  assert.deepEqual(overview.tasks.find(({ id }) => id === 't_work').parents, ['t_done'])
  assert.equal(overview.events[0].summary, 'Work started')
  assert.equal('payload' in overview.events[0], false)
  assert.equal(overview.telemetry.agents.find(({ profile }) => profile === 'nash').status, 'working')
  assert.equal(overview.telemetry.agents.find(({ profile }) => profile === 'miku').status, 'idle')
  assert.equal(overview.telemetry.agents.find(({ profile }) => profile === 'qa').status, 'unknown')
})
