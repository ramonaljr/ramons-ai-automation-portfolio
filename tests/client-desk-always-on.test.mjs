import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)

const source = readFileSync(
  new URL('../src/app/(dashboard)/dashboards/mission-control/components/desk-always-on.ts', import.meta.url),
  'utf8'
)

const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const exports = {}

new Function('exports', 'require', outputText)(exports, require)

const {
  switchedOff,
  missionHref,
  manilaDay,
  parseLeadStates,
  followUpLabel,
  leadStateLabels,
  parseWaiting,
  waitingFor,
  waitingText,
  parseOutboxItems,
  clientHistory,
  parseClientNotes,
  deskClients
} = exports

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const M = '33333333-3333-4333-8333-333333333333'

test('503 and 404 mean the block is not switched on yet', () => {
  assert.equal(switchedOff(503), true)
  assert.equal(switchedOff(404), true)
  assert.equal(switchedOff(500), false)
  assert.equal(switchedOff(200), false)
})

test('mission links open the mission in Mission Control, and only for a real id', () => {
  assert.equal(missionHref(M), `/dashboards/mission-control#workflow:${M}`)
  assert.equal(missionHref('../../x'), '/dashboards/mission-control#workflows')
  assert.equal(missionHref(null), '/dashboards/mission-control#workflows')
})

test('days are shown in Manila time', () => {
  // 17:00 UTC on Dec 14 is 01:00 on Dec 15 in Manila.
  assert.equal(manilaDay('2026-12-14T17:00:00Z'), 'Tue, Dec 15')
  assert.equal(manilaDay('2026-12-15'), 'Tue, Dec 15')
  assert.equal(manilaDay('not a date'), null)
  assert.equal(manilaDay(null), null)
})

test('lead states keep only known states and real ids', () => {
  const states = parseLeadStates({
    leads: [
      { leadId: A, state: 'draft_ready', missionId: M, followUpDue: '2026-12-14T17:00:00Z' },
      { leadId: B, state: 'drafting', missionId: null, followUpDue: null },
      { leadId: 'nope', state: 'done' },
      { leadId: M, state: 'exploded' }
    ]
  })

  assert.deepEqual(Object.keys(states).sort(), [A, B])
  assert.equal(states[A].missionId, M)
  assert.equal(leadStateLabels[states[A].state], 'Draft ready')
  assert.equal(followUpLabel(states[A]), 'Follow-up due Tue, Dec 15')
  assert.equal(followUpLabel(states[B]), null)
  assert.deepEqual(parseLeadStates(null), {})
})

test('waiting items are filtered by client and say what is needed', () => {
  const items = parseWaiting({
    count: 3,
    items: [
      {
        kind: 'question',
        id: A,
        missionId: M,
        engagementId: B,
        client: 'Acme',
        question: 'Which plan?',
        title: 'Step'
      },
      { kind: 'action', id: B, missionId: M, engagementId: null, title: 'Send the email draft' },
      { kind: 'weird', id: M }
    ]
  })

  assert.equal(items.length, 2)
  assert.deepEqual(
    waitingFor(items, B).map(item => item.id),
    [A]
  )
  assert.equal(waitingText(items[0]), 'Which plan?')
  assert.equal(waitingText(items[1]), 'Send the email draft')
})

test('history keeps client email drafts for one client, by engagementId or session key', () => {
  const items = parseOutboxItems({
    today: { queued: 0, held: 0, sent: 2, failed: 0 },
    items: [
      {
        id: A,
        audience: 'client',
        channel: 'email_draft',
        status: 'sent',
        title: 'Reply to Ann',
        sessionKey: `engagement:${B}`,
        createdAt: '2026-12-13T01:00:00Z',
        sentAt: '2026-12-13T01:00:00Z'
      },
      {
        id: M,
        audience: 'client',
        channel: 'email_draft',
        status: 'sent',
        title: 'Kickoff note',
        engagementId: B,
        createdAt: '2026-12-13T03:00:00Z'
      },
      { id: B, audience: 'owner', channel: 'slack', status: 'sent', title: 'Ping', sessionKey: `engagement:${B}` },
      { id: 'x', audience: 'client', channel: 'email_draft', status: 'sent' }
    ]
  })

  assert.equal(items.length, 3)
  assert.deepEqual(
    clientHistory(items, B).map(item => item.title),
    ['Kickoff note', 'Reply to Ann']
  )
  assert.deepEqual(clientHistory(items, A), [])
})

test('client notes keep only this client and split proposed from active', () => {
  const notes = parseClientNotes(
    {
      available: true,
      memories: [
        { id: A, engagementId: B, kind: 'fact', content: 'Prefers email over calls', status: 'active' },
        { id: M, engagementId: B, kind: 'preference', content: 'Invoices go to finance', status: 'proposed' },
        { id: B, engagementId: null, kind: 'fact', content: 'A general memory here', status: 'active' }
      ]
    },
    B
  )

  assert.equal(notes.available, true)
  assert.deepEqual(
    notes.active.map(note => note.id),
    [A]
  )
  assert.deepEqual(
    notes.proposed.map(note => note.id),
    [M]
  )
  assert.equal(parseClientNotes({ memories: [], available: false }, B).available, false)
})

test('clients come from leads and outreach made into clients, plus waiting items', () => {
  const clients = deskClients(
    {
      leads: [
        { name: 'Ann', company: 'Zeta Co', engagementId: A },
        { name: 'Bo', company: null, engagementId: null }
      ],
      outreach: [{ name: 'Ann again', company: 'Other', engagementId: A }]
    },
    [{ kind: 'review', id: M, engagementId: B, client: 'Acme', missionId: null }]
  )

  assert.deepEqual(clients, [
    { engagementId: B, name: 'Acme' },
    { engagementId: A, name: 'Zeta Co' }
  ])
})
