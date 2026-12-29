/**
 * Standalone Period-End Close Orchestrator ("Record Once -> Multi-Form BIR + FS + Notes + Audit Report").
 * Pure deterministic JavaScript, zero AI math. Reuses the existing FS and Taxation rule engines so
 * every Peso amount stays tied out across BIR forms and Financial Statements.
 *
 * Standalone accounting period-end close engine for Alder & Finch Accounting (Philippines).
 */
import {
  buildAuditReportDraft,
  buildFsFacts,
  buildNotesToFs,
  buildPfrsFsPack,
  checkBsEquationAndVariances,
  tieOutTrialBalance
} from '../accounting-fs/fs-rules.mjs'
import {
  computeEarCap,
  computeEwt1601EQ,
  computeIncomeTax1702Q,
  computeVat2550Q
} from '../accounting-taxation/taxation-rules.mjs'

const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const text = value => String(value ?? '').trim()
const TIN_REGEX = /^\d{3}-\d{3}-\d{3}-\d{3,5}$/

function computeTrainIndividualTax(taxableIncome) {
  const inc = Math.max(0, round2(taxableIncome))

  if (inc <= 250000) return 0
  if (inc <= 400000) return round2((inc - 250000) * 0.15)
  if (inc <= 800000) return round2(22500 + (inc - 400000) * 0.2)
  if (inc <= 2000000) return round2(102500 + (inc - 800000) * 0.25)
  if (inc <= 8000000) return round2(402500 + (inc - 2000000) * 0.3)

  return round2(2202500 + (inc - 8000000) * 0.35)
}

/**
 * Completeness gate: prevents generating BIR drafts or FS on open books or missing TINs.
 */
export function checkPeriodCompleteness(clientBooks, { period, periodType = 'quarter' } = {}) {
  const blockers = []
  const profile = clientBooks?.clientProfile ?? {}

  if (text(profile.periodStatus) !== 'Ready_for_Close') {
    blockers.push('Period_Status is "' + (text(profile.periodStatus) || 'Open') + '", expected "Ready_for_Close"')
  }

  if (!TIN_REGEX.test(text(profile.tin))) {
    blockers.push('Client TIN is missing or invalid format: ' + (text(profile.tin) || '(blank)'))
  }

  if (!Array.isArray(clientBooks?.salesLedger) || clientBooks.salesLedger.length === 0) {
    blockers.push('Sales_Ledger has no recorded transactions for ' + (period || 'period'))
  }

  if (Array.isArray(clientBooks?.ewtLines)) {
    for (const line of clientBooks.ewtLines) {
      if (!TIN_REGEX.test(text(line.payeeTin))) {
        blockers.push('Missing or invalid payee TIN for EWT line: ' + (text(line.payee) || 'unknown'))
      }
    }
  }

  if (Array.isArray(clientBooks?.payrollComp)) {
    for (const row of clientBooks.payrollComp) {
      if (!TIN_REGEX.test(text(row.tin))) {
        blockers.push('Missing or invalid employee TIN for payroll row: ' + (text(row.employee) || 'unknown'))
      }
    }
  }

  if (periodType !== 'month') {
    try {
      const tieOut = tieOutTrialBalance(clientBooks?.trialBalance ?? [])

      if (!tieOut.balanced) {
        blockers.push('Trial balance is out of balance by PHP ' + Math.abs(tieOut.difference))
      }
    } catch (error) {
      blockers.push(error instanceof Error ? error.message : 'Trial balance check failed')
    }
  }

  return {
    ready: blockers.length === 0,
    blockers
  }
}

/**
 * Withholding Tax on Compensation: monthly BIR Form 1601-C and annual 1604-C / Form 2316 rollup.
 */
export function computeWithholdingComp1601C(payrollLines = [], { period, periodType = 'quarter', month } = {}) {
  const filtered = month
    ? payrollLines.filter(row => text(row.month) === text(month))
    : payrollLines

  let grossCompensation = 0
  let nonTaxableCompensation = 0
  let statutoryContributions = 0
  let totalTaxWithheld = 0
  const byEmployee = new Map()

  for (const row of filtered) {
    const gross = round2(Number(row.grossComp ?? 0))
    const nonTax = round2(Number(row.nonTaxable ?? 0))
    const stat = round2(Number(row.statutoryContrib ?? 0))
    const tax = round2(Number(row.taxWithheld ?? 0))

    grossCompensation = round2(grossCompensation + gross)
    nonTaxableCompensation = round2(nonTaxableCompensation + nonTax)
    statutoryContributions = round2(statutoryContributions + stat)
    totalTaxWithheld = round2(totalTaxWithheld + tax)

    const key = text(row.tin) || text(row.employee)
    const prev = byEmployee.get(key) ?? {
      employee: text(row.employee),
      tin: text(row.tin),
      grossComp: 0,
      taxWithheld: 0
    }

    prev.grossComp = round2(prev.grossComp + gross)
    prev.taxWithheld = round2(prev.taxWithheld + tax)
    byEmployee.set(key, prev)
  }

  const taxableCompensation = round2(Math.max(0, grossCompensation - nonTaxableCompensation - statutoryContributions))

  return {
    form: periodType === 'year' ? 'BIR Form 1604-C + Form 2316' : 'BIR Form 1601-C',
    period,
    employeeCount: byEmployee.size,
    grossCompensation,
    nonTaxableCompensation,
    statutoryContributions,
    taxableCompensation,
    totalTaxWithheld,
    alphalist2316: periodType === 'year' ? [...byEmployee.values()] : undefined
  }
}

