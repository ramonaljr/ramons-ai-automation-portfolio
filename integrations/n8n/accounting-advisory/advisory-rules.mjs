/**
 * Deterministic rules for the Advisory & Client Care department of Alder & Finch Accounting.
 * Pure JavaScript, no AI. The Code nodes inside advisory.json run the exact same logic.
 * Every date is a plain calendar date, YYYY-MM-DD.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const BANNED_ADVISORY_CLAIMS = [
  { pattern: /\bguaranteed?\s+(?:no|zero)\s+(?:bir\s+)?audit\b/i, label: 'BIR audit guarantee claim' },
  { pattern: /\baudit[- ]proof\b/i, label: 'audit-proof claim' },
  { pattern: /\bno\s+chance\s+of\s+(?:a\s+)?(?:bir\s+)?loa\b/i, label: 'no-LOA audit guarantee claim' },
  { pattern: /\bpenalty\s+(?:waiver|forgiveness)\s+guaranteed\b/i, label: 'guaranteed penalty waiver claim' },
  { pattern: /\bautomatic(?:ally)?\s+(?:tax[- ]exempt|exempt\s+from\s+bir)\b/i, label: 'automatic tax exemption claim' }
]

const text = value => String(value ?? '').trim()
const utc = date => new Date(date + 'T00:00:00Z')

const validDate = (value, where) => {
  const day = text(value)

  if (!DATE.test(day)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + day)

  const parsed = utc(day)

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw new Error(where + ' has an invalid calendar date: ' + day)
  }

  return day
}

const addDays = (date, days) => {
  const next = utc(date)

  next.setUTCDate(next.getUTCDate() + days)

  return next.toISOString().slice(0, 10)
}

/** Shifts Saturday or Sunday forward to Monday. */
export function nextWeekday(date) {
  let day = validDate(date, 'Deadline date')

  while ([0, 6].includes(utc(day).getUTCDay())) day = addDays(day, 1)

  return day
}

/** Adds business days (Mon-Fri) to a YYYY-MM-DD date. */
export function addBusinessDays(startDate, businessDays = 3) {
  let day = validDate(startDate, 'Start date')
  let remaining = Number(businessDays)

  if (!Number.isInteger(remaining) || remaining < 1) {
    throw new Error('businessDays must be a whole number of 1 or more')
  }

  while (remaining > 0) {
    day = addDays(day, 1)

    if (![0, 6].includes(utc(day).getUTCDay())) remaining -= 1
  }

  return day
}

/** Extracts calendar day in the submitted timestamp's own offset. */
export function arrivalDay(submittedAt) {
  const day = text(submittedAt).slice(0, 10)

  if (!DATE.test(day)) throw new Error('The arrival timestamp is missing a YYYY-MM-DD date')

  return validDate(day, 'The form arrival date')
}

export function findClient(clients, clientCode) {
  const wanted = text(clientCode).toUpperCase()
  const found = clients.filter(row => wanted && text(row.clientCode).toUpperCase() === wanted)

  if (!found.length) throw new Error('No client found with code ' + text(clientCode))
  if (found.length > 1) throw new Error('Client code ' + wanted + ' appears more than once')

  const row = found[0]

  if (!text(row.company) || !text(row.email)) {
    throw new Error('Client ' + wanted + ' is missing company name or email')
  }

  return {
    clientCode: text(row.clientCode),
    company: text(row.company),
    tin: text(row.tin),
    contactName: text(row.contactName),
    email: text(row.email),
    businessType: text(row.businessType)
  }
}

/**
 * Computes BIR quarterly filing deadlines after a quarter-end date (e.g. 2026-09-30):
 * - 2550Q: +25 days (next weekday if weekend)
 * - 1601-EQ + QAP: last day of the following month (next weekday if weekend)
 * - 0619-E (next month): 10th of the 2nd month after quarter end (next weekday if weekend)
 * - 1702Q: +60 days (next weekday if weekend)
 */
export function birDeadlinesForQuarter(periodEnd) {
  const end = validDate(periodEnd, 'periodEnd')
  const [y, m] = end.split('-').map(Number)

  // Last day of the month immediately following quarter end
  const ewtQuarterMonthEnd = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)
  // 10th day of the 2nd month after quarter end (e.g. Nov 10 for Oct 0619-E)
  const monthAfter2Year = m + 2 > 12 ? y + 1 : y
  const monthAfter2 = ((m + 2 - 1) % 12) + 1
  const ewtMonthly = String(monthAfter2Year).padStart(4, '0') + '-' + String(monthAfter2).padStart(2, '0') + '-10'

  return [
    { form: 'BIR Form 2550Q', description: 'Quarterly VAT return', dueDate: nextWeekday(addDays(end, 25)) },
    { form: 'BIR Form 1601-EQ + QAP', description: 'Quarterly EWT return', dueDate: nextWeekday(ewtQuarterMonthEnd) },
    { form: 'BIR Form 0619-E', description: 'Monthly EWT remittance (first month of next quarter)', dueDate: nextWeekday(ewtMonthly) },
    { form: 'BIR Form 1702Q', description: 'Quarterly corporate income tax return', dueDate: nextWeekday(addDays(end, 60)) }
  ]
}

