import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import ts from 'typescript'

const source = readFileSync(new URL('../src/lib/mission-control/approval-state.ts', import.meta.url), 'utf8')
const lib = {}

const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }

new Function('exports', ts.transpileModule(source, { compilerOptions }).outputText)(lib)

const { approvalState, missingDetails } = lib
const now = Date.parse('2026-12-22T00:00:00Z')
const on = { connectorEnabled: true, now }
const action = (action_type, payload, extra) => ({ action_type, payload, expires_at: '2026-12-23T00:00:00Z', ...extra })

test('only an email whose check passed can be approved in one click', () => {
  assert.equal(approvalState(action('email_draft', {}, { emailCheck: { ready: true } }), on), 'ready')
  assert.equal(approvalState(action('email_draft', {}, { emailCheck: { ready: false } }), on), 'fix')
})

test('an expired approval stays expired whatever else is true', () => {
  const expired = action('email_draft', {}, { emailCheck: { ready: true }, expires_at: '2026-12-21T00:00:00Z' })

  assert.equal(approvalState(expired, on), 'expired')
})

test('a switched-off app is said before anything about the draft', () => {
  assert.equal(approvalState(action('slack_brief', { message: 'Hi' }), { ...on, connectorEnabled: false }), 'off')
})

test('invoices and contracts are never part of a one-click or bulk approval', () => {
  assert.equal(approvalState(action('invoice_draft', { client: 'Acme', amount: 0 }), on), 'confirm')
  assert.equal(approvalState(action('contract_send', { signerEmail: 'a@b.co' }), on), 'confirm')
})

test('a sheet row without values needs a fix, and defaults n8n fills in are not called missing', () => {
  assert.deepEqual(missingDetails(action('sheet_row', { workflow: 'x' })), ['row'])
  assert.deepEqual(missingDetails(action('sheet_row', { values: ['a'] })), [])
  assert.deepEqual(missingDetails(action('drive_artifact', { content: 'Notes' })), [])
  assert.deepEqual(missingDetails(action('slack_brief', { message: 'Hi' })), [])
})

test('a kickoff needs a checklist and a list, and the saved list counts', () => {
  assert.deepEqual(missingDetails(action('clickup_kickoff', {}, { checklist: [] })), ['checklist', 'ClickUp list'])
  assert.deepEqual(missingDetails(action('clickup_kickoff', {}, { checklist: ['One'] }), '123'), [])
})
