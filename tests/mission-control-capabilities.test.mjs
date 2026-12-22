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

const {
  capabilityCommandSchema,
  capabilityDepartments,
  capabilityTools,
  parseCapabilitiesOverview,
  poolUsage,
  saveCommandPayload,
  startedByLabel,
  toolLabel
} = loadTs('../src/lib/mission-control/capabilities.ts')

const id = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const other = '1c45cf8a-e754-4e40-a8ae-05ff2f013928'
const third = '2c45cf8a-e754-4e40-a8ae-05ff2f013929'

const capability = {
  id,
  slug: 'hr-screen',
  version: 1,
  department: 'HR',
  title: 'HR screening',
  instructions: 'Screen the candidate notes against the role and report concerns.',
  toolAllowlist: ['crm_lookup', 'gmail_send', 'drive_read'],
  modelTier: 'fast',
  defaultTokenBudget: 50000,
  status: 'approved',
  autoAccept: true,
  openRuns: 2,
  createdAt: '2026-12-09T10:00:00Z'
}

test('the four departments are labels and the tool list is the constant ten', () => {
  assert.deepEqual([...capabilityDepartments], ['HR', 'Workforce', 'Systems', 'Security'])
  assert.equal(capabilityTools.length, 10)
  assert.ok(!capabilityTools.includes('gmail_send'))
})

test('the overview keeps only well-formed rows and narrows tools to the approved list', () => {
  const overview = parseCapabilitiesOverview({
    limits: { poolSize: 4, missionOpen: 4, missionTotal: 8, stepRequests: 2 },
    capabilities: [
      capability,
      { ...capability, id: other, slug: 'Bad Slug' },
      { ...capability, id: other, status: 'retired' },
      { ...capability, id: 'nope' },
      {
        ...capability,
        id: third,
        slug: 'systems-check',
        status: 'draft',
        autoAccept: true,
        modelTier: 'weird',
        defaultTokenBudget: -1
      },
      'junk'
    ],
    requests: [
      {
        id: other,
        missionId: id,
        missionTitle: 'Hiring',
        capabilityId: id,
        capabilitySlug: 'hr-screen',
        capabilityTitle: 'HR screening',
        instruction: 'Screen the three candidate notes.',
        startedBy: 'worker_agent',
        requestedBy: 'Miku',
        createdAt: '2026-12-09T11:00:00Z'
      },
      { id: other, missionId: id, capabilityId: id, capabilitySlug: 'x', capabilityTitle: 'X' },
      { id: 'nope' }
    ],
    runs: [
      { id, missionId: other, status: 'open', capabilityTitle: 'HR screening', poolSlug: 't-1', startedBy: 'owner' },
      { id: 'x' }
    ],
    pool: [
      {
        id,
        slug: 't-1',
        displayName: 'Task agent 1',
        status: 'active',
        busy: true,
        runId: other,
        capabilityTitle: 'HR screening',
        missionTitle: 'Hiring'
      },
      { id: other, slug: 't-2', displayName: 'Task agent 2', status: 'active', busy: false, runId: 'nope' },
      { id: 'nope', slug: 't-3' }
    ]
  })

  assert.deepEqual(overview.limits, { poolSize: 4, missionOpen: 4, missionTotal: 8, stepRequests: 2 })
  assert.deepEqual(
    overview.capabilities.map(item => item.slug),
    ['hr-screen', 'systems-check']
  )

  // An unknown tool never survives, and auto-accept only counts on an approved capability.
  assert.deepEqual(overview.capabilities[0].toolAllowlist, ['crm_lookup', 'drive_read'])
  assert.equal(overview.capabilities[0].autoAccept, true)
  assert.equal(overview.capabilities[1].autoAccept, false)
  assert.equal(overview.capabilities[1].modelTier, 'reasoning')
  assert.equal(overview.capabilities[1].defaultTokenBudget, null)
  assert.equal(overview.requests.length, 1)
  assert.equal(overview.requests[0].requestedBy, 'Miku')
  assert.equal(overview.runs.length, 1)
  assert.equal(overview.runs[0].poolSlug, 't-1')
  assert.equal(overview.pool.length, 2)
  assert.equal(overview.pool[1].runId, null)
  assert.deepEqual(poolUsage(overview), { busy: 1, total: 2 })
})

