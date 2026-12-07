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

const { agentTransitionSchema, agentActionTarget, availableAgentActions, buildRosterTable, parseAgentRoster } = loadTs(
  '../src/lib/mission-control/agents.ts'
)

const id = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'

function row(overrides) {
  return {
    id,
    slug: 'qa',
    kind: 'specialist',
    displayName: 'QA',
    department: 'Quality Assurance',
    hermesProfile: 'mc-qa',
    status: 'active',
    ...overrides
  }
}

test('transition commands accept only pause, resume and retire for a real agent id', () => {
  for (const action of ['pause', 'resume', 'retire']) {
    assert.equal(agentTransitionSchema.safeParse({ agentId: id, action }).success, true)
  }

  assert.equal(agentTransitionSchema.safeParse({ agentId: id, action: 'activate' }).success, false)
  assert.equal(agentTransitionSchema.safeParse({ agentId: id, action: 'onboard' }).success, false)
  assert.equal(agentTransitionSchema.safeParse({ agentId: 'nash', action: 'pause' }).success, false)
  assert.equal(agentTransitionSchema.safeParse({ action: 'pause' }).success, false)
  assert.equal(agentTransitionSchema.safeParse({ agentId: id, action: 'pause', status: 'active' }).success, false)
  assert.equal(agentTransitionSchema.safeParse({ agentId: id, action: 'pause', expectedStatus: 'zombie' }).success, false)
  assert.equal(agentTransitionSchema.safeParse({ agentId: id, action: 'pause', note: 'x'.repeat(501) }).success, false)
  assert.deepEqual({ ...agentActionTarget }, { pause: 'paused', resume: 'active', retire: 'retired' })
})

test('available actions follow the state machine and retired offers none', () => {
  assert.deepEqual(availableAgentActions('active'), ['pause', 'retire'])
  assert.deepEqual(availableAgentActions('paused'), ['resume', 'retire'])
  assert.deepEqual(availableAgentActions('draft'), ['retire'])
  assert.deepEqual(availableAgentActions('onboarding'), ['retire'])
  assert.deepEqual(availableAgentActions('retired'), [])
})

test('roster table lists live agents first, retired last, with last events described', () => {
  const agents = parseAgentRoster([
    row({ id: '11111111-1111-4111-8111-111111111111', slug: 'old', hermesProfile: 'mc-old', status: 'retired' }),
    row({
      lastEvent: { event: 'status_change', fromStatus: 'active', toStatus: 'paused', at: '2026-12-07T10:00:00Z' },
      status: 'paused'
    }),
    row({ id: '22222222-2222-4222-8222-222222222222', slug: 'nash', kind: 'worker', hermesProfile: 'mc-nash' })
  ])

  const table = buildRosterTable(agents)

  assert.deepEqual(
    table.map(r => r.profile),
    ['mc-qa', 'mc-nash', 'mc-old']
  )
  assert.equal(table[0].lastEvent, 'Moved to paused')
  assert.equal(table[0].lastEventAt, '2026-12-07T10:00:00Z')
  assert.deepEqual(table[0].actions, ['resume', 'retire'])
  assert.equal(table[1].lastEvent, 'No events yet')
  assert.deepEqual(table[2].actions, [])
  assert.deepEqual(buildRosterTable([]), [])
})

test('roster parser drops a malformed last event instead of the agent', () => {
  const [agent] = parseAgentRoster([row({ lastEvent: { event: 7, at: 'not a date' } })])

  assert.equal(agent.lastEvent, null)
})

test('the roster component asks twice before retiring and sends the status it showed', () => {
  const component = readFileSync(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/agent-roster-table.tsx', import.meta.url),
    'utf8'
  )

  assert.match(component, /Confirm retire/)
  assert.match(component, /setConfirmingId\(row\.id\)/)
  assert.match(component, /expectedStatus: row\.status/)
  assert.doesNotMatch(component, /useCallback|useMemo/)

  const view = readFileSync(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/agents-view.tsx', import.meta.url),
    'utf8'
  )

  assert.match(view, /<AgentRosterTable/)
})

test('the agents route authenticates the owner, validates input and maps database refusals', () => {
  const route = readFileSync(new URL('../src/app/api/mission-control/agents/route.ts', import.meta.url), 'utf8')

  assert.match(route, /export async function POST/)
  assert.equal((route.match(/getMissionOwner\(request\)/g) ?? []).length, 2)
  assert.match(route, /agentTransitionSchema\.safeParse/)
  assert.match(route, /rpc\('mc_agent_transition'/)
  assert.match(route, /MC409/)
  assert.match(route, /P0002/)
})

test('the lifecycle migration is owner-only and never grants the worker role', () => {
  const sql = readFileSync(
    new URL('../supabase/migrations/20261209000150_mission_control_agent_lifecycle.sql', import.meta.url),
    'utf8'
  )

  assert.match(sql, /grant execute on function public\.mc_agent_transition\(uuid, text, text, text\) to authenticated/)
  assert.doesNotMatch(sql, /to anon/)
  assert.match(sql, /security definer set search_path = ''/)
})
