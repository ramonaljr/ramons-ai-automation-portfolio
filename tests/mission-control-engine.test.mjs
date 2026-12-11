import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/mission-control/engine.ts', import.meta.url), 'utf8')

const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const exports = {}

new Function('exports', 'require', outputText)(exports, require)

const { askTitle, hubSource, isHubRun, limitHold, engineState, usageFromCapital, toRunView, runFingerprint } = exports

const usage = over => ({
  day: '2026-12-11',
  tokens: 0,
  costUsd: 0,
  runs: 0,
  dailyTokenBudget: 1000,
  dailyCostBudgetUsd: 2,
  dispatchPaused: false,
  ...over
})

test('a run is refused before it starts when paused or over a daily limit', () => {
  assert.equal(limitHold(usage()), null)
  assert.equal(limitHold(usage({ dispatchPaused: true })), 'paused')
  assert.equal(limitHold(usage({ tokens: 1000 })), 'token_budget')
  assert.equal(limitHold(usage({ costUsd: 2 })), 'cost_budget')
  assert.equal(limitHold(usage({ tokens: 9e9, dailyTokenBudget: null, dailyCostBudgetUsd: null })), null)
})

test('engine state follows the worker heartbeat and the pause switch', () => {
  assert.equal(engineState('current', false), 'ready')
  assert.equal(engineState('current', true), 'paused')
  assert.equal(engineState('stale', false), 'offline')
  assert.equal(engineState('unavailable', false), 'offline')
  assert.equal(engineState('not_configured', false), 'not_configured')
})

test('usage totals every agent and uses the dispatch settings as the limit', () => {
  const capital = {
    day: '2026-12-11',
    ownerCeiling: { dailyTokenBudget: 5, dailyCostBudgetUsd: 1 },
    agents: [
      { slug: 'nash', today: { tokens: 100, costUsd: 0.1, runs: 2 } },
      { slug: 'qa', today: { tokens: 50, costUsd: 0.2, runs: 1 } },
      { slug: 'ops', today: { tokens: -5, costUsd: 'x', runs: null } }
    ]
  }

  const settings = { dispatchPaused: false, dailyTokenBudget: 1000, dailyCostBudgetUsd: 3 }

  assert.deepEqual(
    usageFromCapital(capital, settings),
    usage({ tokens: 150, costUsd: 0.3, runs: 3, dailyCostBudgetUsd: 3 })
  )

  const fallback = usageFromCapital(capital, null)

  assert.equal(fallback.dailyTokenBudget, 5)
  assert.equal(fallback.dispatchPaused, true)
  assert.equal(usageFromCapital(null, null).tokens, 0)
})

test('titles come from the first line and are kept short', () => {
  assert.equal(askTitle('\n  Draft   a reply\nsecond line'), 'Draft a reply')
  assert.equal(askTitle('x'.repeat(200)).length, 80)
  assert.equal(askTitle('   '), 'Hub question')
})

test('hub runs are told apart by their source line', () => {
  const id = '00000000-0000-4000-8000-000000000001'

  assert.equal(isHubRun({ sourceContext: hubSource(id) }), true)
  assert.equal(isHubRun({ sourceContext: 'AI Console · Target: All Agents' }), false)
  assert.equal(isHubRun({ sourceContext: null }), false)
})

test('the run view returns output and only events after the cursor', () => {
  const mission = {
    id: 'm1',
    title: 'Ask',
    objective: 'Question',
    status: 'in_progress',
    lifecycle: 'active',
    version: 3,
    createdAt: '2026-12-11T00:00:00Z',
    sourceContext: 'Hub ask · x',
    assignments: [{ id: 'a1', title: 'Answer', assignee: 'nash', status: 'submitted', artifact: { summary: 'Done' } }],
    audit: [
      { id: 'e2', action: 'submitted', actor: 'nash', note: null, createdAt: '2026-12-11T00:02:00Z' },
      { id: 'e1', action: 'created', actor: 'owner', note: 'Started', createdAt: '2026-12-11T00:01:00Z' }
    ]
  }

  const all = toRunView(mission)

  assert.equal(all.done, false)
  assert.deepEqual(
    all.events.map(e => e.id),
    ['e1', 'e2']
  )
  assert.equal(all.steps[0].output, 'Done')
  assert.deepEqual(
    toRunView(mission, 'e1').events.map(e => e.id),
    ['e2']
  )
  assert.deepEqual(toRunView(mission, 'gone').events, [])
  assert.equal(toRunView({ ...mission, status: 'completed' }).done, true)
  assert.equal(toRunView({ ...mission, lifecycle: 'canceled' }).done, true)
  assert.notEqual(runFingerprint(all), runFingerprint(toRunView({ ...mission, version: 4 })))
})
