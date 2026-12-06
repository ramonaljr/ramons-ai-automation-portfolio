import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import ts from 'typescript'

const source = await readFile(new URL('../src/lib/mission-control/views.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const moduleExports = {}

new Function('exports', javascript)(moduleExports)
const { parseView, VIEWS } = moduleExports

test('lists the six views in nav order', () => {
  assert.deepEqual([...VIEWS], ['overview', 'agents', 'tasks', 'schedule', 'content', 'console'])
})

test('reads new view names from the hash', () => {
  for (const view of VIEWS) assert.equal(parseView('#' + view), view)
  assert.equal(parseView('tasks'), 'tasks')
})

test('maps old view names', () => {
  const cases = {
    today: 'overview',
    brief: 'overview',
    activity: 'overview',
    missions: 'tasks',
    timeline: 'tasks',
    approvals: 'tasks',
    board: 'tasks',
    map: 'agents',
    settings: 'schedule',
    rhythms: 'schedule',
    library: 'content',
    terminal: 'console',
    swarms: 'console'
  }

  for (const [old, next] of Object.entries(cases)) assert.equal(parseView('#' + old), next)
})

test('falls back to overview', () => {
  for (const value of ['', '#', '#nope', '#__proto__', '#constructor', undefined, null]) {
    assert.equal(parseView(value), 'overview')
  }
})
