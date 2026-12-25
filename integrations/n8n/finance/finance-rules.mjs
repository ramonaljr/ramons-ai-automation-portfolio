/**
 * The rules of the Finance department: booked job lookup, 30% deposit invoice math,
 * duplicate invoice prevention, overdue due-date checks, solar job expenses and gross
 * margin totals, and code verification of AI monthly summary numbers.
 * Plain code, no AI. The Code nodes of the workflow hold the same logic.
 * Every date is a plain calendar date, YYYY-MM-DD.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000
const DOLLAR = /-?\$\s*(\d[\d,]*(?:\.\d{1,2})?)/g
const PERCENT = /-?(\d+(?:\.\d+)?)\s*%/g
const INVOICE_NUM = /^INV-(\d+)$/i
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const text = value => String(value ?? '').trim()
const utc = date => new Date(date + 'T00:00:00Z')
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const roundPercent = value => Math.round((Number(value) + Number.EPSILON) * 10) / 10

const moneyText = value => {
  const rounded = roundMoney(value)
  const hasCents = !Number.isInteger(rounded)

  return (
    '$' +
    rounded.toLocaleString('en-US', {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0
    })
  )
}

const dated = (value, where) => {
  const clean = text(value)

  if (!DATE.test(clean)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + value)

  const parsed = utc(clean)

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== clean) {
    throw new Error(where + ' has a date that is not real: ' + value)
  }

  return clean
}

const addDays = (date, days) => {
  const next = utc(dated(date, 'The date'))

  next.setUTCDate(next.getUTCDate() + days)

  return next.toISOString().slice(0, 10)
}

const diffDays = (fromDate, toDate) => Math.round((utc(toDate).getTime() - utc(fromDate).getTime()) / DAY_MS)

const whole = (value, min, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isInteger(number) || number < min) {
    throw new Error(what + ' is not a whole number of ' + min + ' or more')
  }

  return number
}

const nonNegativeAmount = (value, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isFinite(number) || number < 0) {
    throw new Error(what + ' is not a valid non-negative amount')
  }

  return roundMoney(number)
}

const invoicedQuote = (rows, quoteNumber) =>
  rows.find(row => text(row.quoteNumber).toUpperCase() === text(quoteNumber).toUpperCase())

export const longDate = date => {
  const day = utc(dated(date, 'The date'))

  return DAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()] + ' ' + day.getUTCFullYear()
}

/** The date in the form's own time zone: n8n writes it at the start of the timestamp. */
export function arrivalDay(submittedAt) {
  const day = text(submittedAt).slice(0, 10)

  if (!DATE.test(day)) throw new Error('The date the form arrived is missing')

  return dated(day, 'The arrival date')
}

export function findBookedJob(bookedRows, priceList, quoteNumber, existingInvoices = []) {
  const wanted = text(quoteNumber).toUpperCase()
  const found = bookedRows.filter(row => wanted && text(row.quoteNumber).toUpperCase() === wanted)

  if (!found.length) throw new Error('No booked job has the quote number ' + text(quoteNumber))

  if (new Set(found.map(row => text(row.name))).size > 1) {
    throw new Error('Quote ' + wanted + ' has more than one customer name')
  }

  const already = invoicedQuote(existingInvoices, wanted)

  if (already) {
    throw new Error(wanted + ' already has invoice ' + text(already.invoiceNumber) + ', so no duplicate invoice was created')
  }

  const prices = new Map()

  for (const row of priceList) {
    const item = text(row.item)

    if (!item) continue

    prices.set(item, nonNegativeAmount(row.unitPrice, 'The price of ' + item))
  }

  const grouped = new Map()

  for (const row of found) {
    const item = text(row.item)
    const qty = whole(row.qty, 1, 'The quantity of ' + item + ' in quote ' + wanted)

    if (!prices.has(item)) throw new Error('No price is listed for ' + item)

    const unitPrice = prices.get(item)
    const existing = grouped.get(item) ?? { item, qty: 0, unitPrice, lineTotal: 0 }

    existing.qty += qty
    existing.lineTotal = roundMoney(existing.qty * unitPrice)
    grouped.set(item, existing)
  }

  const items = [...grouped.values()]
  const totalAmount = roundMoney(items.reduce((sum, line) => sum + line.lineTotal, 0))

  return {
    quoteNumber: text(found[0].quoteNumber),
    name: text(found[0].name),
    email: text(found[0].email) || '',
    visitDate: text(found[0].visitDate) ? dated(found[0].visitDate, 'The visit date') : null,
    items,
    totalAmount
  }
}