/**
 * Checks that an advisory draft cites only reference guide topics,
 * invents zero percentage tax rates, and makes zero BIR audit guarantees.
 */
export function checkAdvisoryReply(reply, referenceGuide, allowedRatesPercent = []) {
  const problems = []

  if (!reply || typeof reply !== 'object') return 'The advisory reply is missing'

  const subject = text(reply.subject)
  const body = text(reply.body)

  if (!subject) problems.push('The advisory reply has no subject')
  if (!body) problems.push('The advisory reply has no body')

  const validTopics = new Set(referenceGuide.map(row => text(row.topic).toLowerCase()))
  const citedTopics = Array.isArray(reply.citedTopics) ? reply.citedTopics : []

  if (!citedTopics.length) {
    problems.push('The advisory reply cites no topics from the reference guide')
  }

  for (const topic of citedTopics) {
    const cleaned = text(topic)

    if (!validTopics.has(cleaned.toLowerCase())) {
      problems.push('Unknown reference topic cited: ' + (cleaned || '(blank)'))
    }
  }

  const combined = subject + '\n' + body

  for (const rule of BANNED_ADVISORY_CLAIMS) {
    if (rule.pattern.test(combined)) {
      problems.push('Banned claim found: ' + rule.label)
    }
  }

  const allowedSet = new Set(allowedRatesPercent.map(Number))

  for (const match of combined.matchAll(/(\d+(?:\.\d+)?)\s*%/g)) {
    const rate = Number(match[1])

    if (!allowedSet.has(rate)) {
      problems.push('Unverified tax rate mentioned: ' + match[0])
    }
  }

  return problems.join('; ')
}

/** Exact topic count verifier for the Client query summary AI. */
export function checkQuerySummary(summary, queryLog) {
  const problems = []

  if (!summary || typeof summary !== 'object') return 'The query summary is missing'
  if (!text(summary.summary)) problems.push('The query summary text is empty')

  if (!Array.isArray(summary.topics) || !summary.topics.length) {
    problems.push('The query summary lists no topics')

    return problems.join('; ')
  }

  const expected = new Map()

  for (const row of queryLog) {
    const topic = text(row.topic)

    if (!topic) continue

    const key = topic.toLowerCase()
    const current = expected.get(key) ?? { topic, count: 0 }

    current.count += 1
    expected.set(key, current)
  }

  const actual = new Map()

  for (const item of summary.topics) {
    const topic = text(item?.topic)

    if (!topic) {
      problems.push('A topic in the query summary is blank')
      continue
    }

    const key = topic.toLowerCase()
    const count = Number(item?.count)

    if (!Number.isInteger(count) || count < 1) {
      problems.push(topic + ': count ' + item?.count + ' is not a whole number of 1 or more')
      continue
    }

    if (actual.has(key)) {
      problems.push(topic + ': listed more than once')
      continue
    }

    actual.set(key, { topic, count })
  }

  for (const [key, exp] of expected) {
    const act = actual.get(key)

    if (!act) problems.push(exp.topic + ': log has ' + exp.count + ', summary has 0')
    else if (act.count !== exp.count) problems.push(exp.topic + ': log has ' + exp.count + ', summary has ' + act.count)
  }

  for (const [key, act] of actual) {
    if (!expected.has(key)) problems.push(act.topic + ': log has 0, summary has ' + act.count)
  }

  return problems.join('; ')
}

export const longDate = date => {
  const day = utc(validDate(date, 'The date'))

  return DAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()] + ' ' + day.getUTCFullYear()
}

export function buildAdvisoryDraft({ client, reply, reviewCallDate, deadlines }) {
  return {
    to: text(client.email),
    subject: text(reply.subject),
    body: [
      text(reply.body),
      '',
      'Proposed Partner review call: ' + longDate(reviewCallDate) + ' (10:00 AM PHT)',
      'Upcoming BIR filing deadlines:',
      ...deadlines.map(item => '- ' + item.form + ': ' + longDate(item.dueDate) + ' (' + item.description + ')'),
      '',
      'Alder & Finch Accounting (Makati, Metro Manila)'
    ].join('\n')
  }
}

const round2 = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100

/** TRAIN Law (2023 onward) Philippine individual graduated income tax brackets. */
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
 * Deterministic Philippine tax regime comparison for the AI Tax Consultant.
 * Never lets an LLM calculate tax rates or peso comparisons.
 */