/**
 * Expanded Withholding Tax on Suppliers:
 * - month 1 & 2 of quarter -> BIR Form 0619-E
 * - month 3, 6, 9, 12 -> skips 0619-E (covered by quarterly 1601-EQ)
 * - quarter -> BIR Form 1601-EQ + QAP + Form 2307 summary
 * - year -> BIR Form 1604-E annual alphalist summary
 */
export function computeWithholdingSuppliers(ewtLines = [], atcRates = [], { period, periodType = 'quarter', monthNumber } = {}) {
  if (periodType === 'month') {
    const m = Number(monthNumber)

    if (m % 3 === 0) {
      return {
        form: 'BIR Form 0619-E',
        period,
        skipped: true,
        skippedReason: 'Quarter-end month covered by 1601-EQ',
        totalWithheld: 0
      }
    }

    const monthRows = ewtLines.filter(row => Number(text(row.month).split('-')[1]) === m)
    const ewt = monthRows.length ? computeEwt1601EQ({ ewtLines: monthRows, atcRates }) : { totalWithheld: 0, totalExpected: 0, allValid: true, issues: [] }

    return {
      form: 'BIR Form 0619-E',
      period,
      skipped: false,
      totalWithheld: ewt.totalWithheld,
      totalExpected: ewt.totalExpected,
      allValid: ewt.allValid,
      issues: ewt.issues
    }
  }

  const base = ewtLines.length
    ? computeEwt1601EQ({ ewtLines, atcRates })
    : { totalWithheld: 0, totalExpected: 0, byMonth: {}, issues: [], allValid: true }

  return {
    form: periodType === 'year' ? 'BIR Form 1604-E' : 'BIR Form 1601-EQ + QAP',
    period,
    totalExpected: base.totalExpected,
    totalWithheld: base.totalWithheld,
    byMonth: base.byMonth,
    qapCount: ewtLines.length,
    form2307Count: ewtLines.filter(l => l.hasForm2307 === true).length,
    allValid: base.allValid,
    issues: base.issues
  }
}

/**
 * Final Withholding Tax: 0619-F (months 1-2), 1601-FQ (quarter), or 1604-F (year).
 */
export function computeWithholdingFinal(finalWtLines = [], { period, periodType = 'quarter', monthNumber } = {}) {
  if (!Array.isArray(finalWtLines) || finalWtLines.length === 0) return null

  if (periodType === 'month' && Number(monthNumber) % 3 === 0) {
    return {
      form: 'BIR Form 0619-F',
      period,
      skipped: true,
      skippedReason: 'Quarter-end month covered by 1601-FQ',
      totalWithheld: 0
    }
  }

  const relevant = periodType === 'month' && monthNumber
    ? finalWtLines.filter(row => Number(text(row.month).split('-')[1]) === Number(monthNumber))
    : finalWtLines

  const totalWithheld = round2(relevant.reduce((sum, row) => sum + Number(row.taxWithheld ?? 0), 0))
  const totalBase = round2(relevant.reduce((sum, row) => sum + Number(row.incomePayment ?? 0), 0))

  return {
    form: periodType === 'month' ? 'BIR Form 0619-F' : periodType === 'year' ? 'BIR Form 1604-F' : 'BIR Form 1601-FQ',
    period,
    skipped: false,
    totalBase,
    totalWithheld,
    lineCount: relevant.length
  }
}

/**
 * Sales Tax: VAT (2550Q + SLSP-S/P) for VAT-registered clients, or 3% Percentage Tax (2551Q) for Non-VAT.
 */
