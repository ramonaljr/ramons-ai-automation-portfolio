/**
 * Financial Statements (FS) deterministic rules for Alder & Finch Accounting (Philippines).
 * Covers Trial Balance tie-out (DR = CR), Balance Sheet equation (A = L + E), >15% variance
 * flagging, PFRS for SMEs FS pack builder, and peso-for-peso commentary verification.
 * Plain JavaScript, no AI.
 */
const PESO = /-?(?:₱|PHP\s*)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi
const PERCENT = /-?(\d+(?:\.\d+)?)\s*%/g

const text = value => String(value ?? '').trim()
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const roundPercent = value => Math.round((Number(value) + Number.EPSILON) * 10) / 10

export const pesoText = value => {
  const rounded = roundMoney(value)
  const hasCentavos = !Number.isInteger(rounded)

  return (
    '₱' +
    rounded.toLocaleString('en-US', {
      minimumFractionDigits: hasCentavos ? 2 : 0,
      maximumFractionDigits: hasCentavos ? 2 : 0
    })
  )
}

const nonNegative = (value, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isFinite(number) || number < 0) {
    throw new Error(what + ' is not a valid non-negative amount')
  }

  return roundMoney(number)
}

/** Natural balance for each PFRS account category. */
const naturalBalance = row => {
  const type = text(row.type).toLowerCase()
  const debit = nonNegative(row.debit, 'Debit on account ' + text(row.code))
  const credit = nonNegative(row.credit, 'Credit on account ' + text(row.code))

  if (type === 'asset' || type === 'cost_of_sales' || type === 'expense') {
    return roundMoney(debit - credit)
  }

  return roundMoney(credit - debit)
}

/** Ties out Trial Balance debits and credits and aggregates totals by account type. */
export function tieOutTrialBalance(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('The trial balance contains no accounts')
  }

  let totalDebits = 0
  let totalCredits = 0
  const byType = {
    asset: 0,
    liability: 0,
    equity: 0,
    revenue: 0,
    cost_of_sales: 0,
    expense: 0
  }

  for (const row of rows) {
    const code = text(row.code)
    const type = text(row.type).toLowerCase()

    if (!code) throw new Error('A trial balance row is missing its account code')
    if (!(type in byType)) throw new Error('Unknown account type "' + type + '" on account ' + code)

    const debit = nonNegative(row.debit, 'Debit on account ' + code)
    const credit = nonNegative(row.credit, 'Credit on account ' + code)

    totalDebits = roundMoney(totalDebits + debit)
    totalCredits = roundMoney(totalCredits + credit)
    byType[type] = roundMoney(byType[type] + naturalBalance(row))
  }

  const difference = roundMoney(totalDebits - totalCredits)

  return {
    accountCount: rows.length,
    totalDebits,
    totalCredits,
    difference,
    balanced: Math.abs(difference) <= 0.01,
    byType
  }
}

/**
 * Checks post-closing Balance Sheet equation (Assets = Liabilities + Ending Equity)
 * and flags every account moving by more than the variance threshold (default 15%).
 */
