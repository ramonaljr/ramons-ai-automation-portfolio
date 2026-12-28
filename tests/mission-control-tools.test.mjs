import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function load(file) {
  const source = readFileSync(new URL(`../src/lib/mission-control/${file}`, import.meta.url), 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const exports = {}

  new Function('exports', 'require', outputText)(exports, require)

  return exports
}

const tools = load('tool-registry.ts')
const runs = load('runs.ts')
const confirm = load('confirm-code.ts')

test('every tool has a unique safe id and a category', () => {
  const ids = tools.TOOL_REGISTRY.map(tool => tool.id)

  assert.equal(new Set(ids).size, ids.length)

  for (const tool of tools.TOOL_REGISTRY) {
    assert.match(tool.id, /^[a-z0-9_]{2,60}$/)
    assert.ok(tools.TOOL_CATEGORIES.includes(tool.category))
    assert.ok(!tool.bigApproval || tool.sends, `${tool.id} needs a code but does not send`)
  }

  assert.equal(tools.needsConfirmCode('invoice_draft'), true)
  assert.equal(tools.needsConfirmCode('web_fetch'), false)
})

test('switches keep known tools only, and a missing switch means on', () => {
  const switches = tools.parseSwitches({ web_fetch: false, made_up: false, crm_lookup: 'no' })

  assert.deepEqual(switches, { web_fetch: false })
  assert.equal(tools.isToolEnabled('web_fetch', switches), false)
  assert.equal(tools.isToolEnabled('crm_lookup', switches), true)
  assert.deepEqual(tools.parseSwitches(null), {})
  assert.equal(tools.toolEntries(switches).length, tools.TOOL_REGISTRY.length)
})

test('search matches every word and groups follow category order', () => {
  const found = tools.searchTools(tools.TOOL_REGISTRY, 'web fetch')

  assert.ok(found.some(tool => tool.id === 'web_fetch'))
  assert.equal(tools.searchTools(tools.TOOL_REGISTRY, 'web zzzz').length, 0)
  const order = tools.groupTools(tools.TOOL_REGISTRY).map(group => group.category)

  assert.deepEqual(
    order,
    tools.TOOL_CATEGORIES.filter(category => order.includes(category))
  )
})

test('the palette puts labels that start with the query first', () => {
  const items = tools.paletteItems([
    { id: 'tasks', label: 'Tasks' },
    { id: 'console', label: 'Console' }
  ])

  const matches = tools.matchPalette(items, 'run')

  assert.equal(matches[0].label, 'Runs')
  assert.equal(tools.matchPalette(items, '').length, 12)
  assert.ok(tools.matchPalette(items, 'tasks').some(item => item.id === 'view:tasks'))
})

test('runs parse safely and totals skip missing prices', () => {
  const rows = runs.parseRuns([
    {
      id: 'a',
      missionId: 'm',
      missionTitle: 'M',
      assignmentId: 's',
      stepTitle: 'S',
      profile: 'p',
      purpose: 'assignment',
      status: 'submitted',
      startedAt: '2026-12-10T00:00:00Z',
      finishedAt: '2026-12-10T00:01:30Z',
      tokensIn: 10,
      tokensOut: 5,
      tokensTotal: 15,
      costUsd: 0.25,
      billingSource: null,
      model: 'm1'
    },
    {
      id: 'b',
      missionId: 'm',
      missionTitle: 'M',
      assignmentId: 's',
      stepTitle: 'S',
      profile: 'p',
      purpose: 'review',
      status: 'blocked',
      startedAt: '2026-12-10T00:00:00Z',
      finishedAt: null,
      tokensIn: null,
      tokensOut: null,
      tokensTotal: null,
      costUsd: null,
      billingSource: null,
      model: null
    },
    { id: 'bad' },
    'nonsense'
  ])

  assert.equal(rows.length, 2)
  assert.deepEqual(runs.runTotals(rows), { runs: 2, tokens: 15, costUsd: 0.25, costMissing: 1, running: 0 })
  assert.equal(runs.runDurationSeconds(rows[0]), 90)
  assert.equal(runs.runDurationSeconds(rows[1]), null)
  assert.deepEqual(runs.parseRuns({ not: 'an array' }), [])
})

test('confirm codes match once, expire, and are tied to the action revision', () => {
  const secret = 'a'.repeat(64)
  const parts = { owner: 'o', actionId: 'x', revision: 1 }
  const now = 1_000_000
  const issued = confirm.issueConfirmCode(secret, parts, now)

  assert.match(issued.code, /^[A-Z0-9]{6}$/)
  assert.equal(confirm.checkConfirmCode(secret, parts, issued.code, issued.expiresAt, now + 1000), true)
  assert.equal(confirm.checkConfirmCode(secret, parts, issued.code.toLowerCase(), issued.expiresAt, now), true)
  assert.equal(confirm.checkConfirmCode(secret, parts, issued.code, issued.expiresAt, issued.expiresAt), false)
  assert.equal(confirm.checkConfirmCode(secret, { ...parts, revision: 2 }, issued.code, issued.expiresAt, now), false)
  assert.equal(confirm.checkConfirmCode(secret, parts, 'AAAAAA', issued.expiresAt, now), false)
  assert.equal(confirm.checkConfirmCode(secret, parts, issued.code, issued.expiresAt + 600_000, now), false)
  assert.equal(confirm.checkConfirmCode(secret, parts, issued.code, String(issued.expiresAt), now), false)
  assert.equal(confirm.checkConfirmCode(secret, parts, undefined, issued.expiresAt, now), false)
})

test('Agent tools count as connected only when a profile reports ready and tools policy passes', () => {
  assert.equal(tools.agentToolsConnected(undefined), false)
  assert.equal(tools.agentToolsConnected([{ lastCheck: null }]), false)
  assert.equal(tools.agentToolsConnected([{ lastCheck: 'tools_enabled' }]), false)
  assert.equal(tools.agentToolsConnected([{ lastCheck: 'ready', toolsOk: false }]), false)
  assert.equal(tools.agentToolsConnected([{ lastCheck: 'ready' }]), true)
  assert.equal(tools.agentToolsConnected([{ lastCheck: 'ready', toolsOk: true }]), true)
  assert.equal(tools.agentToolsConnected([{ lastCheck: 'tools_enabled' }, { lastCheck: 'ready', toolsOk: true }]), true)
})
