import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import ts from 'typescript'

const source = await readFile(new URL('../src/lib/mission-control/connection.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const moduleExports = {}

new Function('exports', javascript)(moduleExports)
const { boardDownLabel, boardOnlyDown, parseWorkerPollStatus } = moduleExports

test('a polling worker is not reported as Hermes offline when only the board is down', () => {
  assert.equal(boardDownLabel('current'), 'Hermes online')
  assert.equal(boardDownLabel('stale'), 'Hermes worker not polling · board not connected')
  assert.equal(boardDownLabel('unavailable'), 'Hermes offline')
  assert.equal(boardDownLabel(null), 'Hermes offline')
})

test('only known worker statuses are read from the runtime response', () => {
  assert.equal(parseWorkerPollStatus({ status: 'current', lastPollAt: 'x' }), 'current')
  assert.equal(parseWorkerPollStatus({ status: 'online' }), null)
  assert.equal(parseWorkerPollStatus(null), null)
  assert.equal(parseWorkerPollStatus('current'), null)
})

test('a down board view is only cosmetic while the worker checks in', () => {
  assert.equal(boardOnlyDown({ status: 'disconnected' }, { status: 'current' }), true)
  assert.equal(boardOnlyDown({ status: 'error' }, { status: 'current' }), true)
  assert.equal(boardOnlyDown({ status: 'connected', stale: true }, { status: 'current' }), true)
  assert.equal(boardOnlyDown({ status: 'disconnected' }, { status: 'stale' }), false)
  assert.equal(boardOnlyDown({ status: 'connected' }, { status: 'current' }), false)
  assert.equal(boardOnlyDown(null, null), false)
})
