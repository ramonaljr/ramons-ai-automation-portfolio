import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  checkTaxMemo,
  computeEarCap,
  computeEwt1601EQ,
  computeIncomeTax1702Q,
  computeVat2550Q,
  evaluateTaxPack
} from './taxation-rules.mjs'

const sample = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('RR 10-2002 EAR cap for Harbourline goods sales caps P85,000 at P16,000 and disallows P69,000', () => {
  const ear = computeEarCap({
    businessType: 'goods',
    netSales: 3200000,
    claimedEar: 85000,
    rules: sample.taxRules
  })

  assert.equal(ear.capRate, 0.005)
  assert.equal(ear.maxDeductible, 16000)
  assert.equal(ear.deductible, 16000)
  assert.equal(ear.disallowed, 69000)
})

test('RR 10-2002 EAR cap uses 1.00% for sellers of services', () => {
  const ear = computeEarCap({
    businessType: 'services',
    netSales: 3200000,
    claimedEar: 25000,
    rules: sample.taxRules
  })

  assert.equal(ear.capRate, 0.01)
  assert.equal(ear.maxDeductible, 32000)
  assert.equal(ear.deductible, 25000)
  assert.equal(ear.disallowed, 0)
})

test('RR 10-2002 rejects invalid businessType or negative sales', () => {
  assert.throws(() => computeEarCap({ businessType: 'mixed', netSales: 1000, claimedEar: 100 }), /goods.*services/)
  assert.throws(() => computeEarCap({ businessType: 'goods', netSales: -1, claimedEar: 100 }), /non-negative/)
})

test('BIR Form 2550Q enforces EOPT Act (RA 11976) and disallows P4,800 Input VAT on non-VAT receipts', () => {
  const vat = computeVat2550Q({
    netSales: sample.q3Figures.netSalesOfGoods,
    purchases: sample.q3Figures.vatablePurchases,
    vatRate: 0.12
  })

  assert.equal(vat.outputVat, 384000)
  assert.equal(vat.validInputVat, 228000)
  assert.equal(vat.disallowedInputVat, 4800)
  assert.equal(vat.netVatPayable, 156000)
  assert.equal(vat.validLines.length, 3)
  assert.equal(vat.disallowedLines.length, 2)
})

test('BIR Form 0619-E / 1601-EQ validates all ATC rates and Form 2307 support', () => {
  const ewt = computeEwt1601EQ({
    ewtLines: sample.q3Figures.ewtLines,
    atcRates: sample.atcRates
  })

  assert.equal(ewt.allValid, true)
  assert.equal(ewt.totalExpected, 19000)
  assert.equal(ewt.totalWithheld, 19000)
  assert.deepEqual(ewt.byMonth, {
    '2026-07': 4000,
    '2026-08': 9000,
    '2026-09': 6000
  })
})

test('BIR Form 1601-EQ flags unknown ATC, rate mismatch, and missing Form 2307', () => {
  const bad = computeEwt1601EQ({
    ewtLines: [
      { month: '2026-07', payee: 'Vendor A', atc: 'WC999', incomePayment: 10000, withheldAmount: 500, hasForm2307: true },
      { month: '2026-08', payee: 'Vendor B', atc: 'WC158', incomePayment: 100000, withheldAmount: 2000, hasForm2307: false }
    ],
    atcRates: sample.atcRates
  })

  assert.equal(bad.allValid, false)
  assert.equal(bad.issues.length, 3)
  assert.match(bad.issues[0], /Unknown ATC code WC999/)
  assert.match(bad.issues[1], /expected 5000 at 5%, got 2000/)
  assert.match(bad.issues[2], /missing BIR Form 2307/)
})

test('BIR Form 1702Q applies CREATE Act 20% MSME RCIT vs 2% MCIT for Harbourline', () => {
  const ear = computeEarCap({
    businessType: sample.client.businessType,
    netSales: sample.q3Figures.netSalesOfGoods,
    claimedEar: sample.q3Figures.claimedEarExpense,
    rules: sample.taxRules
  })
  const tax = computeIncomeTax1702Q({
    netSales: sample.q3Figures.netSalesOfGoods,
    costOfSales: sample.q3Figures.costOfSales,
    otherAllowableOpex: sample.q3Figures.otherAllowableOpex,
    deductibleEar: ear.deductible,
    totalAssetsExclLand: sample.client.totalAssetsExclLand,
    mcitApplicable: true,
    creditableWithholding2307: sample.client.creditableWithholding2307,
    rules: sample.taxRules
  })

  assert.equal(tax.isMsme, true)
  assert.equal(tax.rcitRate, 0.2)
  assert.equal(tax.grossIncome, 1400000)
  assert.equal(tax.totalAllowableDeductions, 731000)
  assert.equal(tax.netTaxableIncome, 669000)
  assert.equal(tax.rcit, 133800)
  assert.equal(tax.mcit, 28000)
  assert.equal(tax.taxDueBasis, 'RCIT')
  assert.equal(tax.incomeTaxDue, 133800)
  assert.equal(tax.netIncomeTaxPayable, 115800)
})