function nextInvoiceNumber(existingInvoices = []) {
  let maxNumber = 2040

  for (const row of existingInvoices) {
    const match = text(row.invoiceNumber).match(INVOICE_NUM)

    if (match) maxNumber = Math.max(maxNumber, Number(match[1]))
  }

  return 'INV-' + String(maxNumber + 1)
}

/** Builds a draft deposit invoice (default 30%, due in 7 days) and refuses duplicate quotes. */
export function buildDepositInvoice(job, { invoiceDate, depositRate = 0.3, paymentTermsDays = 7, existingInvoices = [] } = {}) {
  const cleanDate = dated(invoiceDate, 'The invoice date')

  if (!Number.isFinite(depositRate) || depositRate <= 0 || depositRate > 1) {
    throw new Error('The deposit rate must be above 0 and no more than 1')
  }

  const terms = whole(paymentTermsDays, 0, 'The payment terms in days')
  const duplicate = invoicedQuote(existingInvoices, job.quoteNumber)

  if (duplicate) {
    throw new Error(job.quoteNumber + ' already has invoice ' + text(duplicate.invoiceNumber) + ', so no duplicate invoice was created')
  }

  const totalAmount = nonNegativeAmount(job.totalAmount, 'The total amount for ' + job.quoteNumber)

  if (totalAmount <= 0) throw new Error('Cannot create a deposit invoice for a zero total')

  const depositAmount = roundMoney(totalAmount * depositRate)
  const balanceAfterDeposit = roundMoney(totalAmount - depositAmount)
  const dueDate = addDays(cleanDate, terms)
  const invoiceNumber = nextInvoiceNumber(existingInvoices)
  const percentLabel = Math.round(depositRate * 100) + '%'

  const draftEmail = {
    subject: 'Deposit invoice ' + invoiceNumber + ' for quote ' + job.quoteNumber,
    body: [
      'Hi ' + job.name + ',',
      '',
      'Thank you for booking your Brightfold Solar install (quote ' + job.quoteNumber + ').',
      'Here is your ' + percentLabel + ' deposit invoice:',
      ...job.items.map(line => '- ' + line.qty + ' x ' + line.item + ': ' + moneyText(line.lineTotal)),
      '',
      'Job total: ' + moneyText(totalAmount),
      'Deposit due (' + percentLabel + '): ' + moneyText(depositAmount),
      'Remaining balance after install: ' + moneyText(balanceAfterDeposit),
      'Invoice number: ' + invoiceNumber,
      'Due date: ' + longDate(dueDate),
      '',
      'Please reply if you have any questions before paying.',
      '',
      'Brightfold Solar'
    ].join('\n')
  }

  return {
    invoiceNumber,
    quoteNumber: job.quoteNumber,
    name: job.name,
    email: job.email || '',
    invoiceDate: cleanDate,
    dueDate,
    depositRate,
    totalAmount,
    depositAmount,
    balanceAfterDeposit,
    status: 'draft',
    draftEmail
  }
}

