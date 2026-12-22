import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/mission-control/missions.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const exportsObj = {}

new Function('require', 'exports', js)(require, exportsObj)
const { isOpenMission, blockedOpenMissions } = exportsObj

const mission = (id, lifecycle, status, steps) => ({ id, lifecycle, status, assignments: steps.map(s => ({ status: s })) })

test('isOpenMission is false for canceled, paused and completed missions', () => {
  assert.equal(isOpenMission(mission('a', 'active', 'blocked', [])), true)
  assert.equal(isOpenMission(mission('b', 'canceled', 'canceled', [])), false)
  assert.equal(isOpenMission(mission('c', 'paused', 'paused', [])), false)
  assert.equal(isOpenMission(mission('d', 'active', 'completed', [])), false)
})

test('blockedOpenMissions counts only open missions with a blocked or returned step', () => {
  const list = [
    mission('open-blocked', 'active', 'blocked', ['accepted', 'blocked']),
    mission('open-returned', 'active', 'in_progress', ['returned']),
    mission('open-fine', 'active', 'in_progress', ['in_progress']),
    mission('canceled-blocked', 'canceled', 'canceled', ['blocked'])
  ]

  assert.deepEqual(blockedOpenMissions(list).map(m => m.id), ['open-blocked', 'open-returned'])
})

test('blockedSteps lists blocked steps of open missions with their latest reason', () => {
  const open = {
    id: 'm1', lifecycle: 'active', status: 'blocked',
    assignments: [{ id: 'a1', status: 'blocked' }, { id: 'a2', status: 'accepted' }],
    audit: [
      { assignmentId: 'a1', action: 'hermes_blocked', note: 'Timed out' },
      { assignmentId: 'a1', action: 'hermes_blocked', note: 'No usable output' },
      { assignmentId: 'a2', action: 'accept', note: 'Fine' }
    ]
  }

  const canceled = { id: 'm2', lifecycle: 'canceled', status: 'canceled', assignments: [{ id: 'b1', status: 'blocked' }], audit: [] }

  const steps = exportsObj.blockedSteps([open, canceled])

  assert.equal(steps.length, 1)
  assert.equal(steps[0].assignment.id, 'a1')
  assert.equal(steps[0].reason, 'No usable output')
})
