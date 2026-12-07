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
  parseGovernance,
  buildPolicyMatrix,
  groupViolations,
  reviewLabel,
  governanceCommandSchema,
  reviewCommandSchema
} = loadTs('../src/lib/mission-control/governance.ts')

const sales = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const marketing = '1c45cf8a-e754-4e40-a8ae-05ff2f013928'
const nash = '2c45cf8a-e754-4e40-a8ae-05ff2f013929'

const tools = [
  'crm_lookup',
  'drive_search',
  'drive_read',
  'clickup_task_read',
  'sheet_read',
  'web_fetch',
  'gmail_create_draft',
  'sandbox_sheet_append',
  'sandbox_doc_create',
  'clickup_comment'
]

const agent = (id, slug, extra = {}) => ({
  id,
  slug,
  displayName: slug,
  kind: 'specialist',
  department: 'Sales',
  status: 'active',
  toolPolicy: 'inference_only',
  toolAllowlist: [],
  violations24h: 0,
  ...extra
})

const payload = {
  settings: { autoPauseThreshold: 4 },
  policyMatrix: {
    tools,
    agents: [
      agent(sales, 'sales', {
        toolPolicy: 'read_safe_write',
        toolAllowlist: ['crm_lookup', 'gmail_create_draft'],
        violations24h: 2
      }),
      agent(marketing, 'marketing'),

      // A list without a tool policy that allows tools grants nothing.
      agent(nash, 'nash', { kind: 'worker', toolPolicy: 'inference_only', toolAllowlist: ['web_fetch'] })
    ]
  },
  violations: [
    {
      agentId: sales,
      agentSlug: 'sales',
      agentName: 'Sales',
      kind: 'tool_refused',
      at: '2026-12-10T10:00:00Z',
      detail: 'web_fetch: refused'
    },
    {
      agentId: sales,
      agentSlug: 'sales',
      agentName: 'Sales',
      kind: 'check_failed',
      at: '2026-12-10T09:00:00Z',
      detail: 'Agent check did not pass'
    },
    {
      agentId: marketing,
      agentSlug: 'marketing',
      agentName: 'Marketing',
      kind: 'budget_breach',
      at: '2026-12-10T08:00:00Z',
      detail: 'Daily budget reached'
    }
  ],
  pendingReviews: [
    {
      id: sales,
      slug: 'sales',
      displayName: 'Sales',
      department: 'Sales',
      status: 'active',
      reviewDueAt: '2026-12-08T00:00:00Z',
      overdue: true
    }
  ],
  killSwitches: [{ scope: 'kind', value: 'specialist', engagedAt: '2026-12-10T07:00:00Z' }],
  options: { kinds: ['worker', 'task', 'specialist'], departments: ['Sales'] }
}

test('the policy matrix allows a tool only when it is listed and the policy permits tools', () => {
  const [s, m, n] = buildPolicyMatrix(parseGovernance(payload))

  assert.deepEqual(
    s.cells.filter(c => c.cell === 'allowed').map(c => c.tool),
    ['crm_lookup', 'gmail_create_draft']
  )
  assert.equal(s.cells.length, 10)
  assert.deepEqual([s.allowedCount, s.policyLabel, s.violations24h], [2, 'Read and safe write', 2])
  assert.deepEqual([m.allowedCount, m.policyLabel], [0, 'No tools'])
  assert.equal(n.allowedCount, 0)
})

test('settings, kill switches, options and reviews are read through', () => {
  const governance = parseGovernance(payload)

  assert.equal(governance.available, true)
  assert.equal(governance.autoPauseThreshold, 4)
  assert.deepEqual(governance.killSwitches, [{ scope: 'kind', value: 'specialist', engagedAt: '2026-12-10T07:00:00Z' }])
  assert.deepEqual(governance.kinds, ['worker', 'task', 'specialist'])
  assert.equal(governance.pendingReviews[0].overdue, true)
})