export function checkBsEquationAndVariances(rows, priorBalances = [], { thresholdPercent = 15 } = {}) {
  if (!Number.isFinite(thresholdPercent) || thresholdPercent <= 0) {
    throw new Error('Variance threshold percent must be above 0')
  }

  const tieOut = tieOutTrialBalance(rows)
  const totalAssets = tieOut.byType.asset
  const totalLiabilities = tieOut.byType.liability
  const beginningEquity = tieOut.byType.equity
  const revenue = tieOut.byType.revenue
  const costOfSales = tieOut.byType.cost_of_sales
  const operatingExpenses = tieOut.byType.expense
  const grossProfit = roundMoney(revenue - costOfSales)
  const netIncome = roundMoney(grossProfit - operatingExpenses)
  const endingEquity = roundMoney(beginningEquity + netIncome)
  const liabilitiesAndEquity = roundMoney(totalLiabilities + endingEquity)
  const equationDifference = roundMoney(totalAssets - liabilitiesAndEquity)

  const priorMap = new Map()

  for (const row of priorBalances ?? []) {
    const code = text(row.code)

    if (code) priorMap.set(code, nonNegative(row.balance, 'Prior balance on account ' + code))
  }

  const variances = []
  const flaggedVariances = []

  for (const row of rows) {
    const code = text(row.code)
    const currentBalance = naturalBalance(row)
    const priorBalance = priorMap.has(code) ? priorMap.get(code) : null

    if (priorBalance === null) continue

    const changeAmount = roundMoney(currentBalance - priorBalance)
    const changePercent = priorBalance === 0 ? (currentBalance === 0 ? 0 : null) : roundPercent((changeAmount / priorBalance) * 100)
    const flagged = changePercent === null ? currentBalance !== 0 : Math.abs(changePercent) > thresholdPercent

    const entry = {
      code,
      account: text(row.account),
      type: text(row.type).toLowerCase(),
      priorBalance,
      currentBalance,
      changeAmount,
      changePercent,
      flagged
    }

    variances.push(entry)
    if (flagged) flaggedVariances.push(entry)
  }

  return {
    totalAssets,
    totalLiabilities,
    beginningEquity,
    revenue,
    costOfSales,
    grossProfit,
    operatingExpenses,
    netIncome,
    endingEquity,
    liabilitiesAndEquity,
    equationDifference,
    equationBalanced: Math.abs(equationDifference) <= 0.01,
    thresholdPercent,
    variances,
    flaggedVariances
  }
}

/**
 * Builds structured Notes to Financial Statements (Notes 1 to 11) under PFRS for SMEs,
 * tied directly to the verified trial balance and statement balances.
 */
