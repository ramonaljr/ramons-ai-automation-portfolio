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

const { officeLayout, officeRoute, officeCounts, lineSpot } = load('bot-office.ts')

const cityAgent = (slug, state) => ({
  slug,
  name: slug,
  job: 'Dept',
  engine: 'Hermes',
  skills: [],
  maxAtOnce: 1,
  state,
  spot: 'home',
  bubble: '',
  step: null,
  openSteps: 0
})

const district = (id, states) => ({
  id,
  name: id,
  engine: 'Hermes',
  agents: states.map((state, i) => cityAgent(`${id}-${i}`, state))
})

const insideRoom = (room, p) => Math.abs(p.x - room.x) <= room.w / 2 && Math.abs(p.z - room.z) <= room.d / 2

test('the office gives every department a room and every agent a desk', () => {
  const districts = [
    district('sales', ['working', 'idle', 'needs_you']),
    district('ops', ['blocked', 'queued']),
    district('finance', ['paused']),
    district('marketing', ['waiting_engine', 'working', 'working', 'working', 'working', 'working', 'working', 'idle'])
  ]

  const layout = officeLayout(districts)

  assert.equal(layout.rooms.length, 4)
  assert.equal(layout.placements.length, 14)

  // Rooms never overlap and all sit behind the hall.
  for (const a of layout.rooms) {
    assert.ok(a.z + a.d / 2 < layout.hall.z - layout.hall.d / 2)

    for (const b of layout.rooms) {
      if (a === b) continue
      const apart = Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2

      assert.ok(apart, `${a.id} overlaps ${b.id}`)
    }

    // Desks stay inside their room and don't share a spot.
    const spots = new Set(a.desks.map(d => `${d.x},${d.z}`))

    assert.equal(spots.size, a.desks.length)
    for (const desk of a.desks) assert.ok(insideRoom(a, desk), `${desk.slug} desk outside ${a.id}`)
  }

  const at = slug => layout.placements.find(p => p.slug === slug)

  assert.equal(at('sales-0').pose, 'sit')
  assert.equal(at('sales-1').pose, 'lounge')
  assert.ok(insideRoom(layout.rooms[0], at('sales-1')))
  assert.equal(at('finance-0').pose, 'sit')

  // Waiting on you: in the hall by your desk. Stuck: by the help desk.
  assert.equal(at('sales-2').pose, 'stand')
  assert.ok(Math.abs(at('sales-2').x - layout.review.x) < 3 && at('sales-2').z > layout.review.z)
  assert.ok(Math.abs(at('ops-0').x - layout.help.x) < 3 && at('ops-0').z > layout.help.z)

  // No two agents stand on the same spot.
  const taken = new Set(layout.placements.map(p => `${p.x},${p.z}`))

  assert.equal(taken.size, layout.placements.length)
  assert.deepEqual(officeCounts(layout), { atDesk: 10, lounge: 2, yourDesk: 1, helpDesk: 1 })
})

test('the same data always draws the same office', () => {
  const districts = [district('sales', ['working', 'idle']), district('ops', ['needs_you'])]

  assert.deepEqual(officeLayout(districts), officeLayout(districts))
  assert.equal(officeLayout([]).placements.length, 0)
})

test('lines at a counter spread out and never stack', () => {
  const counter = { x: 0, z: 3 }
  const spots = Array.from({ length: 12 }, (_, i) => lineSpot(counter, i))

  assert.equal(new Set(spots.map(s => `${s.x},${s.z}`)).size, 12)
  for (const s of spots) assert.ok(s.z > counter.z)
})

test('agents walk out of their room through the front and down an aisle', () => {
  const districts = ['a', 'b', 'c', 'd', 'e'].map(id => district(id, ['working']))
  const layout = officeLayout(districts)
  const back = layout.rooms[3]

  assert.equal(back.row, 1)
  const desk = layout.placements[3]
  const route = officeRoute(layout, 3, desk, layout.review)

  assert.deepEqual(route.at(-1), layout.review)
  assert.ok(route.length >= 4)

  // Every waypoint before the hall stays out of the other rooms.
  for (const p of route.slice(0, -1)) {
    for (const room of layout.rooms) {
      if (room === back) continue
      assert.ok(!insideRoom(room, p), `waypoint ${p.x},${p.z} cuts through ${room.id}`)
    }
  }

  // The way back in ends at the desk, and moves inside one room are direct.
  const home = officeRoute(layout, 3, layout.review, { x: desk.x, z: desk.z })

  assert.deepEqual(home.at(-1), { x: desk.x, z: desk.z })
  assert.ok(home.length >= 4)
  assert.equal(officeRoute(layout, 3, desk, back.lounge[0]).length, 1)

  // Front-row rooms open straight onto the hall.
  const front = officeRoute(layout, 0, layout.placements[0], layout.review)

  assert.ok(front.length <= 3)
})
