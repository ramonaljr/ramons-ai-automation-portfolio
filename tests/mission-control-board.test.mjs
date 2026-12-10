import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import ts from 'typescript'

function loadTs(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  new Function('exports', javascript)(moduleExports)

  return moduleExports
}

const { collapseRepeatedTasks } = loadTs('../src/lib/mission-control/board.ts')
const lane = status => (status === 'submitted' ? 'review' : status)

test('repeated steps in the same mission and lane become one card with a count', () => {
  const cards = collapseRepeatedTasks(
    [
      { id: '1', title: 'Draft brief', status: 'submitted', missionTitle: 'Kickoff' },
      { id: '2', title: 'Draft brief ', status: 'review', missionTitle: 'Kickoff' },
      { id: '3', title: 'Draft brief', status: 'done', missionTitle: 'Kickoff' },
      { id: '4', title: 'Draft brief', status: 'submitted', missionTitle: 'Other mission' }
    ],
    lane
  )

  assert.equal(cards.length, 3)
  assert.equal(cards[0].id, '1')
  assert.equal(cards[0].repeatCount, 2)
  assert.equal(cards[1].repeatCount, 1)
  assert.equal(cards[2].repeatCount, 1)
})