export function buildNotesToFs(fsPack, options = {}) {
  const { entity, period, periodEnd, framework = 'PFRS for SMEs', bsCheck, statements } = fsPack
  const sfp = statements?.statementOfFinancialPosition ?? {}
  const assets = sfp.assets ?? []
  const liabilities = sfp.liabilities ?? []
  const equity = sfp.equity ?? []

  const sumByPrefix = (list, prefixes) =>
    roundMoney(
      list
        .filter(item => prefixes.some(prefix => text(item.code).startsWith(prefix)))
        .reduce((acc, item) => acc + Number(item.amount ?? 0), 0)
    )

  const cashTotal = sumByPrefix(assets, ['101'])
  const receivablesTotal = sumByPrefix(assets, ['111'])
  const inputVatTotal = sumByPrefix(assets, ['115'])
  const inventoryTotal = sumByPrefix(assets, ['121'])
  const ppeTotal = sumByPrefix(assets, ['151', '15'])
  const tradePayables = sumByPrefix(liabilities, ['201'])
  const ewtPayable = sumByPrefix(liabilities, ['211'])
  const outputVatPayable = sumByPrefix(liabilities, ['212'])
  const loansPayable = sumByPrefix(liabilities, ['251', '25'])
  const shareCapital = sumByPrefix(equity, ['301'])
  const retainedEarnings = sumByPrefix(equity, ['302'])
  const currentNetIncome = sumByPrefix(equity, ['3099'])

  const earRow = options.claimedEar ?? (fsPack.bsCheck?.variances?.find(v => v.code === '6050')?.currentBalance ?? 0)
  const earCapRate = options.businessType === 'services' ? 0.01 : 0.005
  const earMaxDeductible = roundMoney(bsCheck.revenue * earCapRate)
  const earDisallowed = roundMoney(Math.max(0, earRow - earMaxDeductible))
  const secRegNo = text(options.secRegNo) || 'CS2021-048215'
  const rcitRate = bsCheck.netIncome <= 5000000 ? 0.2 : 0.25

  return [
    {
      noteNumber: 1,
      title: 'Corporate Information',
      amount: null,
      disclosure:
        entity +
        ' (SEC Reg. No. ' +
        secRegNo +
        ') is a domestic entity reporting for ' +
        period +
        ' ended ' +
        periodEnd +
        ' in Philippine Peso (PHP).'
    },
    {
      noteNumber: 2,
      title: 'Basis of Preparation and PFRS for SMEs',
      amount: null,
      disclosure:
        'Prepared under ' +
        framework +
        ' using historical cost convention and accrual basis accounting. Draft statements remain subject to Managing Partner review and are not yet filed with BIR or SEC.'
    },
    {
      noteNumber: 3,
      title: 'Cash and Cash Equivalents',
      amount: cashTotal,
      disclosure: 'Cash on hand and in bank totaled ' + pesoText(cashTotal) + ' as of ' + periodEnd + '.'
    },
    {
      noteNumber: 4,
      title: 'Trade Receivables',
      amount: receivablesTotal,
      disclosure:
        'Trade receivables totaled ' +
        pesoText(receivablesTotal) +
        ' (creditable input VAT recorded separately at ' +
        pesoText(inputVatTotal) +
        ').'
    },
    {
      noteNumber: 5,
      title: 'Inventories',
      amount: inventoryTotal,
      disclosure: 'Merchandise and packaging inventories carried at cost totaled ' + pesoText(inventoryTotal) + '.'
    },
    {
      noteNumber: 6,
      title: 'Property and Equipment',
      amount: ppeTotal,
      disclosure: 'Net carrying value of property and equipment after accumulated depreciation totaled ' + pesoText(ppeTotal) + '.'
    },
    {
      noteNumber: 7,
      title: 'Trade Payables and Statutory Taxes Payable',
      amount: roundMoney(tradePayables + ewtPayable + outputVatPayable),
      disclosure:
        'Trade payables ' +
        pesoText(tradePayables) +
        ', withholding tax payable ' +
        pesoText(ewtPayable) +
        ', and output VAT payable ' +
        pesoText(outputVatPayable) +
        ' (term loans: ' +
        pesoText(loansPayable) +
        ').'
    },
    {
      noteNumber: 8,
      title: 'Share Capital and Retained Earnings',
      amount: bsCheck.endingEquity,
      disclosure:
        'Share capital ' +
        pesoText(shareCapital) +
        ', beginning retained earnings ' +
        pesoText(retainedEarnings) +
        ', and current period net income ' +
        pesoText(currentNetIncome) +
        ' totaled ending equity of ' +
        pesoText(bsCheck.endingEquity) +
        '.'
    },
    {
      noteNumber: 9,
      title: 'Revenue and Cost of Sales',
      amount: bsCheck.grossProfit,
      disclosure:
        'Net revenue of ' +
        pesoText(bsCheck.revenue) +
        ' less cost of sales of ' +
        pesoText(bsCheck.costOfSales) +
        ' yielded gross profit of ' +
        pesoText(bsCheck.grossProfit) +
        '.'
    },
    {
      noteNumber: 10,
      title: 'Operating Expenses and RR 10-2002 EAR Disclosure',
      amount: bsCheck.operatingExpenses,
      disclosure:
        'Total operating expenses were ' +
        pesoText(bsCheck.operatingExpenses) +
        '. Under RR 10-2002 (' +
        roundPercent(earCapRate * 100) +
        '% cap), deductible EAR is capped at ' +
        pesoText(earMaxDeductible) +
        '; excess EAR of ' +
        pesoText(earDisallowed) +
        ' is non-deductible for income tax.'
    },
    {
      noteNumber: 11,
      title: 'Income Taxes under CREATE Act',
      amount: roundMoney(Math.max(0, bsCheck.netIncome + earDisallowed) * rcitRate),
      disclosure:
        'Under RA 11534 (CREATE Act), corporate income tax applies at ' +
        Math.round(rcitRate * 100) +
        '% RCIT (20% MSME rate when taxable income is up to PHP 5,000,000 and assets excluding land are up to PHP 100,000,000) compared against 2% MCIT where applicable.'
    }
  ]
}

/**
 * Builds deterministic Statement of Management's Responsibility (SMR) and Draft Independent
 * Auditor's Report under Philippine Standards on Auditing (PSA) and NIRC Sec. 232 / SEC SRC Rule 68.
 */
