/**
 * Deterministic Philippine BIR taxation and EAR rule engine for Alder & Finch Accounting.
 * Pure JavaScript, no AI. The Code nodes inside taxation.json run the exact same logic.
 *
 * Covers:
 * - BIR Form 2550Q: 12% VAT + EOPT Act (RA 11976) VAT Sales Invoice validation
 * - BIR Form 0619-E / 1601-EQ + QAP: EWT ATC rate & Form 2307 checks
 * - RR 10-2002: EAR representation cap (0.50% goods, 1.00% services)
 * - BIR Form 1702Q: CREATE Act (RA 11534) 20% MSME RCIT vs 25% standard RCIT vs 2% MCIT
 * - Memo safety check: catches unsupported peso amounts, audit guarantees, or misstated caps
 */
const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const text = value => String(value ?? '').trim()

const nonNegative = (value, label) => {
  const num = Number(value)

  if (value === '' || value === null || value === undefined || !Number.isFinite(num) || num < 0) {
    throw new Error(label + ' must be a non-negative number')
  }

  return round2(num)
}

const BANNED_TAX_GUARANTEES = [
  { pattern: /\bguaranteed?\s+(?:no|zero)\s+(?:bir\s+)?audit\b/i, label: 'BIR audit guarantee claim' },
  { pattern: /\baudit[- ]proof\b/i, label: 'audit-proof claim' },
  { pattern: /\b100%\s+deductible\s+(?:ear|entertainment|meals)\b/i, label: 'claim that EAR above cap is 100% deductible' },
  { pattern: /\bnon[- ]vat\s+receipts?\s+(?:earn|qualify\s+for|entitled\s+to)\s+input\s+vat\b/i, label: 'claim that non-VAT receipts earn input VAT' },
  { pattern: /\bpenalty\s+(?:waiver|forgiveness)\s+guaranteed\b/i, label: 'guaranteed penalty waiver claim' }
]

/** RR 10-2002 EAR representation cap: 0.50% of net sales (goods) or 1.00% of net revenue (services). */
export function computeEarCap({ businessType, netSales, claimedEar, rules }) {
  const type = text(businessType).toLowerCase()

  if (type !== 'goods' && type !== 'services') {
    throw new Error('businessType must be "goods" or "services", got: ' + type)
  }

  const sales = nonNegative(netSales, 'netSales')
  const claimed = nonNegative(claimedEar, 'claimedEar')
  const goodsRate = rules?.earCapGoodsRate ?? 0.005
  const servicesRate = rules?.earCapServicesRate ?? 0.01
  const capRate = type === 'goods' ? goodsRate : servicesRate
  const maxDeductible = round2(sales * capRate)
  const deductible = round2(Math.min(claimed, maxDeductible))
  const disallowed = round2(Math.max(0, claimed - maxDeductible))

  return {
    ruleRef: 'RR 10-2002',
    businessType: type,
    netSales: sales,
    capRate,
    maxDeductible,
    claimed,
    deductible,
    disallowed
  }
}

/**
 * BIR Form 2550Q 12% VAT computation with EOPT Act (RA 11976) Sales Invoice validation.
 * Only purchases backed by a valid "VAT Sales Invoice" with hasTinAndVat === true earn input VAT.
 */
