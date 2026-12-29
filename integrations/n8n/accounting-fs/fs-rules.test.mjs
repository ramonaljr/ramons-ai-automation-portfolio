import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  buildAuditReportDraft,
  buildFsFacts,
  buildNotesToFs,
  buildPfrsFsPack,
  checkBsEquationAndVariances,
  tieOutTrialBalance,
  verifyCommentaryNumbers
} from './fs-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('ties out the Q3 trial balance exact peso-for-peso (DR = CR)', () => {
  const tieOut = tieOutTrialBalance(data.trialBalance)

  assert.equal(tieOut.balanced, true)
  assert.equal(tieOut.totalDebits, 7394000)
  assert.equal(tieOut.totalCredits, 7394000)
  assert.equal(tieOut.difference, 0)
  assert.equal(tieOut.byType.asset, 4478000)
  assert.equal(tieOut.byType.liability, 1430000)
  assert.equal(tieOut.byType.revenue, 3200000)
})

test('catches an unbalanced trial balance and refuses to build an FS pack', () => {
  const broken = data.trialBalance.map((row, index) => (index === 0 ? { ...row, debit: row.debit + 500 } : row))
  const tieOut = tieOutTrialBalance(broken)
  const bsCheck = checkBsEquationAndVariances(broken, data.priorBalances)

  assert.equal(tieOut.balanced, false)
  assert.equal(tieOut.difference, 500)
  assert.throws(
    () =>
      buildPfrsFsPack({
        entity: data.entity,
        period: data.period,
        periodEnd: data.periodEnd,
        framework: data.framework,
        tieOut,
        bsCheck,
        rows: broken
      }),
    /trial balance is out of balance/
  )
})

test('verifies balance sheet equation A = L + E and flags variances above 15%', () => {
  const bsCheck = checkBsEquationAndVariances(data.trialBalance, data.priorBalances, { thresholdPercent: 15 })

  assert.equal(bsCheck.equationBalanced, true)
  assert.equal(bsCheck.totalAssets, 4478000)
  assert.equal(bsCheck.totalLiabilities, 1430000)
  assert.equal(bsCheck.endingEquity, 3048000)
  assert.equal(bsCheck.liabilitiesAndEquity, 4478000)
  assert.equal(bsCheck.grossProfit, 1280000)
  assert.equal(bsCheck.netIncome, 284000)

  const flaggedCodes = bsCheck.flaggedVariances.map(item => item.code).sort()

  assert.deepEqual(flaggedCodes, ['1010', '4010', '6050'])
})

test('builds complete PFRS for SMEs FS pack and draft email', () => {
  const tieOut = tieOutTrialBalance(data.trialBalance)
  const bsCheck = checkBsEquationAndVariances(data.trialBalance, data.priorBalances)
  const pack = buildPfrsFsPack({
    entity: data.entity,
    period: data.period,
    periodEnd: data.periodEnd,
    framework: data.framework,
    tieOut,
    bsCheck,
    rows: data.trialBalance
  })

  assert.equal(pack.grossMarginPercent, 40)
  assert.equal(pack.netMarginPercent, 8.9)
  assert.equal(pack.statements.statementOfFinancialPosition.totalAssets, pack.statements.statementOfFinancialPosition.totalLiabilitiesAndEquity)
  assert.match(pack.draftEmail.subject, /PFRS for SMEs Financial Statements Pack/)
  assert.match(pack.draftEmail.body, /₱7,394,000 DR = ₱7,394,000 CR/)
  assert.match(pack.draftEmail.body, /Not yet filed with BIR or SEC/)
})

test('verifies AI FS commentary peso-for-peso and blocks any unverified figure', () => {
  const tieOut = tieOutTrialBalance(data.trialBalance)
  const bsCheck = checkBsEquationAndVariances(data.trialBalance, data.priorBalances)
  const pack = buildPfrsFsPack({
    entity: data.entity,
    period: data.period,
    periodEnd: data.periodEnd,
    framework: data.framework,
    tieOut,
    bsCheck,
    rows: data.trialBalance
  })
  const { allowedPesos, allowedPercents } = buildFsFacts(pack)

  const goodCommentary = {
    headline: 'Harbourline Roasters Q3 revenue rose 17.6% to ₱3,200,000 with 8.9% net margin',
    summary: 'Trial balance tied at ₱7,394,000. Total assets of ₱4,478,000 equal liabilities of ₱1,430,000 plus equity of ₱3,048,000. Gross profit was ₱1,280,000 (40% margin) and net income reached ₱284,000.',
    highlights: ['Cash increased ₱240,000 (+20.3%) to ₱1,420,000.'],
    watchItems: ['Meals and Entertainment (EAR) jumped 123.7% from ₱38,000 to ₱85,000, above the 15% review threshold.']
  }

  assert.equal(verifyCommentaryNumbers(goodCommentary, allowedPesos, allowedPercents), '')

  const badPeso = {
    ...goodCommentary,
    highlights: ['Forecasted Q4 revenue is ₱3,900,000.']
  }

  assert.match(verifyCommentaryNumbers(badPeso, allowedPesos, allowedPercents), /Unverified Peso amount ₱3,900,000/)

  const badPercent = {
    ...goodCommentary,
    watchItems: ['Operating expenses may drop 12% next quarter.']
  }

  assert.match(verifyCommentaryNumbers(badPercent, allowedPesos, allowedPercents), /Unverified percentage 12%/)
})