test('anything that is not an object yields an empty overview', () => {
  for (const value of [null, undefined, 'x', 3, [], { capabilities: 'x', requests: {}, pool: null }]) {
    const overview = parseCapabilitiesOverview(value)

    assert.deepEqual(overview.capabilities, [])
    assert.deepEqual(overview.requests, [])
    assert.deepEqual(overview.pool, [])
    assert.deepEqual(overview.limits, { poolSize: 0, missionOpen: 0, missionTotal: 0, stepRequests: 0 })
  }
})

test('commands are strict: a tool outside the ten, a short brief or an unknown field is refused', () => {
  const ok = [
    {
      action: 'save',
      slug: 'hr-screen',
      title: 'HR screening',
      department: 'HR',
      instructions: 'Screen the candidate notes carefully.',
      toolAllowlist: ['crm_lookup']
    },
    { action: 'save', capabilityId: id, title: 'Renamed' },
    { action: 'approve', capabilityId: id },
    { action: 'retire', capabilityId: id },
    { action: 'auto_accept', capabilityId: id, enabled: true },
    { action: 'start', missionId: other, capabilityId: id, instruction: 'Screen the three candidate notes.' },
    { action: 'decide', runId: id, approve: false, reason: 'Not needed right now.' },
    { action: 'decide', runId: id, approve: true }
  ]

  for (const command of ok)
    assert.equal(capabilityCommandSchema.safeParse(command).success, true, JSON.stringify(command))

  const bad = [
    { action: 'save', toolAllowlist: ['gmail_send'] },
    { action: 'save', instructions: 'too short' },
    { action: 'save', slug: 'Bad Slug' },
    { action: 'save', modelTier: 'huge' },
    { action: 'save', defaultTokenBudget: 0 },
    { action: 'approve', capabilityId: 'nope' },
    { action: 'auto_accept', capabilityId: id },
    { action: 'start', missionId: other, capabilityId: id, instruction: 'short' },
    { action: 'decide', runId: id },
    { action: 'delete', capabilityId: id },
    { capabilityId: id },
    null
  ]

  for (const command of bad)
    assert.equal(capabilityCommandSchema.safeParse(command).success, false, JSON.stringify(command))
})

test('the save payload carries only what the owner supplied', () => {
  const parsed = capabilityCommandSchema.parse({
    action: 'save',
    capabilityId: id,
    title: 'Renamed',
    toolAllowlist: []
  })

  const payload = saveCommandPayload(parsed)

  assert.deepEqual(payload, { capabilityId: id, title: 'Renamed', toolAllowlist: [] })
  assert.equal('action' in payload, false)
})

test('labels read plainly', () => {
  assert.equal(toolLabel('gmail_create_draft'), 'Gmail create draft')
  assert.equal(startedByLabel('owner', null), 'You')
  assert.equal(startedByLabel('worker_agent', 'Miku'), 'Miku')
  assert.equal(startedByLabel('nash', null), 'Nash')
  assert.equal(startedByLabel('worker_agent', null), 'A worker agent')
})

test('the route is owner-gated, bounded and only maps commands to the capability functions', () => {
  const route = readFileSync(new URL('../src/app/api/mission-control/capabilities/route.ts', import.meta.url), 'utf8')

  assert.match(route, /getMissionOwner\(request\)/)
  assert.match(route, /readBoundedJson\(request, 12_000\)/)
  assert.match(route, /capabilityCommandSchema\.safeParse/)

  for (const rpc of [
    'mc_capabilities_overview',
    'mc_capability_save',
    'mc_capability_approve',
    'mc_capability_retire',
    'mc_capability_set_auto_accept',
    'mc_task_agent_start',
    'mc_task_agent_decide'
  ]) {
    assert.match(route, new RegExp(`'${rpc}'`))
  }

  // The worker's doors are never reachable from the dashboard route.
  assert.doesNotMatch(route, /mc_worker_|mc_tool_allowed|service_role|SERVICE_ROLE/)
})
