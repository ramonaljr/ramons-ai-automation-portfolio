import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import ts from 'typescript'

const source = readFileSync(new URL('../src/lib/mission-control/email-draft.ts', import.meta.url), 'utf8')
const lib = {}

const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }

new Function('exports', ts.transpileModule(source, { compilerOptions }).outputText)(lib)

const { checkEmailDraft, emailDraftPayload, findPlaceholders, leadEmailFromSource, parseEmailDraftEdit } = lib
const lead = 'New lead 1: name Owner, company Acme Dental, email hello@acme-dental.co.uk, domain unknown, channel Cold email.'
const noEmail = 'New lead 1: name Moiz, company Brook Dental, email unknown, domain unknown, channel Website contact form.'
const good = { subject: 'A quick idea', body: 'Hi there,\n\nA short note.\n\nRamon' }

test('the lead address comes from the lead record, and "unknown" is not an address', () => {
  assert.equal(leadEmailFromSource(lead), 'hello@acme-dental.co.uk')
  assert.equal(leadEmailFromSource(noEmail), null)
  assert.equal(leadEmailFromSource(null), null)
})

test('a draft addressed to "owner review" goes to the lead instead', () => {
  const check = checkEmailDraft({ payload: good, destination: 'owner review' }, lead)

  assert.equal(check.recipient, 'hello@acme-dental.co.uk')
  assert.equal(check.ready, true)
})

test('the lead record wins over an address an agent made up', () => {
  assert.equal(checkEmailDraft({ payload: { ...good, to: 'owner@acme.com' } }, lead).recipient, 'hello@acme-dental.co.uk')
})

test('an address that is not in the lead record needs Ramon to confirm it', () => {
  const invented = checkEmailDraft({ payload: good, destination: 'sales-execution@company.com' }, noEmail)

  assert.deepEqual(invented.problems, ['unknown_recipient'])
  const confirmed = checkEmailDraft({ payload: { ...good, recipient: 'moiz@brook.co.uk', ownerConfirmed: true } }, noEmail)

  assert.equal(confirmed.recipient, 'moiz@brook.co.uk')
  assert.equal(confirmed.ready, true)
})

test('no usable address, an empty body or a bad subject blocks approval', () => {
  assert.deepEqual(checkEmailDraft({ payload: good, destination: 'Ramon' }, noEmail).problems, ['no_recipient'])
  assert.deepEqual(checkEmailDraft({ payload: { subject: 'Hi' } }, lead).problems, ['no_body'])
  assert.deepEqual(checkEmailDraft({ payload: { subject: 'a\nBcc: x@y.co', body: 'Hi' } }, lead).problems, ['no_subject'])
  assert.deepEqual(checkEmailDraft({ payload: 'text', destination: null }, null).problems, ['no_recipient', 'no_subject', 'no_body'])
})

test('placeholders are found once each, and ordinary text is left alone', () => {
  assert.deepEqual(findPlaceholders('Hi [Owner’s Name],', 'From [Your Name] {{phone}} [Your Name]'), [
    '[Owner’s Name]',
    '[Your Name]',
    '{{phone}}'
  ])
  assert.deepEqual(findPlaceholders('Item [1] costs 5 < 6 and 7 > 2'), [])
  assert.equal(checkEmailDraft({ payload: { ...good, body: 'Hi [Owner name]' } }, lead).ready, false)
})

test('only the checked fields are dispatched', () => {
  const payload = { ...good, to: 'x@y.co', leadId: '1', sendAllowed: true, cc: 'not an email', threadId: ' t1 ' }

  assert.deepEqual(emailDraftPayload(checkEmailDraft({ payload }, lead), payload), {
    recipient: 'hello@acme-dental.co.uk',
    ...good,
    threadId: 't1'
  })
})

test('an edit needs a real address, subject and message', () => {
  assert.ok('error' in parseEmailDraftEdit({ ...good, recipient: 'Ellen' }))
  assert.ok('error' in parseEmailDraftEdit({ recipient: 'a@b.co', subject: '', body: 'x' }))
  assert.deepEqual(parseEmailDraftEdit({ recipient: ' a@b.co ', subject: ' s ', body: ' b ' }), {
    edit: { recipient: 'a@b.co', subject: 's', body: 'b' }
  })
})