export function buildAuditReportDraft(fsPack, options = {}) {
  const { entity, period, periodEnd, framework = 'PFRS for SMEs', bsCheck } = fsPack
  const isCorporation = Boolean(options.isCorporation ?? true)
  const annualGrossSales = Number(options.annualizedSales ?? bsCheck.revenue * 4)
  const scopeLimitations = Array.isArray(options.scopeLimitations)
    ? options.scopeLimitations.map(text).filter(Boolean)
    : []

  const requiresAuditedFs = isCorporation || annualGrossSales > 3000000
  const opinionType = scopeLimitations.length > 0 ? 'qualified' : 'unqualified'

  const smr = {
    title: "Statement of Management's Responsibility for Financial Statements",
    entity,
    period,
    periodEnd,
    framework,
    status: 'Not yet signed or filed',
    body:
      'Management of ' +
      entity +
      ' is responsible for the preparation and fair presentation of the financial statements as of ' +
      periodEnd +
      ' in accordance with ' +
      framework +
      '. This draft is prepared for Managing Partner review and is not yet signed or filed with BIR or SEC.'
  }

  const opinionParagraph =
    opinionType === 'qualified'
      ? 'Draft Qualified Opinion (Except for): Except for the possible effects of the matter(s) described in the Basis for Qualified Opinion (' +
        scopeLimitations.join('; ') +
        '), the accompanying financial statements of ' +
        entity +
        ' as of ' +
        periodEnd +
        ' present fairly, in all material respects, its financial position (total assets ' +
        pesoText(bsCheck.totalAssets) +
        ') and performance (net income ' +
        pesoText(bsCheck.netIncome) +
        ') in accordance with ' +
        framework +
        '.'
      : 'Draft Unqualified Opinion: In our draft assessment pending completion of external audit procedures, the accompanying financial statements of ' +
        entity +
        ' as of ' +
        periodEnd +
        ' present fairly, in all material respects, its financial position (total assets ' +
        pesoText(bsCheck.totalAssets) +
        ') and performance (net income ' +
        pesoText(bsCheck.netIncome) +
        ') in accordance with ' +
        framework +
        '.'

  const basisForOpinion =
    opinionType === 'qualified'
      ? 'Scope limitations noted for External Auditor CPA review: ' + scopeLimitations.join('; ') + '. Audit conducted in accordance with Philippine Standards on Auditing (PSA) once engaged.'
      : 'Audit to be conducted in accordance with Philippine Standards on Auditing (PSA). No unresolved scope limitations are logged in the current sample close pack.'

  return {
    requiresAuditedFs,
    thresholdRule: 'NIRC Sec. 232 / SEC SRC Rule 68 (mandatory for corporations and gross annual sales above PHP 3,000,000)',
    annualGrossSales: roundMoney(annualGrossSales),
    smr,
    auditReport: {
      title: "Draft Independent Auditor's Report",
      status: 'DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW',
      opinionType,
      opinionParagraph,
      basisForOpinion,
      managementResponsibilities:
        'Management is responsible for preparing financial statements in accordance with ' +
        framework +
        ' and maintaining internal control necessary to prevent material misstatement.',
      auditorResponsibilities:
        'The independent External Auditor CPA obtains reasonable assurance about whether the financial statements as a whole are free from material misstatement under Philippine Standards on Auditing (PSA).',
      signOffGate:
        'Requires licensed PRC/BOA-accredited External Auditor CPA signature before BIR or SEC filing'
    }
  }
}

