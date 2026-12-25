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

/** Builds the PFRS for SMEs Financial Statements pack and Partner review email draft. */
export function buildPfrsFsPack({ entity, period, periodEnd, framework = 'PFRS for SMEs', tieOut, bsCheck, rows }) {
  if (!tieOut.balanced) {
    throw new Error('Cannot build FS pack: trial balance is out of balance by ' + pesoText(Math.abs(tieOut.difference)))
  }

  if (!bsCheck.equationBalanced) {
    throw new Error('Cannot build FS pack: balance sheet equation is off by ' + pesoText(Math.abs(bsCheck.equationDifference)))
  }

  const grossMarginPercent = bsCheck.revenue > 0 ? roundPercent((bsCheck.grossProfit / bsCheck.revenue) * 100) : 0
  const netMarginPercent = bsCheck.revenue > 0 ? roundPercent((bsCheck.netIncome / bsCheck.revenue) * 100) : 0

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
    }
  }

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
    entity,
    period,
    periodEnd,
    framework,
    currency: 'PHP',
    tieOut,
    bsCheck,
    grossMarginPercent,
    netMarginPercent,
    statements,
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

/** Peso-for-peso and percentage verification for the AI FS executive commentary. */
export function verifyCommentaryNumbers(commentary, allowedPesos, allowedPercents = []) {
  const fields = [
    commentary?.headline ?? '',
    commentary?.summary ?? '',
    ...(Array.isArray(commentary?.highlights) ? commentary.highlights : []),
    ...(Array.isArray(commentary?.watchItems) ? commentary.watchItems : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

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