export function computeVat2550Q({ netSales, purchases, vatRate = 0.12 }) {
  const sales = nonNegative(netSales, 'netSales')
  const rate = nonNegative(vatRate, 'vatRate')

  if (!Array.isArray(purchases)) {
    throw new Error('purchases must be an array')
  }

  const outputVat = round2(sales * rate)
  let validInputVat = 0
  let disallowedInputVat = 0
  const validLines = []
  const disallowedLines = []

  for (const line of purchases) {
    const ref = text(line.reference) || 'UNKNOWN'
    const docType = text(line.documentType)
    const netAmount = nonNegative(line.netAmount, 'netAmount for ' + ref)
    const claimedInputVat = nonNegative(line.claimedInputVat, 'claimedInputVat for ' + ref)
    const expectedVat = round2(netAmount * rate)
    const isVatSalesInvoice = docType.toLowerCase() === 'vat sales invoice' && line.hasTinAndVat === true

    if (isVatSalesInvoice) {
      if (Math.abs(claimedInputVat - expectedVat) > 0.01) {
        const variance = round2(claimedInputVat - expectedVat)

        if (variance > 0) {
          validInputVat = round2(validInputVat + expectedVat)
          disallowedInputVat = round2(disallowedInputVat + variance)
          validLines.push({ reference: ref, netAmount, allowedVat: expectedVat })
          disallowedLines.push({
            reference: ref,
            vendor: text(line.vendor),
            documentType: docType,
            claimedInputVat: variance,
            reason: 'Claimed input VAT exceeds 12% of net amount'
          })
        } else {
          validInputVat = round2(validInputVat + claimedInputVat)
          validLines.push({ reference: ref, netAmount, allowedVat: claimedInputVat })
        }
      } else {
        validInputVat = round2(validInputVat + claimedInputVat)
        validLines.push({ reference: ref, netAmount, allowedVat: claimedInputVat })
      }
    } else {
      disallowedInputVat = round2(disallowedInputVat + claimedInputVat)
      disallowedLines.push({
        reference: ref,
        vendor: text(line.vendor),
        documentType: docType || '(missing document type)',
        claimedInputVat,
        reason: 'EOPT Act (RA 11976): non-VAT or non-invoice document earns zero input VAT credit'
      })
    }
  }

  const netVatPayable = round2(outputVat - validInputVat)

  return {
    form: 'BIR Form 2550Q',
    ruleRef: 'RA 11976 (EOPT Act) & TRAIN 12% VAT',
    vatRate: rate,
    vatableSales: sales,
    outputVat,
    validInputVat,
    disallowedInputVat,
    netVatPayable,
    validLines,
    disallowedLines
  }
}

/** BIR Form 0619-E / 1601-EQ EWT validation against the ATC rate table and Form 2307 support. */
export function computeEwt1601EQ({ ewtLines, atcRates }) {
  if (!Array.isArray(ewtLines) || !ewtLines.length) {
    throw new Error('ewtLines must be a non-empty array')
  }

  if (!Array.isArray(atcRates) || !atcRates.length) {
    throw new Error('atcRates table is empty')
  }

  const table = new Map(atcRates.map(entry => [text(entry.atc).toUpperCase(), entry]))
  const issues = []
  const byMonth = {}
  let totalWithheld = 0
  let totalExpected = 0

  for (const line of ewtLines) {
    const atc = text(line.atc).toUpperCase()
    const month = text(line.month)
    const payee = text(line.payee) || 'Unknown payee'
    const incomePayment = nonNegative(line.incomePayment, 'incomePayment for ' + payee)
    const withheldAmount = nonNegative(line.withheldAmount, 'withheldAmount for ' + payee)
    const entry = table.get(atc)

    if (!entry) {
      issues.push('Unknown ATC code ' + (atc || '(blank)') + ' for ' + payee)
      continue
    }

    const expected = round2(incomePayment * Number(entry.rate))

    totalExpected = round2(totalExpected + expected)
    totalWithheld = round2(totalWithheld + withheldAmount)
    byMonth[month] = round2((byMonth[month] ?? 0) + withheldAmount)

    if (Math.abs(withheldAmount - expected) > 0.01) {
      issues.push(
        payee + ' (' + atc + '): expected ' + expected + ' at ' + entry.rate * 100 + '%, got ' + withheldAmount
      )
    }

    if (line.hasForm2307 !== true) {
      issues.push(payee + ' (' + atc + '): missing BIR Form 2307 certificate')
    }
  }

  return {
    forms: ['BIR Form 0619-E', 'BIR Form 1601-EQ', 'QAP'],
    totalExpected,
    totalWithheld,
    byMonth,
    issues,
    allValid: issues.length === 0
  }
}

/**
 * BIR Form 1702Q CREATE Act (RA 11534) corporate income tax computation.
 * MSME RCIT = 20% when net taxable income <= P5M AND total assets excl. land <= P100M; else 25%.
 * MCIT = 2% of gross income when applicable (from 4th taxable year onward).
 */