/** Checks existing invoices against today's date to flag overdue, due-today and upcoming deposits. */
export function checkOverdueInvoices(invoices, today) {
  const cleanToday = dated(today, 'Today')
  const overdue = []
  const dueToday = []
  const upcoming = []

  for (const row of invoices) {
    const invoiceNumber = text(row.invoiceNumber)

    if (!invoiceNumber) continue

    const depositAmount = nonNegativeAmount(row.depositAmount, 'The deposit amount of ' + invoiceNumber)
    const amountPaid = nonNegativeAmount(row.amountPaid ?? 0, 'The amount paid on ' + invoiceNumber)
    const balanceDue = roundMoney(Math.max(0, depositAmount - amountPaid))

    if (text(row.status).toLowerCase() === 'paid' || balanceDue <= 0) continue

    const dueDate = dated(row.dueDate, 'Invoice ' + invoiceNumber)
    const daysOverdue = diffDays(dueDate, cleanToday)
    const entry = {
      invoiceNumber,
      quoteNumber: text(row.quoteNumber),
      name: text(row.name),
      dueDate,
      depositAmount,
      amountPaid,
      balanceDue,
      daysOverdue
    }

    if (daysOverdue > 0) {
      overdue.push({
        ...entry,
        state: 'overdue',
        reminder: 'overdue_follow_up',
        severity: daysOverdue >= 8 ? 'firm' : 'gentle'
      })
    } else if (daysOverdue === 0) {
      dueToday.push({
        ...entry,
        state: 'due_today',
        reminder: 'due_today_reminder',
        severity: 'gentle'
      })
    } else {
      upcoming.push({
        ...entry,
        state: 'upcoming',
        reminder: Math.abs(daysOverdue) <= 2 ? 'due_soon' : 'none',
        severity: 'none'
      })
    }
  }

  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue || a.invoiceNumber.localeCompare(b.invoiceNumber))

  const overdueTotal = roundMoney(overdue.reduce((sum, item) => sum + item.balanceDue, 0))

  return { overdue, dueToday, upcoming, overdueTotal }
}

/** Matches recorded job costs for solar panels, inverter, battery, permits and labour, then calculates gross margin. */
export function logJobExpenses(quoteNumber, totalRevenue, costRows) {
  const wanted = text(quoteNumber).toUpperCase()
  const revenue = nonNegativeAmount(totalRevenue, 'The revenue for ' + wanted)

  if (revenue <= 0) throw new Error('The revenue for ' + wanted + ' must be above 0')

  const matched = costRows.filter(row => wanted && text(row.quoteNumber).toUpperCase() === wanted)

  if (!matched.length) throw new Error('No job costs are recorded for ' + wanted)

  const byCategory = {}
  const lines = []
  let totalCost = 0

  for (const row of matched) {
    const item = text(row.item)
    const category = text(row.category).toLowerCase()

    if (!item) throw new Error('A job cost row for ' + wanted + ' has no item name')
    if (!category) throw new Error('The job cost "' + item + '" has no category')

    const amount = nonNegativeAmount(row.amount, 'The cost of ' + item)

    lines.push({ item, category, amount })
    byCategory[category] = roundMoney((byCategory[category] ?? 0) + amount)
    totalCost = roundMoney(totalCost + amount)
  }

  const grossMargin = roundMoney(revenue - totalCost)
  const marginPercent = roundPercent((grossMargin / revenue) * 100)

  return {
    quoteNumber: text(quoteNumber),
    lines,
    byCategory,
    totalRevenue: revenue,
    totalCost,
    grossMargin,
    marginPercent
  }
}

