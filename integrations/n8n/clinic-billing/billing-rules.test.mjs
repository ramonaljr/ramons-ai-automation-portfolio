import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  applyHmoCoverage,
  buildBillingFacts,
  calculateInvoiceLines,
  findDuplicateInvoices,
  validateLoa,
  verifyBillingStatementNumbers
} from './billing-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('calculates exact VAT-exempt clinical lines and 12% VAT cosmetic whitening math', () => {
  const result = calculateInvoiceLines(data.items)

  assert.equal(result.totals.baseTotal, 14000)
  assert.equal(result.totals.vatExemptBaseTotal, 4000)
  assert.equal(result.totals.vatableBaseTotal, 10000)
  assert.equal(result.totals.vatTotal, 1200)
  assert.equal(result.totals.grossTotal, 15200)

  const consult = result.lines.find(line => line.code === 'DEN-CONSULT-OPG')
  const prophy = result.lines.find(line => line.code === 'DEN-PROPHY-FLUOR')
  const whitening = result.lines.find(line => line.code === 'AES-WHITEN-LASER')

  assert.equal(consult.lineVat, 0)
  assert.equal(consult.lineGross, 1500)
  assert.match(consult.vatRule, /NIRC Sec\. 109\(G\)/)
  assert.equal(prophy.lineVat, 0)
  assert.equal(prophy.lineGross, 2500)
  assert.equal(whitening.lineVat, 1200)
  assert.equal(whitening.lineGross, 11200)
  assert.equal(whitening.hmoEligible, false)
  assert.equal(whitening.philHealthEligible, false)
})

test('applies Maxicare LOA-MAX-2026-0914 leaving P1,000 cap remaining and P11,200 patient balance', () => {
  const invoice = calculateInvoiceLines(data.items)
  const coverage = applyHmoCoverage(invoice, data.loa, data.patient.visitDate, data.providerCaps)

  assert.equal(coverage.loa.valid, true)
  assert.equal(coverage.loa.loaNumber, 'LOA-MAX-2026-0914')
  assert.equal(coverage.loa.annualCap, 5000)
  assert.equal(coverage.loa.coveredThisVisit, 4000)
  assert.equal(coverage.loa.capRemainingAfterVisit, 1000)
  assert.equal(coverage.totals.grossTotal, 15200)
  assert.equal(coverage.totals.hmoCoveredTotal, 4000)
  assert.equal(coverage.totals.patientBalance, 11200)
  assert.equal(coverage.totals.philHealthCoveredTotal, 0)
})

test('handles Medicard and Intellicare annual caps accurately', () => {
  const invoice = calculateInvoiceLines([
    ...data.items.slice(0, 2),
    {
      code: 'DEN-SURG-EXT',
      description: 'Surgical Extraction',
      category: 'clinical',
      qty: 1,
      unitPrice: 3000,
      vatExempt: true,
      hmoEligible: true,
      philHealthEligible: false
    }
  ])

  const medicard = applyHmoCoverage(
    invoice,
    { loaNumber: 'LOA-MED-100', provider: 'Medicard', status: 'active', validUntil: '2027-06-30', usedBeforeVisit: 1000 },
    '2026-12-25',
    data.providerCaps
  )

  assert.equal(medicard.loa.availableCap, 3500)
  assert.equal(medicard.totals.hmoCoveredTotal, 3500)
  assert.equal(medicard.totals.patientBalance, 3500)

  const intellicare = applyHmoCoverage(
    invoice,
    { loaNumber: 'LOA-INT-200', provider: 'Intellicare', status: 'active', validUntil: '2027-06-30', usedBeforeVisit: 0 },
    '2026-12-25',
    data.providerCaps
  )

  assert.equal(intellicare.loa.availableCap, 6000)
  assert.equal(intellicare.totals.hmoCoveredTotal, 6000)
  assert.equal(intellicare.totals.patientBalance, 1000)
})

