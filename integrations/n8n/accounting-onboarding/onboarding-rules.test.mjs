import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  arrivalDay,
  buildOnboardingFacts,
  checkConflictAndKyc,
  computeFeeAndVat,
  isValidTin,
  pesoText,
  verifyProposalNumbers
} from './onboarding-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('parses arrival date and validates Philippine TIN format', () => {
  assert.equal(arrivalDay(data.request.submittedAt), '2026-12-25')
  assert.throws(() => arrivalDay(''), /date the onboarding form arrived/)
  assert.equal(isValidTin('009-482-115-000'), true)
  assert.equal(isValidTin('009482115000'), false)
  assert.equal(isValidTin('12-345-678-000'), false)
  assert.equal(pesoText(100800), '₱100,800')
  assert.equal(pesoText(1250.5), '₱1,250.50')
})

test('computes exact 12% VAT fee breakdown and 50% onboarding retainer', () => {
  const fee = computeFeeAndVat(data.request.requestedServices, data.rateCard)

  assert.equal(fee.subtotalExVat, 90000)
  assert.equal(fee.vatRatePercent, 12)
  assert.equal(fee.vatAmount, 10800)
  assert.equal(fee.grossTotal, 100800)
  assert.equal(fee.retainerRatePercent, 50)
  assert.equal(fee.retainerAmount, 50400)
  assert.equal(fee.balanceAfterRetainer, 50400)
  assert.equal(fee.lines.length, 3)
  assert.equal(fee.lines[0].lineTotalExVat, 54000)
})

test('rejects unknown services, empty service list, or invalid quantities', () => {
  assert.throws(() => computeFeeAndVat([], data.rateCard), /At least one accounting service/)
  assert.throws(() => computeFeeAndVat([{ service: 'Audit Assurance', qty: 1 }], data.rateCard), /No fee rate is listed/)
  assert.throws(
    () => computeFeeAndVat([{ service: 'Monthly Bookkeeping & AP/AR', qty: 0 }], data.rateCard),
    /whole number of 1 or more/
  )
  assert.throws(() => computeFeeAndVat(data.request.requestedServices, data.rateCard, { vatRate: 0.9 }), /VAT rate/)
})

test('passes conflict and KYC checks for Harbourline Roasters Inc.', () => {
  const result = checkConflictAndKyc(data.request, data.existingClients, data.requiredKycDocs)

  assert.equal(result.status, 'clear')
  assert.equal(result.tinFormatOk, true)
  assert.equal(result.conflicts.length, 0)
  assert.equal(result.missingDocs.length, 0)
  assert.equal(result.kycComplete, true)
  assert.ok(result.checks.every(check => check.ok))
})

test('flags TIN collisions, normalized name matches, shared directors, and missing KYC docs', () => {
  const tinConflict = checkConflictAndKyc(
    { ...data.request, tin: '008-112-304-000' },
    data.existingClients,
    data.requiredKycDocs
  )

  assert.equal(tinConflict.status, 'flagged')
  assert.equal(tinConflict.conflicts[0].type, 'tin_match')

  const nameConflict = checkConflictAndKyc(
    { ...data.request, companyName: 'Manila Bean Trading' },
    data.existingClients,
    data.requiredKycDocs
  )

  assert.equal(nameConflict.status, 'flagged')
  assert.equal(nameConflict.conflicts[0].type, 'name_match')

  const directorConflict = checkConflictAndKyc(
    { ...data.request, directors: ['Marco Santos', 'Grace Lim'] },
    data.existingClients,
    data.requiredKycDocs
  )

  assert.equal(directorConflict.status, 'flagged')
  assert.equal(directorConflict.conflicts[0].type, 'shared_director')

  const missingKyc = checkConflictAndKyc(
    { ...data.request, kycDocuments: ['SEC Certificate of Registration'] },
    data.existingClients,
    data.requiredKycDocs
  )

  assert.equal(missingKyc.status, 'flagged')
  assert.equal(missingKyc.kycComplete, false)
  assert.equal(missingKyc.missingDocs.length, 3)
})

test('verifies AI proposal Peso amounts and percentages and blocks invented figures', () => {
  const fee = computeFeeAndVat(data.request.requestedServices, data.rateCard)
  const conflict = checkConflictAndKyc(data.request, data.existingClients, data.requiredKycDocs)
  const { allowedPesos, allowedPercents } = buildOnboardingFacts({
    request: data.request,
    feeSummary: fee,
    conflictResult: conflict
  })

  const goodProposal = {
    subject: 'Engagement proposal for Harbourline Roasters Inc.',
    body: 'Professional fees total ₱90,000 before tax plus 12% VAT of ₱10,800, for a gross total of ₱100,800. A 50% onboarding retainer of ₱50,400 starts work.',
    highlights: ['Monthly Bookkeeping & AP/AR: ₱18,000/month (₱54,000 for 3 months).', 'Gross total: PHP 100,800.']
  }

  assert.equal(verifyProposalNumbers(goodProposal, allowedPesos, allowedPercents), '')

  const badPeso = {
    ...goodProposal,
    body: goodProposal.body + ' An optional rush fee of ₱15,000 may apply.'
  }

  assert.match(verifyProposalNumbers(badPeso, allowedPesos, allowedPercents), /Unverified Peso amount ₱15,000/)

  const badPercent = {
    ...goodProposal,
    highlights: ['Early payment discount of 5% available.']
  }

  assert.match(verifyProposalNumbers(badPercent, allowedPesos, allowedPercents), /Unverified percentage 5%/)
})