test('buildNotesToFs produces structured Notes 1 to 11 tied to exact Peso balances', () => {
  const tieOut = tieOutTrialBalance(data.trialBalance)
  const bsCheck = checkBsEquationAndVariances(data.trialBalance, data.priorBalances)
  const pack = buildPfrsFsPack({
    entity: data.entity,
    period: data.period,
    periodEnd: data.periodEnd,
    framework: data.framework,
    tieOut,
    bsCheck,
    rows: data.trialBalance,
    isCorporation: data.isCorporation,
    secRegNo: data.secRegNo,
    annualizedSales: data.annualizedSales
  })

  assert.equal(pack.notesToFs.length, 11)
  assert.deepEqual(
    pack.notesToFs.map(n => n.noteNumber),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  )
  assert.equal(pack.notesToFs[2].title, 'Cash and Cash Equivalents')
  assert.equal(pack.notesToFs[2].amount, 1420000)
  assert.equal(pack.notesToFs[7].amount, 3048000)
  assert.match(pack.notesToFs[9].disclosure, /RR 10-2002/)
  assert.match(pack.notesToFs[10].disclosure, /CREATE Act/)
  assert.equal(pack.statements.statementOfCashFlows.endingCashAndEquivalents, 1420000)
  assert.equal(pack.statements.statementOfChangesInEquity.endingEquity, 3048000)

  const standaloneNotes = buildNotesToFs(pack, { secRegNo: data.secRegNo })

  assert.equal(standaloneNotes.length, 11)
})

test('buildAuditReportDraft enforces Audited FS threshold and unqualified vs qualified opinions', () => {
  const tieOut = tieOutTrialBalance(data.trialBalance)
  const bsCheck = checkBsEquationAndVariances(data.trialBalance, data.priorBalances)
  const pack = buildPfrsFsPack({
    entity: data.entity,
    period: data.period,
    periodEnd: data.periodEnd,
    framework: data.framework,
    tieOut,
    bsCheck,
    rows: data.trialBalance
  })

  const unqualified = buildAuditReportDraft(pack, {
    isCorporation: true,
    annualizedSales: 12800000,
    scopeLimitations: []
  })

  assert.equal(unqualified.requiresAuditedFs, true)
  assert.equal(unqualified.auditReport.status, 'DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW')
  assert.equal(unqualified.auditReport.opinionType, 'unqualified')
  assert.match(unqualified.smr.status, /Not yet signed or filed/)
  assert.match(unqualified.auditReport.signOffGate, /External Auditor CPA signature/)

  const qualified = buildAuditReportDraft(pack, {
    isCorporation: false,
    annualizedSales: 4500000,
    scopeLimitations: ['Year-end physical inventory count was not observed']
  })

  assert.equal(qualified.requiresAuditedFs, true)
  assert.equal(qualified.auditReport.opinionType, 'qualified')
  assert.match(qualified.auditReport.opinionParagraph, /Qualified Opinion/)

  const belowThreshold = buildAuditReportDraft(pack, {
    isCorporation: false,
    annualizedSales: 1800000,
    scopeLimitations: []
  })

  assert.equal(belowThreshold.requiresAuditedFs, false)
})

test('verifyCommentaryNumbers rejects premature audit sign-off or BIR/SEC filing claims', () => {
  const tieOut = tieOutTrialBalance(data.trialBalance)
  const bsCheck = checkBsEquationAndVariances(data.trialBalance, data.priorBalances)
  const pack = buildPfrsFsPack({
    entity: data.entity,
    period: data.period,
    periodEnd: data.periodEnd,
    framework: data.framework,
    tieOut,
    bsCheck,
    rows: data.trialBalance
  })
  const { allowedPesos, allowedPercents } = buildFsFacts(pack)

  const signedClaim = {
    headline: 'FS Pack Ready',
    summary: 'The audit report signed today and filed with BIR.',
    notesHighlights: ['Notes 1 to 11 prepared.'],
    auditReadinessNotes: ['Guaranteed zero BIR audit.']
  }
  const issues = verifyCommentaryNumbers(signedClaim, allowedPesos, allowedPercents)

  assert.match(issues, /Audit Report is already signed/)
  assert.match(issues, /already filed with BIR\/SEC/)
  assert.match(issues, /BIR audit guarantee claim/)
})
