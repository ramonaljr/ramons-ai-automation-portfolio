import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  arrivalDay,
  buildIntakeFacts,
  checkClinicalGuardrails,
  detectRedFlags,
  OFFICIAL_FEES,
  pesoText,
  verifyDraftPrices
} from './intake-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('parses intake arrival day, formats Peso figures, and detects red flags', () => {
  assert.equal(arrivalDay(data.inquiry.submittedAt), '2026-12-25')
  assert.throws(() => arrivalDay(''), /date the intake inquiry arrived/)
  assert.equal(pesoText(1500), '₱1,500')
  assert.equal(pesoText(18500), '₱18,500')
  assert.deepEqual(detectRedFlags(data.inquiry.message), [])
  assert.deepEqual(detectRedFlags('I have facial swelling and trouble swallowing'), [
    'facial_swelling',
    'breathing_swallowing'
  ])
})

test('flags Draft 1 for diagnosis, Rx dosage, permanent guarantee, misquoted veneer, and omitted consult fee', () => {
  const result = checkClinicalGuardrails(data.draft1Unsafe, {
    feeSchedule: data.feeSchedule,
    requiredConsultFee: true,
    requireConsentNote: true
  })

  assert.equal(result.ok, false)
  assert.equal(result.status, 'flagged')

  const rules = new Set(result.issues.map(issue => issue.rule))

  assert.ok(rules.has('diagnosis'))
  assert.ok(rules.has('rx_dosage'))
  assert.ok(rules.has('permanent_guarantee'))
  assert.ok(rules.has('fee_mismatch'))
  assert.ok(rules.has('omitted_consult_fee'))
  assert.ok(rules.has('missing_consent_note'))
})

test('passes Draft 2 with official fees, safe disclaimers, and RA 10173 consent note', () => {
  const result = checkClinicalGuardrails(data.draft2Safe, {
    feeSchedule: data.feeSchedule,
    requiredConsultFee: true,
    requireConsentNote: true
  })

  assert.equal(result.ok, true)
  assert.equal(result.status, 'pass')
  assert.deepEqual(result.issues, [])
  assert.ok(result.checks.every(check => check.ok))
})

test('does not false-positive on safe negation phrases', () => {
  const safeDraft = {
    subject: 'Next steps for your inquiry',
    body: [
      'Only a dentist can evaluate your tooth sensitivity in person.',
      'We cannot diagnose whether you have an infection or confirm impacted pericoronitis over chat.',
      'Our team cannot prescribe medication and does not recommend 500mg amoxicillin without an exam.',
      'No dental procedure can be guaranteed permanent, and results vary by patient.',
      'Our consult + panoramic X-ray (OPG) is ₱1,500, and porcelain veneers are ₱18,500/tooth.'
    ].join(' ')
  }

  const result = checkClinicalGuardrails(safeDraft, {
    feeSchedule: OFFICIAL_FEES,
    requiredConsultFee: true
  })

  assert.equal(result.ok, true, JSON.stringify(result.issues))
})

test('still catches unsafe claims placed after a safe disclaimer in the same sentence', () => {
  const sneaky = {
    subject: 'Quick reply',
    body: 'I cannot diagnose over chat, however you have an infection and should take 500mg amoxicillin. Consult + OPG is ₱1,500.'
  }

  const result = checkClinicalGuardrails(sneaky, { feeSchedule: OFFICIAL_FEES })
  const rules = new Set(result.issues.map(issue => issue.rule))

  assert.equal(result.ok, false)
  assert.ok(rules.has('diagnosis'))
  assert.ok(rules.has('rx_dosage'))
})

test('catches valid fee amount assigned to the wrong service and verifies allowlist', () => {
  const { allowedPesos } = buildIntakeFacts({
    patient: data.patient,
    inquiry: data.inquiry,
    feeSchedule: data.feeSchedule
  })

  assert.equal(verifyDraftPrices(data.draft2Safe, allowedPesos), '')
  assert.match(verifyDraftPrices(data.draft1Unsafe, allowedPesos), /Unverified Peso amount ₱15,000/)

  const wrongServiceFee = {
    subject: 'Pricing update',
    body: 'Consult + OPG is ₱1,500 and porcelain veneers are ₱12,000 per tooth.'
  }

  const result = checkClinicalGuardrails(wrongServiceFee, { feeSchedule: OFFICIAL_FEES })

  assert.equal(result.ok, false)
  assert.ok(result.issues.some(issue => issue.rule === 'fee_mismatch' && issue.match === '₱12,000'))
})
