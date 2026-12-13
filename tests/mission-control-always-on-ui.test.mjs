import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import ts from 'typescript'

// The always-on panels' labels and checks live in one pure file, so they load here without React.
const source = await readFile(
  new URL('../src/app/(dashboard)/dashboards/mission-control/components/always-on-format.ts', import.meta.url),
  'utf8'
)

const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const format = {}

new Function('exports', javascript)(format)

test('inbox kinds, statuses and batch notes read as plain words', () => {
  assert.equal(format.inboxKindLabel('lead.received'), 'New lead')
  assert.equal(format.inboxKindLabel('n8n.failed'), 'n8n failure')
  assert.equal(format.inboxKindLabel('something.new'), 'something new')
  assert.equal(format.inboxStatusLabel('pending'), 'Waiting')
  assert.equal(format.inboxBatchNote({ batchSize: 4, duplicateOf: null }), 'Merged 4 events')
  assert.equal(format.inboxBatchNote({ batchSize: 1, duplicateOf: null }), '')
  assert.equal(format.inboxBatchNote({ batchSize: 3, duplicateOf: 'b0b0b0b0' }), 'Skipped as duplicate')
})

test('timer, waiting and outbox labels', () => {
  assert.equal(format.timerKindLabel('follow_up'), 'Follow-up')
  assert.equal(format.recurrenceLabel('weekly'), 'Every week')
  assert.equal(format.recurrenceLabel('none'), 'Once')
  assert.equal(format.createdByLabel('agent'), 'Hermes')
  assert.equal(format.waitingKindLabel('action'), 'Approval')
  assert.equal(format.outboxStatusLabel('held'), 'Held for digest')
})

test('mute state and the weekly sent vs acted on line', () => {
  const now = Date.parse('2026-12-13T10:00:00Z')

  assert.equal(format.isMuted('2026-12-13T11:00:00Z', now), true)
  assert.equal(format.isMuted('2026-12-13T09:00:00Z', now), false)
  assert.equal(format.isMuted(null, now), false)
  assert.equal(format.weeklyActedLine({ sent: 12, actedOn: 5 }), 'This week: 12 sent, 5 acted on (42%)')
  assert.equal(format.weeklyActedLine({ sent: 0, actedOn: 0 }), 'This week: nothing sent yet.')
  assert.equal(format.MUTE_MINUTES, 120)
})

test('seconds and clock checks', () => {
  assert.equal(format.secondsLabel(0), 'Off')
  assert.equal(format.secondsLabel(20), '20 seconds')
  assert.equal(format.secondsLabel(120), '2 minutes')
  assert.equal(format.secondsLabel(60), '1 minute')
  assert.equal(format.isClockTime('20:30'), true)
  assert.equal(format.isClockTime('24:00'), false)
  assert.equal(format.isClockTime('7:00'), false)
  assert.equal(format.isTimeZone('Asia/Manila'), true)
  assert.equal(format.isTimeZone('Not/AZone'), false)
})

test('settings drafts are checked against the contract ranges', () => {
  assert.equal(format.settingsProblem({ hubBatchSeconds: 20, dedupHours: 24 }), null)
  assert.match(format.settingsProblem({ hubBatchSeconds: 301 }), /0 to 300/)
  assert.match(format.settingsProblem({ emailBatchSeconds: 1.5 }), /whole number/)
  assert.match(format.settingsProblem({ dedupHours: 0 }), /1 to 168/)
  assert.match(format.settingsProblem({ urgentDailyCap: 51 }), /1 to 50/)
  assert.match(format.settingsProblem({ digestTime: '8pm' }), /20:30/)
  assert.match(format.settingsProblem({ quietStart: '22:00', quietEnd: null }), /both ends/)
  assert.match(format.settingsProblem({ quietStart: '22:00', quietEnd: '22:00' }), /different/)
  assert.equal(format.settingsProblem({ quietStart: null, quietEnd: null }), null)
  assert.equal(format.settingsProblem({ quietStart: '22:00', quietEnd: '07:00' }), null)
})

test('rules sort by position and move by swapping with a neighbour', () => {
  const rules = [
    { id: 'c', position: 3, updatedAt: '2026-12-01' },
    { id: 'a', position: 1, updatedAt: '2026-12-01' },
    { id: 'b', position: 2, updatedAt: '2026-12-01' }
  ]

  assert.deepEqual(
    format.sortRules(rules).map(rule => rule.id),
    ['a', 'b', 'c']
  )
  assert.equal(format.moveTarget(rules, 'b', 'up'), 1)
  assert.equal(format.moveTarget(rules, 'b', 'down'), 3)
  assert.equal(format.moveTarget(rules, 'a', 'up'), null)
  assert.equal(format.moveTarget(rules, 'c', 'down'), null)
  assert.equal(format.moveTarget(rules, 'missing', 'up'), null)
})

test('a direct answer shows its one step as text, but a real plan keeps the plan card', () => {
  const answer = { steps: [{ output: '  Acme is waiting on the revised quote.  ' }] }
  const isPlan = text => text.startsWith('{"steps"')

  assert.equal(format.directAnswerText(answer, true), 'Acme is waiting on the revised quote.')
  assert.equal(format.directAnswerText(answer, false), null)
  assert.equal(format.directAnswerText({ steps: [{ output: 'a' }, { output: 'b' }] }, true), null)
  assert.equal(format.directAnswerText({ steps: [{ output: null }] }, true), null)
  assert.equal(format.directAnswerText({ steps: [{ output: '{"steps":[]}' }] }, true, isPlan), null)
})

test('a queued question is checked for three minutes unless it failed or was skipped', () => {
  assert.equal(format.HUB_POLL_MS, 3000)
  assert.equal(format.keepPolling(0, 60_000, 'pending'), true)
  assert.equal(format.keepPolling(0, 180_000, 'pending'), false)
  assert.equal(format.keepPolling(0, 1_000, 'failed'), false)
  assert.equal(format.keepPolling(0, 1_000, 'skipped'), false)
})