export function compareTaxRegimes({
  entityType,
  annualGrossSales,
  costOfSales = 0,
  operatingExpenses = 0,
  totalAssetsExclLand = 0,
  mcitApplicable = true
}) {
  const type = text(entityType).toLowerCase()

  if (type !== 'individual' && type !== 'corporation') {
    throw new Error('entityType must be "individual" or "corporation", got: ' + type)
  }

  const sales = round2(Math.max(0, Number(annualGrossSales)))
  const cos = round2(Math.max(0, Number(costOfSales)))
  const opex = round2(Math.max(0, Number(operatingExpenses)))
  const assets = round2(Math.max(0, Number(totalAssetsExclLand)))

  const VAT_THRESHOLD = 3000000
  const exceedsVatThreshold = sales > VAT_THRESHOLD
  const salesTaxForm = exceedsVatThreshold ? 'BIR Form 2550Q (12% VAT)' : 'BIR Form 2551Q (3% Percentage Tax)'
  const percentageTaxDue = exceedsVatThreshold ? 0 : round2(sales * 0.03)
  const disclaimer =
    'Illustrative computation for Managing Partner review; formal BIR ruling or tax election requires Partner sign-off.'

  if (type === 'individual') {
    const options = []

    if (!exceedsVatThreshold) {
      const eightPctTax = round2(Math.max(0, sales - 250000) * 0.08)

      options.push({
        regime: '8_percent_flat',
        label: '8% Flat Income Tax Option (in lieu of graduated + 3% 2551Q)',
        incomeTaxDue: eightPctTax,
        percentageTaxDue: 0,
        totalTaxDue: eightPctTax
      })
    }

    const osdTaxable = round2(sales * 0.6)
    const osdIncomeTax = computeTrainIndividualTax(osdTaxable)

    options.push({
      regime: 'graduated_osd',
      label: 'Graduated Rates + 40% OSD' + (exceedsVatThreshold ? ' (VAT-registered)' : ' + 3% 2551Q'),
      incomeTaxDue: osdIncomeTax,
      percentageTaxDue,
      totalTaxDue: round2(osdIncomeTax + percentageTaxDue)
    })

    const itemizedTaxable = round2(Math.max(0, sales - cos - opex))
    const itemizedIncomeTax = computeTrainIndividualTax(itemizedTaxable)

    options.push({
      regime: 'graduated_itemized',
      label: 'Graduated Rates + Itemized Deductions' + (exceedsVatThreshold ? ' (VAT-registered)' : ' + 3% 2551Q'),
      incomeTaxDue: itemizedIncomeTax,
      percentageTaxDue,
      totalTaxDue: round2(itemizedIncomeTax + percentageTaxDue)
    })

    options.sort((a, b) => a.totalTaxDue - b.totalTaxDue)

    return {
      entityType: type,
      annualGrossSales: sales,
      vatThreshold: VAT_THRESHOLD,
      exceedsVatThreshold,
      salesTaxForm,
      options,
      lowestTaxRegime: options[0],
      disclaimer
    }
  }

  const grossIncome = round2(Math.max(0, sales - cos))
  const netTaxableIncome = round2(Math.max(0, grossIncome - opex))
  const isMsme = netTaxableIncome <= 5000000 && assets <= 100000000
  const rcitRate = isMsme ? 0.2 : 0.25
  const rcitDue = round2(netTaxableIncome * rcitRate)
  const mcitDue = mcitApplicable ? round2(grossIncome * 0.02) : 0
  const applicableBasis = mcitApplicable && mcitDue > rcitDue ? 'MCIT' : 'RCIT'
  const incomeTaxDue = applicableBasis === 'MCIT' ? mcitDue : rcitDue

  return {
    entityType: type,
    annualGrossSales: sales,
    vatThreshold: VAT_THRESHOLD,
    exceedsVatThreshold,
    salesTaxForm,
    isMsme,
    grossIncome,
    netTaxableIncome,
    rcitRate,
    rcitDue,
    mcitApplicable: Boolean(mcitApplicable),
    mcitDue,
    applicableBasis,
    incomeTaxDue,
    percentageTaxDue,
    options: [
      {
        regime: isMsme ? 'msme_rcit_20' : 'standard_rcit_25',
        label: isMsme ? '20% MSME RCIT (CREATE Act)' : '25% Standard RCIT (CREATE Act)',
        incomeTaxDue: rcitDue,
        percentageTaxDue,
        totalTaxDue: round2(rcitDue + percentageTaxDue)
      },
      {
        regime: 'mcit_2',
        label: '2% MCIT on Gross Income (4th taxable year onward)',
        incomeTaxDue: mcitDue,
        percentageTaxDue,
        totalTaxDue: round2(mcitDue + percentageTaxDue)
      }
    ],
    lowestTaxRegime: {
      regime: applicableBasis === 'MCIT' ? 'mcit_2' : isMsme ? 'msme_rcit_20' : 'standard_rcit_25',
      incomeTaxDue,
      percentageTaxDue,
      totalTaxDue: round2(incomeTaxDue + percentageTaxDue)
    },
    disclaimer
  }
}