test('violations are grouped per agent, most first', () => {
  const groups = groupViolations(parseGovernance(payload).violations)

  assert.deepEqual(
    groups.map(g => [g.agentName, g.count, g.kinds]),
    [
      ['Sales', 2, ['tool_refused', 'check_failed']],
      ['Marketing', 1, ['budget_breach']]
    ]
  )
})

test('a review says how overdue or how soon it is', () => {
  const now = Date.parse('2026-12-10T00:00:00Z')

  const review = due => ({
    id: sales,
    slug: 's',
    displayName: 'S',
    department: '',
    status: 'active',
    reviewDueAt: due,
    overdue: false
  })

  assert.deepEqual(reviewLabel(review('2026-12-08T00:00:00Z'), now), { text: '2 days overdue', overdue: true })
  assert.deepEqual(reviewLabel(review('2026-12-09T00:00:00Z'), now), { text: '1 day overdue', overdue: true })
  assert.deepEqual(reviewLabel(review('2026-12-10T00:00:00Z'), now), { text: 'Due today', overdue: false })
  assert.deepEqual(reviewLabel(review('2026-12-13T00:00:00Z'), now), { text: 'Due in 3 days', overdue: false })
})

test('malformed input never reaches the section', () => {
  assert.equal(parseGovernance(null).available, false)
  assert.equal(parseGovernance({ policyMatrix: { agents: 'x' } }).available, false)

  const parsed = parseGovernance({
    settings: { autoPauseThreshold: 900 },
    policyMatrix: {
      tools: ['rm_rf'],
      agents: [
        { id: 'nope', slug: 'x', displayName: 'X' },
        agent(sales, 'sales', { toolAllowlist: ['crm_lookup', 'rm_rf'], violations24h: -3 })
      ]
    },
    violations: [
      { agentId: sales, kind: 'because', at: '2026-12-10T10:00:00Z' },
      { agentId: sales, kind: 'tool_refused', at: 'yesterday' },
      { agentId: 'nope', kind: 'tool_refused', at: '2026-12-10T10:00:00Z' }
    ],
    killSwitches: [{ scope: 'galaxy', value: 'x' }],
    pendingReviews: [{ id: sales, reviewDueAt: 'later' }]
  })

  assert.equal(parsed.agents.length, 1)
  assert.deepEqual(parsed.agents[0].toolAllowlist, ['crm_lookup'])
  assert.equal(parsed.agents[0].violations24h, 0)
  assert.equal(parsed.autoPauseThreshold, 3)
  assert.equal(parsed.tools.length, 10)
  assert.deepEqual([parsed.violations.length, parsed.killSwitches.length, parsed.pendingReviews.length], [0, 0, 0])
})

test('owner commands are validated before they reach the database', () => {
  assert.equal(governanceCommandSchema.safeParse({ action: 'set_threshold', threshold: 3 }).success, true)
  assert.equal(governanceCommandSchema.safeParse({ action: 'set_threshold', threshold: 0 }).success, false)
  assert.equal(governanceCommandSchema.safeParse({ action: 'set_threshold', threshold: 2.5 }).success, false)
  assert.equal(
    governanceCommandSchema.safeParse({ action: 'kill_switch', scope: 'kind', value: 'worker', paused: true }).success,
    true
  )
  assert.equal(
    governanceCommandSchema.safeParse({ action: 'kill_switch', scope: 'team', value: 'x', paused: true }).success,
    false
  )
  assert.equal(
    governanceCommandSchema.safeParse({ action: 'kill_switch', scope: 'kind', value: '', paused: true }).success,
    false
  )
  assert.equal(
    governanceCommandSchema.safeParse({ action: 'kill_switch', scope: 'kind', value: 'worker' }).success,
    false
  )
  assert.equal(reviewCommandSchema.safeParse({ agentId: sales, note: 'ok' }).success, true)
  assert.equal(reviewCommandSchema.safeParse({ agentId: 'x' }).success, false)
  assert.equal(reviewCommandSchema.safeParse({ agentId: sales, note: 'x'.repeat(501) }).success, false)
})