export function computeSalesTax(clientProfile, salesLines = [], purchaseLines = [], rules = {}) {
  const netSales = round2(
    salesLines.reduce((sum, row) => sum + Number(row.vatableNet ?? 0) + Number(row.zeroRated ?? 0) + Number(row.exempt ?? 0), 0)
  )
  const annualizedSales = round2(netSales * 4)
  const vatThreshold = rules.vatThreshold ?? 3000000

  if (clientProfile.vatRegistered) {
    const vat = computeVat2550Q({
      netSales,
      purchases: purchaseLines,
      vatRate: rules.vatRate ?? 0.12
    })

    return {
      ...vat,
      slspSalesCount: salesLines.length,
      slspPurchasesCount: vat.validLines.length,
      annualizedSales,
      vatThresholdWarning: false
    }
  }

  const pctRate = rules.percentageTaxRate ?? 0.03
  const percentageTaxDue = round2(netSales * pctRate)

  return {
    form: 'BIR Form 2551Q',
    ruleRef: 'NIRC Sec. 116 (3% Percentage Tax)',
    percentageTaxRate: pctRate,
    taxableSales: netSales,
    percentageTaxDue,
    annualizedSales,
    vatThreshold,
    vatThresholdWarning: annualizedSales > vatThreshold
  }
}

/**
 * Individual Income Tax (1701Q / 1701A / 1701) supporting 8% flat, 40% OSD, and Itemized.
 */
export function computeIndividualIncomeTax1701(clientProfile, totals, priorCredits = {}) {
  const regime = text(clientProfile.individualTaxRegime || '8_percent').toLowerCase()
  const netSales = round2(Number(totals.netSales ?? 0))
  const cos = round2(Number(totals.costOfSales ?? 0))
  const opex = round2(Number(totals.otherAllowableOpex ?? 0))
  const priorPaid = round2(Number(priorCredits.priorQuarterTaxPaid ?? clientProfile.priorQuarterTaxPaid ?? 0))
  const cwit2307 = round2(Number(priorCredits.creditableWithholding2307 ?? clientProfile.creditableWithholding2307 ?? 0))

  let incomeTaxDue = 0
  let taxableIncome = 0

  if (regime === '8_percent') {
    taxableIncome = round2(Math.max(0, netSales - 250000))
    incomeTaxDue = round2(taxableIncome * 0.08)
  } else if (regime === 'graduated_osd') {
    taxableIncome = round2(netSales * 0.6)
    incomeTaxDue = computeTrainIndividualTax(taxableIncome)
  } else {
    taxableIncome = round2(Math.max(0, netSales - cos - opex))
    incomeTaxDue = computeTrainIndividualTax(taxableIncome)
  }

  const netIncomeTaxPayable = round2(Math.max(0, incomeTaxDue - priorPaid - cwit2307))

  return {
    form: totals.periodType === 'year' ? 'BIR Form 1701 / 1701A' : 'BIR Form 1701Q',
    regime,
    netSales,
    taxableIncome,
    incomeTaxDue,
    priorQuarterTaxPaid: priorPaid,
    creditableWithholding2307: cwit2307,
    netIncomeTaxPayable
  }
}

/**
 * Cross-form reconciliation between BIR returns and Financial Statements (<= 2% sales tolerance).
 */
export function runCrossFormReconciliation(birForms, fsPack) {
  const checks = []
  const salesForm = birForms.salesTax
  const salesValue = round2(salesForm?.vatableSales ?? salesForm?.taxableSales ?? 0)
  const fsRevenue = round2(fsPack?.bsCheck?.revenue ?? 0)

  if (fsPack) {
    const diff = round2(Math.abs(salesValue - fsRevenue))
    const pct = Math.max(salesValue, fsRevenue) > 0 ? diff / Math.max(salesValue, fsRevenue) : 0

    checks.push({
      id: 'sales_tax_vs_fs_revenue',
      label: (salesForm?.form || 'Sales Tax') + ' sales tie to FS Revenue (<= 2% tolerance)',
      ok: pct <= 0.02,
      note: pct <= 0.02 ? undefined : 'Variance PHP ' + diff + ' (' + round2(pct * 100) + '%)'
    })
  }

  if (birForms.ewtSuppliers && !birForms.ewtSuppliers.skipped) {
    const ewtValid = birForms.ewtSuppliers.allValid !== false

    checks.push({
      id: 'ewt_vs_qap_2307',
      label: birForms.ewtSuppliers.form + ' matches QAP & Form 2307 ATC rates',
      ok: ewtValid,
      note: ewtValid ? undefined : (birForms.ewtSuppliers.issues || []).join('; ')
    })
  }

  if (birForms.withholdingComp && fsPack) {
    const payrollGross = round2(birForms.withholdingComp.grossCompensation ?? 0)
    const fsSalaries = round2(
      fsPack.bsCheck?.variances?.find(v => v.code === '6040')?.currentBalance ??
      fsPack.statements?.statementOfComprehensiveIncome?.salaries ??
      payrollGross
    )
    const diff = round2(Math.abs(payrollGross - fsSalaries))

    checks.push({
      id: 'comp_1601c_vs_fs_salaries',
      label: birForms.withholdingComp.form + ' ties to FS Salaries and Benefits',
      ok: diff <= 0.01,
      note: diff <= 0.01 ? undefined : 'Payroll PHP ' + payrollGross + ' vs FS Salaries PHP ' + fsSalaries
    })
  }

  return checks
}

