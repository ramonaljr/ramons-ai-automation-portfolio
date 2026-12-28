import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function load(file, stubs = {}) {
  const source = readFileSync(new URL(`../src/lib/mission-control/${file}`, import.meta.url), 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const exports = {}

  new Function('exports', 'require', outputText)(exports, id => stubs[id] ?? require(id))

  return exports
}

const { buildPulse, liveSignature } = load('pulse.ts')

const step = (id, assignee, status, over = {}) => ({
  id,
  key: id,
  department: 'Sales',
  assignee,
  title: `Step ${id}`,
  instructions: '',
  executionMode: 'worker',
  status,
  version: 1,
  dependsOn: [],
  dueAt: null,
  artifact: null,
  handoffTo: [],
  ...over
})

const mission = (id, assignments, over = {}) => ({
  id,
  engagementId: null,
  template: 'custom_mission',
  title: `Mission ${id}`,
  objective: '',
  definitionOfDone: '',
  sourceContext: null,
  priority: 'normal',
  status: 'in_progress',
  lifecycle: 'active',
  version: 1,
  dueAt: null,
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
  assignments,
  audit: [],
  ...over
})

test('the pulse counts every number from the same data', () => {
  const now = new Date('2026-12-10T10:00:00')

  const missions = [
    mission('m1', [step('a', 'sales', 'submitted'), step('b', 'qa', 'in_progress'), step('c', 'qa', 'accepted')], {
      audit: [
        {
          id: 'e1',
          assignmentId: 'b',
          action: 'hermes_leased',
          actor: 'x',
          note: null,
          artifact: null,
          createdAt: '2026-12-10T09:00:00'
        }
      ]
    }),
    mission('m2', [step('d', 'ops', 'submitted'), step('e', 'ops', 'blocked')], { lifecycle: 'paused' }),
    mission('m3', [step('f', 'ops', 'accepted')], { status: 'completed' })
  ]

  const actions = [
    { id: '1', status: 'pending', expires_at: '2026-12-11T00:00:00Z' },
    { id: '2', status: 'pending', expires_at: '2026-12-09T00:00:00Z' },
    { id: '3', status: 'pending' },
    { id: '4', status: 'approved', expires_at: '2026-12-11T00:00:00Z' }
  ]

  const pulse = buildPulse(missions, actions, now)

  assert.equal(pulse.openMissions, 2)
  assert.deepEqual(pulse.steps, { total: 6, accepted: 2, submitted: 2, blocked: 1, working: 1 })
  assert.deepEqual(pulse.active, { review: 1, blocked: 0, working: 1, queued: 0 })
  assert.equal(pulse.approvals, 1)
  assert.equal(pulse.decisions, 2)
  assert.equal(pulse.agentsAtWork, 1)
  assert.equal(pulse.runsToday, 1)
})

test('the live signature changes only when something on the dashboard changes', () => {
  const missions = [mission('m1', [step('a', 'sales', 'ready')])]
  const base = liveSignature(missions, [{ id: '1', status: 'pending', updated_at: 't1' }])

  assert.equal(base, liveSignature([...missions], [{ id: '1', status: 'pending', updated_at: 't1' }]))
  assert.notEqual(
    base,
    liveSignature(
      [mission('m1', [step('a', 'sales', 'in_progress')])],
      [{ id: '1', status: 'pending', updated_at: 't1' }]
    )
  )
  assert.notEqual(base, liveSignature(missions, [{ id: '1', status: 'approved', updated_at: 't2' }]))
})