test('BIR Form 1702Q switches to MCIT when 2% gross income exceeds RCIT', () => {
  const tax = computeIncomeTax1702Q({
    netSales: 4000000,
    costOfSales: 2000000,
    otherAllowableOpex: 1950000,
    deductibleEar: 0,
    totalAssetsExclLand: 10000000,
    mcitApplicable: true,
    creditableWithholding2307: 5000,
    rules: sample.taxRules
  })

  assert.equal(tax.grossIncome, 2000000)
  assert.equal(tax.netTaxableIncome, 50000)
  assert.equal(tax.rcit, 10000)
  assert.equal(tax.mcit, 40000)
  assert.equal(tax.taxDueBasis, 'MCIT')
  assert.equal(tax.netIncomeTaxPayable, 35000)
})

test('BIR Form 1702Q uses 25% standard RCIT above MSME thresholds', () => {
  const tax = computeIncomeTax1702Q({
    netSales: 12000000,
    costOfSales: 4000000,
    otherAllowableOpex: 2000000,
    deductibleEar: 60000,
    totalAssetsExclLand: 120000000,
    mcitApplicable: true,
    creditableWithholding2307: 0,
    rules: sample.taxRules
  })

  assert.equal(tax.isMsme, false)
  assert.equal(tax.rcitRate, 0.25)
  assert.equal(tax.netTaxableIncome, 5940000)
  assert.equal(tax.rcit, 1485000)
})

test('evaluateTaxPack flags the two Harbourline Q3 issues (EAR cap and non-VAT input VAT)', () => {
  const pack = evaluateTaxPack(sample)

  assert.equal(pack.ear.disallowed, 69000)
  assert.equal(pack.vat.disallowedInputVat, 4800)
  assert.equal(pack.ewt.allValid, true)
  assert.equal(pack.checks[0].ok, false)
  assert.equal(pack.checks[1].ok, false)
  assert.equal(pack.checks[2].ok, true)
  assert.equal(pack.checks[3].ok, true)
})

test('checkTaxMemo passes a verified memo and rejects stray peso amounts or audit guarantees', () => {
  const pack = evaluateTaxPack(sample)
  const goodMemo = {
    subject: '2026-Q3 BIR Tax Pack Review: Harbourline Roasters Inc.',
    body:
      'For 2026-Q3 on net sales of PHP 3,200,000, the RR 10-2002 EAR cap limits deductions to PHP 16,000, so PHP 69,000 of the PHP 85,000 claimed is disallowed. Under the EOPT Act (RA 11976), PHP 4,800 of input VAT on PHP 40,000 non-VAT receipts is disallowed, leaving net VAT payable of PHP 156,000 on BIR Form 2550Q. Total EWT on BIR Form 1601-EQ is PHP 19,000. On BIR Form 1702Q, 20% MSME RCIT is PHP 133,800 (vs 2% MCIT of PHP 28,000), leaving PHP 115,800 net income tax payable after PHP 18,000 in 2307 credits.',
    citedForms: ['2550Q', '0619-E', '1601-EQ', '2307', '1702Q'],
    keyFigures: [
      { label: 'Max deductible EAR', amount: 16000 },
      { label: 'Disallowed EAR', amount: 69000 },
      { label: 'Disallowed Input VAT', amount: 4800 },
      { label: 'Net VAT Payable (2550Q)', amount: 156000 },
      { label: 'Total EWT (1601-EQ)', amount: 19000 },
      { label: 'Net Income Tax Payable (1702Q)', amount: 115800 }
    ]
  }

  assert.equal(checkTaxMemo(goodMemo, pack), '')

  const badMemo = {
    ...goodMemo,
    body: goodMemo.body + ' We guarantee zero BIR audit and you can deduct an extra PHP 12,345.',
    keyFigures: [{ label: 'Bogus', amount: 99999 }]
  }
  const issues = checkTaxMemo(badMemo, pack)

  assert.match(issues, /BIR audit guarantee claim/)
  assert.match(issues, /Unverified peso amount.*12,345/)
  assert.match(issues, /Bogus.*99999/)
})