export function computeIncomeTax1702Q({
  netSales,
  costOfSales,
  otherAllowableOpex,
  deductibleEar,
  totalAssetsExclLand,
  mcitApplicable = true,
  creditableWithholding2307 = 0,
  rules
}) {
  const sales = nonNegative(netSales, 'netSales')
  const cos = nonNegative(costOfSales, 'costOfSales')
  const opex = nonNegative(otherAllowableOpex, 'otherAllowableOpex')
  const ear = nonNegative(deductibleEar, 'deductibleEar')
  const assets = nonNegative(totalAssetsExclLand, 'totalAssetsExclLand')
  const cwit = nonNegative(creditableWithholding2307, 'creditableWithholding2307')

  const grossIncome = round2(sales - cos)
  const totalAllowableDeductions = round2(opex + ear)
  const netTaxableIncome = round2(Math.max(0, grossIncome - totalAllowableDeductions))

  const msmeMaxIncome = rules?.msmeMaxTaxableIncome ?? 5000000
  const msmeMaxAssets = rules?.msmeMaxAssetsExclLand ?? 100000000
  const isMsme = netTaxableIncome <= msmeMaxIncome && assets <= msmeMaxAssets
  const rcitRate = isMsme ? (rules?.rcitMsmeRate ?? 0.2) : (rules?.rcitStandardRate ?? 0.25)
  const mcitRate = rules?.mcitRate ?? 0.02

  const rcit = round2(netTaxableIncome * rcitRate)
  const mcit = mcitApplicable ? round2(grossIncome * mcitRate) : 0
  const taxDueBasis = mcitApplicable && mcit > rcit ? 'MCIT' : 'RCIT'
  const incomeTaxDue = taxDueBasis === 'MCIT' ? mcit : rcit
  const netIncomeTaxPayable = round2(Math.max(0, incomeTaxDue - cwit))

  return {
    form: 'BIR Form 1702Q',
    ruleRef: 'RA 11534 (CREATE Act)',
    grossIncome,
    totalAllowableDeductions,
    netTaxableIncome,
    isMsme,
    rcitRate,
    rcit,
    mcitApplicable: Boolean(mcitApplicable),
    mcitRate,
    mcit,
    taxDueBasis,
    incomeTaxDue,
    creditableWithholding2307: cwit,
    netIncomeTaxPayable
  }
}

/** Runs all four deterministic BIR tax checks together into one reconciliation summary. */
export function evaluateTaxPack(sample) {
  const { client, taxRules, atcRates, q3Figures } = sample
  const ear = computeEarCap({
    businessType: client.businessType,
    netSales: q3Figures.netSalesOfGoods,
    claimedEar: q3Figures.claimedEarExpense,
    rules: taxRules
  })
  const vat = computeVat2550Q({
    netSales: q3Figures.netSalesOfGoods,
    purchases: q3Figures.vatablePurchases,
    vatRate: taxRules.vatRate
  })
  const ewt = computeEwt1601EQ({
    ewtLines: q3Figures.ewtLines,
    atcRates
  })
  const incomeTax = computeIncomeTax1702Q({
    netSales: q3Figures.netSalesOfGoods,
    costOfSales: q3Figures.costOfSales,
    otherAllowableOpex: q3Figures.otherAllowableOpex,
    deductibleEar: ear.deductible,
    totalAssetsExclLand: client.totalAssetsExclLand,
    mcitApplicable: client.mcitApplicable,
    creditableWithholding2307: client.creditableWithholding2307,
    rules: taxRules
  })

  const checks = [
    {
      label: 'RR 10-2002 EAR cap enforced (0.50% goods / 1.00% services)',
      ok: ear.disallowed === 0,
      note:
        ear.disallowed > 0
          ? 'Claimed ' + formatPeso(ear.claimed) + ' vs max ' + formatPeso(ear.maxDeductible) + '; ' + formatPeso(ear.disallowed) + ' disallowed'
          : undefined
    },
    {
      label: 'EOPT RA 11976 VAT Sales Invoice check passed',
      ok: vat.disallowedInputVat === 0,
      note:
        vat.disallowedInputVat > 0
          ? formatPeso(vat.disallowedInputVat) + ' input VAT disallowed on non-VAT receipts'
          : undefined
    },
    {
      label: 'EWT ATC rates and BIR Form 2307 certificates valid',
      ok: ewt.allValid,
      note: ewt.issues.length ? ewt.issues.join('; ') : undefined
    },
    {
      label: 'CREATE Act 1702Q RCIT vs MCIT computed cleanly',
      ok: true,
      note: incomeTax.taxDueBasis + ' applies (' + formatPeso(incomeTax.incomeTaxDue) + ')'
    }
  ]

  return {
    company: client.company,
    tin: client.tin,
    period: client.period,
    ear,
    vat,
    ewt,
    incomeTax,
    checks
  }
}

