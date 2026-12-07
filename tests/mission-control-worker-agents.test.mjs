import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadTs(relativePath) {
  const fileUrl = new URL(relativePath, import.meta.url)
  const source = readFileSync(fileUrl, 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  const localRequire = specifier => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      return loadTs(new URL(specifier + '.ts', fileUrl).href)
    }

    return require(specifier)
  }

  new Function('require', 'exports', javascript)(localRequire, moduleExports)

  return moduleExports
}

const { parseWorkerAgentsOverview, workerRouteSchema, triggerSummary, templateLabel } = loadTs(
  '../src/lib/mission-control/worker-agents.ts'
)

const id = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const other = '1c45cf8a-e754-4e40-a8ae-05ff2f013928'

test('the overview keeps only well-formed worker agents, counts and triggers', () => {
  const overview = parseWorkerAgentsOverview({
    ownerMemory: { active: 3, proposed: 1 },
    agents: [
      {
        id,
        slug: 'miku',
        displayName: 'Miku',
        status: 'active',
        inboxOpen: 4,
        schedules: [
          { template: 'founder_brief', cadenceDays: 1, enabled: true },
          { template: 'weekly_review', cadenceDays: 3, enabled: true },
          { template: 'Bad Template', cadenceDays: 7, enabled: true }
        ],
        eventSources: [
          { id: other, source: 'crm' },
          { id: 'nope', source: 'crm' },
          { id: other, source: 'CRM!' }
        ]
      },
      { id: 'not-a-uuid', slug: 'x', displayName: 'X' },
      'junk'
    ]
  })

  assert.equal(overview.agents.length, 1)
  assert.deepEqual(overview.ownerMemory, { active: 3, proposed: 1 })
  assert.equal(overview.agents[0].inboxOpen, 4)
  assert.deepEqual(overview.agents[0].schedules, [{ template: 'founder_brief', cadenceDays: 1, enabled: true }])
  assert.deepEqual(overview.agents[0].eventSources, [{ id: other, source: 'crm' }])
})

test('malformed overviews become empty ones and negative counts become zero', () => {
  for (const value of [null, undefined, 'x', 3, [], {}]) {
    const overview = parseWorkerAgentsOverview(value)

    assert.deepEqual(overview.agents, [])
    assert.deepEqual(overview.ownerMemory, { active: 0, proposed: 0 })
  }

  const odd = parseWorkerAgentsOverview({
    ownerMemory: { active: -2, proposed: 1.5 },
    agents: [{ id, slug: 'nash', displayName: 'Nash', inboxOpen: -1 }]
  })

  assert.deepEqual(odd.ownerMemory, { active: 0, proposed: 0 })
  assert.equal(odd.agents[0].inboxOpen, 0)
  assert.deepEqual(odd.agents[0].schedules, [])
})

test('routing commands name a schedule or a credential and a worker target or null', () => {
  assert.equal(workerRouteSchema.safeParse({ kind: 'schedule', template: 'founder_brief', agentId: id }).success, true)
  assert.equal(
    workerRouteSchema.safeParse({ kind: 'schedule', template: 'founder_brief', agentId: null }).success,
    true
  )
  assert.equal(workerRouteSchema.safeParse({ kind: 'event_source', credentialId: other, agentId: id }).success, true)

  for (const bad of [
    {},
    { kind: 'schedule', template: 'founder_brief' },
    { kind: 'schedule', template: 'Founder Brief', agentId: id },
    { kind: 'schedule', template: 'founder_brief', agentId: 'nash' },
    { kind: 'event_source', credentialId: 'x', agentId: id },
    { kind: 'event_source', agentId: id },
    { kind: 'memory', agentId: id }
  ]) {
    assert.equal(workerRouteSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
})

test('trigger summaries read as plain language', () => {
  assert.equal(templateLabel('weekly_review'), 'Weekly review')

  const [agent] = parseWorkerAgentsOverview({
    agents: [
      {
        id,
        slug: 'nash',
        displayName: 'Nash',
        schedules: [
          { template: 'weekly_review', cadenceDays: 7, enabled: true },
          { template: 'founder_brief', cadenceDays: 1, enabled: false }
        ],
        eventSources: [{ id: other, source: 'crm' }]
      }
    ]
  }).agents

  assert.deepEqual(triggerSummary(agent), ['Weekly review · weekly', 'Founder brief · daily (off)', 'crm events'])
  assert.deepEqual(triggerSummary({ ...agent, schedules: [], eventSources: [] }), [])
})