test('rejects missing, inactive, unsupported, and expired LOAs', () => {
  assert.equal(validateLoa(null, '2026-12-25', data.providerCaps).valid, false)
  assert.match(validateLoa({ provider: 'Maxicare', validUntil: '2027-03-31' }, '2026-12-25', data.providerCaps).reason, /Missing LOA/)
  assert.match(
    validateLoa({ loaNumber: 'LOA-OLD-1', provider: 'Maxicare', status: 'active', validUntil: '2026-12-01' }, '2026-12-25', data.providerCaps).reason,
    /expired/
  )
  assert.match(
    validateLoa({ loaNumber: 'LOA-HOLD-1', provider: 'Maxicare', status: 'pending', validUntil: '2027-03-31' }, '2026-12-25', data.providerCaps).reason,
    /not active/
  )
  assert.match(
    validateLoa({ loaNumber: 'LOA-UNK-1', provider: 'OtherHMO', status: 'active', validUntil: '2027-03-31' }, '2026-12-25', data.providerCaps).reason,
    /Unsupported HMO/
  )

  const invoice = calculateInvoiceLines(data.items)
  const expiredCoverage = applyHmoCoverage(
    invoice,
    { loaNumber: 'LOA-OLD-1', provider: 'Maxicare', status: 'active', validUntil: '2026-12-01' },
    '2026-12-25',
    data.providerCaps
  )

  assert.equal(expiredCoverage.totals.hmoCoveredTotal, 0)
  assert.equal(expiredCoverage.totals.patientBalance, 15200)
})

test('detects duplicate QBO invoices by invoice number and patient-visit-amount key', () => {
  const result = findDuplicateInvoices(data.incomingInvoices, data.existingQboInvoices)

  assert.equal(result.uniqueInvoices.length, 1)
  assert.equal(result.uniqueInvoices[0].invoiceNumber, 'KDC-INV-2026-0418')
  assert.equal(result.duplicates.length, 1)
  assert.equal(result.duplicates[0].duplicateOf, 'QBO-INV-8810')

  const nearDup = findDuplicateInvoices(
    [{ invoiceNumber: 'KDC-INV-2026-0410-DUP', patientId: 'KDC-2026-0402', visitDate: '2026-12-20', grossTotal: 4000 }],
    data.existingQboInvoices
  )

  assert.equal(nearDup.duplicates.length, 1)
  assert.match(nearDup.duplicates[0].reason, /Same patient, visit date, and gross amount/)
})

test('verifies AI billing statement numbers against computed facts', () => {
  const invoice = calculateInvoiceLines(data.items)
  const coverage = applyHmoCoverage(invoice, data.loa, data.patient.visitDate, data.providerCaps)
  const duplicateResult = findDuplicateInvoices(data.incomingInvoices, data.existingQboInvoices)
  const { allowedPesos, allowedPercents } = buildBillingFacts({ patient: data.patient, coverageResult: coverage, duplicateResult })

  const goodStatement = {
    headline: 'Total ₱15,200 | Maxicare ₱4,000 | Patient balance ₱11,200',
    summary: 'Dental consult + OPG (₱1,500) and prophylaxis (₱2,500) are VAT-exempt and covered by LOA-MAX-2026-0914 (₱5,000 annual cap, ₱1,000 remaining).',
    lineNotes: ['Laser teeth whitening is ₱10,000 plus 12% VAT (₱1,200) = ₱11,200, excluded from HMO and PhilHealth.'],
    disclosures: ['Zero PhilHealth deduction applies to elective cosmetic aesthetics.']
  }

  assert.equal(verifyBillingStatementNumbers(goodStatement, allowedPesos, allowedPercents), '')

  const badStatement = {
    ...goodStatement,
    summary: goodStatement.summary + ' An unverified facility fee of ₱950 was added.'
  }

  assert.match(verifyBillingStatementNumbers(badStatement, allowedPesos, allowedPercents), /Unverified Peso amount ₱950/)
})
