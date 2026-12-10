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

const { buildCity, agentState, spotPosition, districtId } = load('bot-city.ts', {
  './agents': {
    approvedTools: [
      { id: 'crm_lookup', label: 'CRM lookup' },
      { id: 'web_fetch', label: 'Web fetch' }
    ]
  }
})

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

const agent = (slug, department, over = {}) => ({
  id: `00000000-0000-4000-8000-${slug
    .padEnd(12, '0')
    .slice(0, 12)
    .replace(/[^0-9a-f]/g, 'a')}`,
  slug,
  kind: 'specialist',
  displayName: slug.toUpperCase(),
  department,
  hermesProfile: `mc-${slug}`,
  toolPolicy: 'read_only_tools',
  allowApiFallback: false,
  status: 'active',
  modelTier: 'reasoning',
  toolAllowlist: ['crm_lookup'],
  dailyTokenBudget: null,
  dailyCostBudgetUsd: null,
  maxConcurrent: 2,
  configVersion: 1,
  instructionVersion: null,
  checkResult: null,
  lastEvent: null,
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

test('an agent stands where its most urgent step puts it', () => {
  assert.equal(agentState('active', null, true), 'idle')
  assert.equal(agentState('paused', null, true), 'paused')
  assert.equal(agentState('active', { status: 'in_progress' }, true), 'working')
  assert.equal(agentState('active', { status: 'in_progress' }, false), 'waiting_engine')
  assert.equal(agentState('active', { status: 'submitted' }, false), 'needs_you')
  assert.equal(agentState('paused', { status: 'blocked' }, true), 'blocked')
})

test('Bot City groups agents into department districts with jobs, skills and Approve targets', () => {
  const roster = [
    agent('sales', 'Sales & Revenue Ops', { toolAllowlist: ['crm_lookup', 'web_fetch'] }),
    agent('qa', 'Quality Assurance'),
    agent('ops', 'Operations'),
    agent('old', 'Operations', { status: 'retired' }),
    agent('new', 'Operations', { status: 'draft' })
  ]

  const missions = [
    mission('m1', [
      step('a', 'sales', 'submitted', { executionMode: 'external_receipt' }),
      step('b', 'qa', 'in_progress')
    ]),
    mission('m2', [step('c', 'ops', 'submitted')], { lifecycle: 'canceled' })
  ]

  const city = buildCity({ roster, missions, engineOnline: true })

  assert.deepEqual(
    city.map(d => d.id),
    ['sales-revenue-ops', 'quality-assurance', 'operations']
  )

  const sales = city[0].agents[0]

  assert.equal(sales.state, 'needs_you')
  assert.equal(sales.spot, 'gate')
  assert.deepEqual(sales.skills, ['CRM lookup', 'Web fetch'])
  assert.equal(sales.maxAtOnce, 2)
  assert.equal(sales.step.assignmentId, 'a')
  assert.equal(sales.step.canReturn, false)
  assert.match(sales.bubble, /Ready for your review/)

  assert.equal(city[1].agents[0].state, 'working')
  assert.equal(city[2].agents.length, 1)
  assert.equal(city[2].agents[0].state, 'idle')
  assert.equal(city[2].agents[0].step, null)
})

test('spots spread agents apart and stay on the map', () => {
  const seen = new Set()

  for (let i = 0; i < 5; i += 1) {
    const at = spotPosition('workshop', i)

    seen.add(`${at.x},${at.y}`)
    assert.ok(at.x >= 6 && at.x <= 94 && at.y >= 14 && at.y <= 90)
  }

  assert.equal(seen.size, 5)
  assert.equal(districtId('Sales & Revenue Ops'), 'sales-revenue-ops')
  assert.equal(districtId('***'), 'general')
})