/** Builds the PFRS for SMEs Financial Statements pack, Notes 1-11, SMR, Draft Audit Report, and Partner review email draft. */
export function buildPfrsFsPack({
  entity,
  period,
  periodEnd,
  framework = 'PFRS for SMEs',
  tieOut,
  bsCheck,
  rows,
  isCorporation = true,
  secRegNo = 'CS2021-048215',
  annualizedSales,
  scopeLimitations = [],
  businessType = 'goods',
  claimedEar
}) {
  if (!tieOut.balanced) {
    throw new Error('Cannot build FS pack: trial balance is out of balance by ' + pesoText(Math.abs(tieOut.difference)))
  }

  if (!bsCheck.equationBalanced) {
    throw new Error('Cannot build FS pack: balance sheet equation is off by ' + pesoText(Math.abs(bsCheck.equationDifference)))
  }

  const grossMarginPercent = bsCheck.revenue > 0 ? roundPercent((bsCheck.grossProfit / bsCheck.revenue) * 100) : 0
  const netMarginPercent = bsCheck.revenue > 0 ? roundPercent((bsCheck.netIncome / bsCheck.revenue) * 100) : 0

  const cashBalance = rows
    .filter(row => row.type === 'asset' && text(row.code).startsWith('101'))
    .reduce((acc, row) => acc + naturalBalance(row), 0)

  const statements = {
    statementOfFinancialPosition: {
      assets: rows.filter(row => row.type === 'asset').map(row => ({ code: row.code, account: row.account, amount: naturalBalance(row) })),
      totalAssets: bsCheck.totalAssets,
      liabilities: rows.filter(row => row.type === 'liability').map(row => ({ code: row.code, account: row.account, amount: naturalBalance(row) })),
      totalLiabilities: bsCheck.totalLiabilities,
      equity: [
        ...rows.filter(row => row.type === 'equity').map(row => ({ code: row.code, account: row.account, amount: naturalBalance(row) })),
        { code: '3099', account: 'Current Period Net Income', amount: bsCheck.netIncome }
      ],
      totalEquity: bsCheck.endingEquity,
      totalLiabilitiesAndEquity: bsCheck.liabilitiesAndEquity
    },
    statementOfComprehensiveIncome: {
      revenue: bsCheck.revenue,
      costOfSales: bsCheck.costOfSales,
      grossProfit: bsCheck.grossProfit,
      grossMarginPercent,
      operatingExpenses: bsCheck.operatingExpenses,
      netIncome: bsCheck.netIncome,
      netMarginPercent
    },
    statementOfCashFlows: {
      operatingActivitiesNet: bsCheck.netIncome,
      endingCashAndEquivalents: roundMoney(cashBalance)
    },
    statementOfChangesInEquity: {
      beginningEquity: bsCheck.beginningEquity,
      netIncome: bsCheck.netIncome,
      endingEquity: bsCheck.endingEquity
    }
  }

  const basePack = {
    entity,
    period,
    periodEnd,
    framework,
    currency: 'PHP',
    tieOut,
    bsCheck,
    grossMarginPercent,
    netMarginPercent,
    statements
  }

  const notesToFs = buildNotesToFs(basePack, { secRegNo, businessType, claimedEar })
  const auditDraft = buildAuditReportDraft(basePack, { isCorporation, annualizedSales, scopeLimitations })

  const draftEmail = {
    subject: entity + ' ' + period + ' ' + framework + ' Financial Statements Pack',
    body: [
      'Hi Marco,',
      '',
      'Here is the draft ' + period + ' Financial Statements pack for ' + entity + ' prepared under ' + framework + ' as of ' + periodEnd + '.',
      '',
      'Trial balance tie-out: ' + pesoText(tieOut.totalDebits) + ' DR = ' + pesoText(tieOut.totalCredits) + ' CR (Balanced)',
      'Statement of Financial Position: Assets ' + pesoText(bsCheck.totalAssets) + ' = Liabilities ' + pesoText(bsCheck.totalLiabilities) + ' + Equity ' + pesoText(bsCheck.endingEquity),
      'Revenue: ' + pesoText(bsCheck.revenue),
      'Gross profit: ' + pesoText(bsCheck.grossProfit) + ' (' + grossMarginPercent + '%)',
      'Net income: ' + pesoText(bsCheck.netIncome) + ' (' + netMarginPercent + '%)',
      'Notes to FS: ' + notesToFs.length + ' structured PFRS for SMEs notes attached (Notes 1 to ' + notesToFs.length + ').',
      'Audit Report draft: ' + auditDraft.auditReport.opinionType + ' opinion draft prepared for licensed External Auditor CPA review.',
      '',
      'Flagged variances above ' + bsCheck.thresholdPercent + '%:',
      ...bsCheck.flaggedVariances.map(
        item => '- ' + item.code + ' ' + item.account + ': ' + pesoText(item.priorBalance) + ' to ' + pesoText(item.currentBalance) + ' (' + (item.changePercent === null ? 'new' : (item.changePercent > 0 ? '+' : '') + item.changePercent + '%') + ')'
      ),
      '',
      'Prepared by Alder & Finch Accounting for Managing Partner review.',
      'Not yet filed with BIR or SEC.'
    ].join('\n')
  }

  return {
    ...basePack,
    notesToFs,
    smr: auditDraft.smr,
    auditReportDraft: auditDraft,
    draftEmail
  }
}

