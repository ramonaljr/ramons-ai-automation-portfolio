import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  buildBookkeepingFacts,
  buildLedgerSyncBatch,
  checkEoptVatAndAtc,
  findDuplicateBills,
  verifyCodingNotesNumbers
} from './bookkeeping-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('detects exact posted duplicate bill and keeps unique bills', () => {
  const result = findDuplicateBills(data.incomingBills, data.existingBills)

  assert.equal(result.uniqueBills.length, 4)
  assert.equal(result.duplicates.length, 1)
  assert.equal(result.duplicates[0].invoiceNumber, 'SI-8820')
  assert.equal(result.duplicates[0].duplicateOf, 'BILL-2026-082')
  assert.equal(result.duplicates[0].grossAmount, 44800)
})

test('detects same-batch duplicates and vendor-date-amount near-duplicates', () => {
  const result = findDuplicateBills(
    [
      { vendor: 'Alpha Roasters', invoiceNumber: 'SI-1', billDate: '2026-09-10', grossAmount: 11200 },
      { vendor: 'alpha roasters', invoiceNumber: 'SI-1', billDate: '2026-09-10', grossAmount: 11200 },
      { vendor: 'Alpha Roasters', invoiceNumber: 'SI-1-REVISED', billDate: '2026-09-10', grossAmount: 11200 }
    ],
    []
  )

  assert.equal(result.uniqueBills.length, 1)
  assert.equal(result.duplicates.length, 2)
  assert.match(result.duplicates[0].reason, /Exact vendor and invoice number/)
  assert.match(result.duplicates[1].reason, /Same vendor, bill date, and gross amount/)
})

test('enforces EOPT Act RA 11976 input VAT rule and computes BIR ATC EWT', () => {
  const { uniqueBills } = findDuplicateBills(data.incomingBills, data.existingBills)
  const eopt = checkEoptVatAndAtc(uniqueBills, data.atcTable)

  assert.equal(eopt.totals.billCount, 4)
  assert.equal(eopt.totals.totalGross, 488000)
  assert.equal(eopt.totals.totalNetExVat, 440000)
  assert.equal(eopt.totals.totalValidInputVat, 48000)
  assert.equal(eopt.totals.totalDisallowedInputVat, 4800)
  assert.equal(eopt.totals.totalEwt, 8000)
  assert.equal(eopt.totals.totalNetPayable, 480000)

  const catering = eopt.checkedBills.find(bill => bill.invoiceNumber === 'NVR-0218')

  assert.equal(catering.validInputVat, 0)
  assert.equal(catering.disallowedInputVat, 4800)
  assert.equal(catering.eoptCompliant, false)

  const lease = eopt.checkedBills.find(bill => bill.invoiceNumber === 'SI-1109')

  assert.equal(lease.atcCode, 'WC100')
  assert.equal(lease.ewtAmount, 5000)
})

test('rejects unknown ATC codes and builds balanced DR = CR ledger preview', () => {
  const { uniqueBills } = findDuplicateBills(data.incomingBills, data.existingBills)

  assert.throws(
    () => checkEoptVatAndAtc([{ ...uniqueBills[0], atcCode: 'WC999' }], data.atcTable),
    /Unknown BIR ATC code WC999/
  )

  const eopt = checkEoptVatAndAtc(uniqueBills, data.atcTable)
  const batch = buildLedgerSyncBatch(eopt.checkedBills, data.chartOfAccounts)

  assert.equal(batch.balanced, true)
  assert.equal(batch.difference, 0)
  assert.equal(batch.totalDebits, 488000)
  assert.equal(batch.totalCredits, 488000)

  assert.throws(
    () => buildLedgerSyncBatch([{ ...eopt.checkedBills[0], accountCode: '9999' }], data.chartOfAccounts),
    /Unknown account code 9999/
  )
})

test('verifies AI coding notes numbers and catches invented amounts or percentages', () => {
  const dupResult = findDuplicateBills(data.incomingBills, data.existingBills)
  const eoptResult = checkEoptVatAndAtc(dupResult.uniqueBills, data.atcTable)
  const syncBatch = buildLedgerSyncBatch(eoptResult.checkedBills, data.chartOfAccounts)
  const { allowedPesos, allowedPercents } = buildBookkeepingFacts({
    client: data.client,
    duplicateResult: dupResult,
    eoptResult,
    syncBatch
  })

  const goodNotes = {
    headline: 'Q3 close batch balanced at ₱488,000 with 1 duplicate held back',
    summary: 'Valid input VAT under EOPT is ₱48,000 (12% VAT invoices). EWT totals ₱8,000, leaving net payable of ₱480,000.',
    codingNotes: ['Lease SI-1109 coded to 6030 with WC100 (5% EWT: ₱5,000).'],
    watchItems: [
      'Duplicate bill SI-8820 (₱44,800) was excluded.',
      'Non-VAT receipt NVR-0218 (₱40,000) earned ₱0 input VAT; ₱4,800 was disallowed.'
    ]
  }

  assert.equal(verifyCodingNotesNumbers(goodNotes, allowedPesos, allowedPercents), '')

  const badNotes = {
    ...goodNotes,
    watchItems: ['An unverified bank fee of ₱9,500 appeared.']
  }

  assert.match(verifyCodingNotesNumbers(badNotes, allowedPesos, allowedPercents), /Unverified Peso amount ₱9,500/)

  const badPct = {
    ...goodNotes,
    summary: goodNotes.summary + ' Effective tax rate hit 18%.'
  }

  assert.match(verifyCodingNotesNumbers(badPct, allowedPesos, allowedPercents), /Unverified percentage 18%/)
})
