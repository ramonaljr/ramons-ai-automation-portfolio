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

const onFloor = (layout, p) => Math.abs(p.x) <= layout.width / 2 && Math.abs(p.z) <= layout.depth / 2

// Each desk with its chair takes about 1.6 by 2; nothing may stand inside one.
const inDesk = (layout, p) =>
  layout.desks.some(d => Math.abs(p.x - d.x) < 0.8 && p.z > d.z - 0.45 && p.z < d.z + 0.45)

test('the office gives every agent a desk, inside the floor, grouped by department', () => {
  const districts = [
    district('sales', ['working', 'idle', 'needs_you']),
    district('ops', ['blocked', 'queued']),
    district('finance', ['paused']),
    district('marketing', ['waiting_engine', 'working', 'working', 'working', 'working', 'idle'])
  ]

  const layout = officeLayout(districts)

  assert.equal(layout.desks.length, 12)
  assert.equal(layout.placements.length, 12)
  assert.equal(new Set(layout.desks.map(d => `${d.x},${d.z}`)).size, 12)
  for (const d of layout.desks) assert.ok(onFloor(layout, d), `${d.slug} desk off the floor`)

  // A department's desks sit next to each other: its team strips cover them all.
  assert.ok(layout.teams.filter(t => t.id.startsWith('marketing')).length >= 1)

  for (const team of layout.teams) {
    const mine = layout.desks.filter(d => d.roomIndex === team.roomIndex && Math.abs(d.z - 0.7 - team.z) < 0.01)

    for (const d of mine) assert.ok(Math.abs(d.x - team.x) <= team.w / 2)
  }

  const at = slug => layout.placements.find(p => p.slug === slug)

  assert.equal(at('sales-0').zone, 'desk')
  assert.equal(at('sales-0').pose, 'sit')
  assert.equal(at('finance-0').zone, 'desk')
  assert.equal(at('sales-1').zone, 'lounge')
  assert.equal(at('sales-2').zone, 'review')
  assert.equal(at('ops-0').zone, 'help')

  // Waiting on you: around the meeting table. Stuck: lined up in front of the help desk.
  const review = at('sales-2')

  assert.ok(Math.hypot(review.x - layout.review.x, review.z - layout.review.z) > 1.4)
  assert.ok(at('ops-0').z > layout.help.z)

  // Everyone stands on the floor, in front of the desks unless seated at one, and nobody shares a spot.
  for (const p of layout.placements) {
    assert.ok(onFloor(layout, p), `${p.slug} off the floor`)
    if (p.zone !== 'desk') assert.ok(p.z > layout.walkway, `${p.slug} is among the desks`)
  }

  assert.equal(new Set(layout.placements.map(p => `${p.x},${p.z}`)).size, layout.placements.length)
  assert.deepEqual(officeCounts(layout), { atDesk: 8, lounge: 2, yourDesk: 1, helpDesk: 1 })
})

test('the same data always draws the same office', () => {
  const districts = [district('sales', ['working', 'idle']), district('ops', ['needs_you'])]

  assert.deepEqual(officeLayout(districts), officeLayout(districts))
  assert.equal(officeLayout([]).placements.length, 0)
})

test('crowds at the counters and the lounge spread out and never stack', () => {
  const counter = { x: 0, z: 3 }
  const spots = Array.from({ length: 12 }, (_, i) => lineSpot(counter, i))

  assert.equal(new Set(spots.map(s => `${s.x},${s.z}`)).size, 12)
  for (const s of spots) assert.ok(s.z > counter.z)

  const busy = officeLayout([
    district('a', Array(10).fill('needs_you')),
    district('b', Array(7).fill('idle')),
    district('c', Array(6).fill('blocked'))
  ])

  assert.equal(new Set(busy.placements.map(p => `${p.x},${p.z}`)).size, busy.placements.length)
  for (const p of busy.placements) assert.ok(onFloor(busy, p), `${p.slug} off the floor`)
})

test('agents leave the desks by the aisles and never walk through a desk', () => {
  const districts = [district('a', Array(13).fill('working'))]
  const layout = officeLayout(districts)
  const backSeat = layout.placements[1]

  assert.ok(layout.desks[1].row === 0 && layout.desks.some(d => d.row === 2))

  const checkWalk = (from, route) => {
    const end = route.at(-1)
    let prev = from

    for (const p of route) {
      for (let k = 1; k < 20; k++) {
        const s = { x: prev.x + ((p.x - prev.x) * k) / 20, z: prev.z + ((p.z - prev.z) * k) / 20 }
        const own = Math.hypot(s.x - from.x, s.z - from.z) < 0.9 || Math.hypot(s.x - end.x, s.z - end.z) < 0.9

        // Stepping back from one's own chair is fine; crossing another desk is not.
        if (!own) assert.ok(!inDesk(layout, s), `walk crosses a desk at ${s.x.toFixed(2)},${s.z.toFixed(2)}`)
      }

      prev = p
    }
  }

  const out = officeRoute(layout, backSeat, layout.review)

  assert.deepEqual(out.at(-1), layout.review)
  checkWalk(backSeat, out)

  const back = officeRoute(layout, layout.review, { x: backSeat.x, z: backSeat.z })

  assert.deepEqual(back.at(-1), { x: backSeat.x, z: backSeat.z })
  checkWalk(layout.review, back)

  // Moves between spots in front of the desks are direct, and the front row walks straight out.
  assert.equal(officeRoute(layout, layout.review, layout.help).length, 1)
  const frontSeat = layout.placements.find((p, i) => layout.desks[i].row === 2)

  assert.ok(officeRoute(layout, frontSeat, layout.review).length <= 2)
})