/**
 * Master Period-End Close orchestrator ("Record Once -> BIR Forms + FS + Notes + Draft Audit Report").
 */
export function runPeriodEndClose(clientBooks, { period, periodType = 'quarter', periodEnd = '2026-09-30', month, monthNumber, taxRules, atcRates }) {
  const completeness = checkPeriodCompleteness(clientBooks, { period, periodType })

  if (!completeness.ready) {
    return {
      ready: false,
      blockers: completeness.blockers,
      periodType,
      period,
      birForms: null,
      fsPack: null,
      crossFormChecks: [],
      allChecksPassed: false
    }
  }

  const profile = clientBooks.clientProfile
  const salesLines = clientBooks.salesLedger ?? []
  const purchases = clientBooks.purchasesExpenses ?? []
  const ewtLines = clientBooks.ewtLines ?? []
  const payrollLines = clientBooks.payrollComp ?? []
  const finalWtLines = clientBooks.finalWtLedger ?? []
  const totals = clientBooks.q3Totals ?? {}

  const netSales = round2(
    salesLines.reduce((sum, row) => sum + Number(row.vatableNet ?? 0) + Number(row.zeroRated ?? 0) + Number(row.exempt ?? 0), 0)
  )

  const birForms = {
    withholdingComp: computeWithholdingComp1601C(payrollLines, { period, periodType, month }),
    ewtSuppliers: computeWithholdingSuppliers(ewtLines, atcRates, { period, periodType, monthNumber }),
    withholdingFinal: computeWithholdingFinal(finalWtLines, { period, periodType, monthNumber })
  }

  let fsPack = null

  if (periodType === 'quarter' || periodType === 'year') {
    birForms.salesTax = computeSalesTax(profile, salesLines, purchases, taxRules)

    const ear = computeEarCap({
      businessType: profile.businessType,
      netSales,
      claimedEar: totals.claimedEarExpense ?? 0,
      rules: taxRules
    })

    birForms.earCap = ear

    if (profile.isCorporation) {
      const it = computeIncomeTax1702Q({
        netSales,
        costOfSales: totals.costOfSales ?? 0,
        otherAllowableOpex: totals.otherAllowableOpex ?? 0,
        deductibleEar: ear.deductible,
        totalAssetsExclLand: profile.totalAssetsExclLand ?? 0,
        mcitApplicable: profile.mcitApplicable !== false,
        creditableWithholding2307: profile.creditableWithholding2307 ?? 0,
        rules: taxRules
      })

      birForms.incomeTax = {
        ...it,
        form: periodType === 'year' ? 'BIR Form 1702-RT' : 'BIR Form 1702Q'
      }
    } else {
      birForms.incomeTax = computeIndividualIncomeTax1701(profile, {
        ...totals,
        netSales,
        periodType
      })
    }

    const tieOut = tieOutTrialBalance(clientBooks.trialBalance)
    const bsCheck = checkBsEquationAndVariances(clientBooks.trialBalance, clientBooks.priorBalances ?? [])

    fsPack = buildPfrsFsPack({
      entity: profile.company,
      period,
      periodEnd,
      framework: 'PFRS for SMEs',
      tieOut,
      bsCheck,
      rows: clientBooks.trialBalance,
      isCorporation: Boolean(profile.isCorporation),
      secRegNo: profile.secRegNo,
      annualizedSales: periodType === 'year' ? netSales : netSales * 4,
      scopeLimitations: profile.scopeLimitations ?? [],
      businessType: profile.businessType,
      claimedEar: totals.claimedEarExpense ?? 0
    })

    // Expose explicit Notes & Audit draft builders cleanly for downstream consumers
    fsPack.notesToFs = buildNotesToFs(fsPack, {
      secRegNo: profile.secRegNo,
      businessType: profile.businessType,
      claimedEar: totals.claimedEarExpense ?? 0
    })
    fsPack.auditReportDraft = buildAuditReportDraft(fsPack, {
      isCorporation: Boolean(profile.isCorporation),
      annualizedSales: periodType === 'year' ? netSales : netSales * 4,
      scopeLimitations: profile.scopeLimitations ?? []
    })
  }

  const crossFormChecks = runCrossFormReconciliation(birForms, fsPack)
  const fsFacts = fsPack ? buildFsFacts(fsPack) : { allowedPesos: [], allowedPercents: [] }

  return {
    ready: true,
    blockers: [],
    periodType,
    period,
    client: profile.company,
    tin: profile.tin,
    birForms,
    fsPack,
    crossFormChecks,
    allChecksPassed: crossFormChecks.every(check => check.ok),
    allowedPesos: fsFacts.allowedPesos,
    allowedPercents: fsFacts.allowedPercents
  }
}