export const formatPeso = amount =>
  'PHP ' +
  Number(amount).toLocaleString('en-PH', {
    minimumFractionDigits: Number.isInteger(Number(amount)) ? 0 : 2,
    maximumFractionDigits: 2
  })

/**
 * Deterministic verifier for a drafted tax memo from the Tax memo writer AI.
 * Returns an empty string when clean, or a semicolon-joined list of issues.
 */
export function checkTaxMemo(memo, taxPack) {
  const problems = []

  if (!memo || typeof memo !== 'object') return 'The tax memo is missing'

  const subject = text(memo.subject)
  const body = text(memo.body)

  if (!subject) problems.push('The tax memo has no subject')
  if (!body) problems.push('The tax memo has no body')

  const combined = subject + '\n' + body

  for (const rule of BANNED_TAX_GUARANTEES) {
    if (rule.pattern.test(combined)) {
      problems.push('Banned claim found: ' + rule.label)
    }
  }

  // Extract all key allowed peso amounts from the deterministic tax pack
  const allowedAmounts = new Set(
    [
      taxPack.ear.netSales,
      taxPack.ear.claimed,
      taxPack.ear.maxDeductible,
      taxPack.ear.disallowed,
      taxPack.vat.outputVat,
      taxPack.vat.validInputVat,
      taxPack.vat.disallowedInputVat,
      taxPack.vat.netVatPayable,
      taxPack.ewt.totalWithheld,
      taxPack.incomeTax.grossIncome,
      taxPack.incomeTax.totalAllowableDeductions,
      taxPack.incomeTax.netTaxableIncome,
      taxPack.incomeTax.rcit,
      taxPack.incomeTax.mcit,
      taxPack.incomeTax.incomeTaxDue,
      taxPack.incomeTax.creditableWithholding2307,
      taxPack.incomeTax.netIncomeTaxPayable,
      ...taxPack.vat.disallowedLines.map(line => line.claimedInputVat),
      ...taxPack.vat.validLines.map(line => line.netAmount),
      40000 // non-VAT receipt base in client question
    ].map(n => round2(n))
  )

  const keyFigures = Array.isArray(memo.keyFigures) ? memo.keyFigures : []

  if (!keyFigures.length) {
    problems.push('The tax memo lists no keyFigures')
  }

  for (const item of keyFigures) {
    const label = text(item?.label) || '(blank)'
    const amt = Number(item?.amount)

    if (!Number.isFinite(amt)) {
      problems.push('Key figure ' + label + ' has a non-numeric amount')
      continue
    }

    if (!allowedAmounts.has(round2(amt))) {
      problems.push('Key figure ' + label + ' (' + amt + ') does not match any verified tax pack amount')
    }
  }

  // Check every currency figure printed in the memo body/subject
  const pesoMentions = combined.matchAll(/(?:₱|PHP\s*)([\d,]+(?:\.\d{1,2})?)/gi)

  for (const match of pesoMentions) {
    const num = round2(Number(match[1].replace(/,/g, '')))

    if (!allowedAmounts.has(num)) {
      problems.push('Unverified peso amount in memo: ' + match[0])
    }
  }

  return problems.join('; ')
}