/** Builds verified FS facts and peso-for-peso allowlists for the executive commentary AI agent. */
export function buildFsFacts(fsPack) {
  const { tieOut, bsCheck } = fsPack
  const facts = {
    firm: 'Alder & Finch Accounting',
    entity: fsPack.entity,
    period: fsPack.period,
    periodEnd: fsPack.periodEnd,
    framework: fsPack.framework,
    trialBalanceDebits: tieOut.totalDebits,
    trialBalanceCredits: tieOut.totalCredits,
    trialBalanceBalanced: tieOut.balanced,
    totalAssets: bsCheck.totalAssets,
    totalLiabilities: bsCheck.totalLiabilities,
    endingEquity: bsCheck.endingEquity,
    equationBalanced: bsCheck.equationBalanced,
    revenue: bsCheck.revenue,
    costOfSales: bsCheck.costOfSales,
    grossProfit: bsCheck.grossProfit,
    grossMarginPercent: fsPack.grossMarginPercent,
    operatingExpenses: bsCheck.operatingExpenses,
    netIncome: bsCheck.netIncome,
    netMarginPercent: fsPack.netMarginPercent,
    varianceThresholdPercent: bsCheck.thresholdPercent,
    flaggedVariances: bsCheck.flaggedVariances
  }

  const allowedPesos = [
    ...new Set([
      tieOut.totalDebits,
      tieOut.totalCredits,
      bsCheck.totalAssets,
      bsCheck.totalLiabilities,
      bsCheck.beginningEquity,
      bsCheck.endingEquity,
      bsCheck.revenue,
      bsCheck.costOfSales,
      bsCheck.grossProfit,
      bsCheck.operatingExpenses,
      bsCheck.netIncome,
      ...bsCheck.variances.flatMap(v => [v.currentBalance, v.priorBalance, v.changeAmount]),
      0
    ])
  ]

  const allowedPercents = [
    ...new Set([
      fsPack.grossMarginPercent,
      fsPack.netMarginPercent,
      bsCheck.thresholdPercent,
      ...bsCheck.variances.flatMap(v => (v.changePercent === null ? [] : [v.changePercent]))
    ])
  ]

  return { facts, allowedPesos, allowedPercents }
}

/** Peso-for-peso, percentage, and sign-off claim verification for the AI FS, Notes & Audit drafter. */
export function verifyCommentaryNumbers(commentary, allowedPesos, allowedPercents = []) {
  const fields = [
    commentary?.headline ?? '',
    commentary?.summary ?? '',
    ...(Array.isArray(commentary?.highlights) ? commentary.highlights : []),
    ...(Array.isArray(commentary?.watchItems) ? commentary.watchItems : []),
    ...(Array.isArray(commentary?.notesHighlights) ? commentary.notesHighlights : []),
    ...(Array.isArray(commentary?.auditReadinessNotes) ? commentary.auditReadinessNotes : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

  const BANNED_AUDIT_CLAIMS = [
    { pattern: /\baudit\s+report\s+(?:already\s+|has\s+been\s+)?signed\b/i, label: 'Claim that the Audit Report is already signed' },
    { pattern: /\b(?:already\s+)?filed\s+with\s+(?:the\s+)?(?:bir|sec)\b/i, label: 'Claim that statements are already filed with BIR/SEC' },
    { pattern: /\bguaranteed?\s+(?:no|zero)\s+(?:bir\s+)?audit\b/i, label: 'BIR audit guarantee claim' }
  ]

  for (const rule of BANNED_AUDIT_CLAIMS) {
    if (rule.pattern.test(combined)) {
      problems.push(rule.label)
    }
  }

  for (const match of combined.matchAll(PESO)) {
    const raw = match[0].trim()
    const amount = Number(match[1].replace(/,/g, ''))
    const ok = allowedPesos.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified Peso amount ' + raw + ' does not match the FS pack')
  }

  for (const match of combined.matchAll(PERCENT)) {
    const raw = match[0].trim()
    const pct = Number(match[1])
    const ok = allowedPercents.some(allowed => Math.abs(Math.abs(allowed) - pct) <= 0.1)

    if (!ok) problems.push('Unverified percentage ' + raw + ' does not match the FS pack')
  }

  return problems.join('; ')
}