/** Builds the exact numeric facts passed to the finance-summary AI agent and the allowlist checked afterwards. */
export function buildSummaryFacts({ job, depositInvoice, paymentStatus, expenses, existingInvoices = [] }) {
  const validInvoices = existingInvoices.filter(row => text(row.invoiceNumber))
  const paidDeposits = roundMoney(
    validInvoices
      .filter(row => text(row.status).toLowerCase() === 'paid')
      .reduce((sum, row) => sum + nonNegativeAmount(row.amountPaid ?? 0, 'The paid amount of ' + row.invoiceNumber), 0)
  )
  const totalInvoicedDeposits = roundMoney(
    validInvoices.reduce((sum, row) => sum + nonNegativeAmount(row.depositAmount, 'The deposit of ' + row.invoiceNumber), 0) +
      depositInvoice.depositAmount
  )

  const facts = {
    company: 'Brightfold Solar',
    quoteNumber: job.quoteNumber,
    customerName: job.name,
    invoiceNumber: depositInvoice.invoiceNumber,
    dueDate: depositInvoice.dueDate,
    jobTotal: depositInvoice.totalAmount,
    depositRatePercent: roundPercent(depositInvoice.depositRate * 100),
    depositAmount: depositInvoice.depositAmount,
    balanceAfterDeposit: depositInvoice.balanceAfterDeposit,
    jobCost: expenses.totalCost,
    partsCost: roundMoney(expenses.byCategory.parts ?? 0),
    permitsCost: roundMoney(expenses.byCategory.permits ?? 0),
    labourCost: roundMoney(expenses.byCategory.labour ?? 0),
    grossMargin: expenses.grossMargin,
    marginPercent: expenses.marginPercent,
    paidDeposits,
    overdueCount: paymentStatus.overdue.length,
    overdueTotal: paymentStatus.overdueTotal,
    overdueInvoices: paymentStatus.overdue.map(inv => ({
      invoiceNumber: inv.invoiceNumber,
      name: inv.name,
      balanceDue: inv.balanceDue,
      daysOverdue: inv.daysOverdue
    })),
    totalInvoicedDeposits
  }

  const allowedDollars = new Set([
    ...job.items.map(line => roundMoney(line.lineTotal)),
    ...expenses.lines.map(line => roundMoney(line.amount)),
    facts.jobTotal,
    facts.depositAmount,
    facts.balanceAfterDeposit,
    facts.jobCost,
    facts.partsCost,
    facts.permitsCost,
    facts.labourCost,
    facts.grossMargin,
    facts.paidDeposits,
    facts.overdueTotal,
    facts.totalInvoicedDeposits,
    ...paymentStatus.overdue.map(inv => roundMoney(inv.balanceDue))
  ])

  const allowedPercents = new Set([facts.depositRatePercent, facts.marginPercent])

  return {
    facts,
    allowedDollars: [...allowedDollars],
    allowedPercents: [...allowedPercents]
  }
}

/**
 * Empty string when every dollar amount and percentage in the AI summary matches the allowed
 * numbers computed by code. Any invented or altered number fails loudly.
 */
export function verifySummaryNumbers(summary, allowedDollars, allowedPercents = []) {
  const fields = [
    summary?.headline ?? '',
    summary?.summary ?? '',
    ...(Array.isArray(summary?.highlights) ? summary.highlights : []),
    ...(Array.isArray(summary?.watchItems) ? summary.watchItems : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

  for (const match of combined.matchAll(DOLLAR)) {
    const raw = match[0].trim()
    const amount = Number(match[1].replace(/,/g, ''))
    const ok = allowedDollars.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified dollar amount ' + raw + ' is not in the finance records')
  }

  for (const match of combined.matchAll(PERCENT)) {
    const raw = match[0].trim()
    const pct = Number(match[1])
    const ok = allowedPercents.some(allowed => Math.abs(Math.abs(allowed) - pct) <= 0.1)

    if (!ok) problems.push('Unverified percentage ' + raw + ' is not in the finance records')
  }

  return problems.join('; ')
}

/** Run again after approval before appending to Accounts log so nothing is double-written. */
export function checkStillUninvoiced(accountsLog, quoteNumber) {
  const existing = invoicedQuote(accountsLog, quoteNumber)

  if (existing) {
    throw new Error(
      quoteNumber + ' already has invoice ' + text(existing.invoiceNumber) + ' in Accounts, so nothing was written'
    )
  }
}
