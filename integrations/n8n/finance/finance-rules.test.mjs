import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  arrivalDay,
  buildDepositInvoice,
  buildSummaryFacts,
  checkOverdueInvoices,
  checkStillUninvoiced,
  findBookedJob,
  logJobExpenses,
  verifySummaryNumbers
} from './finance-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))
const dana = findBookedJob(data.bookedJobs, data.priceList, 'BF-1042', data.invoices)

test('finds a booked job case-insensitively and totals price list items', () => {
  const job = findBookedJob(data.bookedJobs, data.priceList, ' bf-1042 ', data.invoices)

  assert.equal(job.quoteNumber, 'BF-1042')
  assert.equal(job.name, 'Dana Whitlock')
  assert.equal(job.email, 'dana@example.com')
  assert.equal(job.totalAmount, 17700)
  assert.deepEqual(job.items, [
    { item: '6.6 kW solar system, installed', qty: 1, unitPrice: 7900, lineTotal: 7900 },
    { item: '10 kWh battery, installed', qty: 1, unitPrice: 9800, lineTotal: 9800 }
  ])
})

test('prevents duplicate invoicing and catches bad booked job data', () => {
  assert.throws(() => findBookedJob(data.bookedJobs, data.priceList, 'BF-1043', data.invoices), /already has invoice INV-2043/)
  assert.throws(() => findBookedJob(data.bookedJobs, data.priceList, 'BF-9999', data.invoices), /No booked job/)
  assert.throws(
    () =>
      findBookedJob(
        [
          { quoteNumber: 'BF-1', name: 'A', item: 'EV charger, installed', qty: 1 },
          { quoteNumber: 'BF-1', name: 'B', item: 'EV charger, installed', qty: 1 }
        ],
        data.priceList,
        'BF-1'
      ),
    /more than one customer name/
  )
  assert.throws(
    () =>
      findBookedJob(
        [{ quoteNumber: 'BF-1', name: 'A', item: 'Unknown kit', qty: 1 }],
        data.priceList,
        'BF-1'
      ),
    /No price is listed for Unknown kit/
  )
})

test('computes the exact 30% deposit invoice, balance, due date and sequential invoice number', () => {
  const invoice = buildDepositInvoice(dana, {
    invoiceDate: '2026-12-28',
    depositRate: 0.3,
    paymentTermsDays: 7,
    existingInvoices: data.invoices
  })

  assert.equal(invoice.invoiceNumber, 'INV-2044')
  assert.equal(invoice.totalAmount, 17700)
  assert.equal(invoice.depositAmount, 5310)
  assert.equal(invoice.balanceAfterDeposit, 12390)
  assert.equal(invoice.dueDate, '2027-01-04')
  assert.equal(invoice.status, 'draft')
  assert.equal(invoice.draftEmail.subject, 'Deposit invoice INV-2044 for quote BF-1042')
  assert.match(invoice.draftEmail.body, /\$5,310/)
  assert.match(invoice.draftEmail.body, /\$17,700/)
  assert.match(invoice.draftEmail.body, /Monday 4 January 2027/)
})

test('rounds fractional deposit cents cleanly and blocks invalid rates or duplicate invoices', () => {
  const smallJob = { ...dana, quoteNumber: 'BF-2000', totalAmount: 1001 }
  const invoice = buildDepositInvoice(smallJob, { invoiceDate: '2026-12-28', depositRate: 0.3, paymentTermsDays: 7 })

  assert.equal(invoice.depositAmount, 300.3)
  assert.equal(invoice.balanceAfterDeposit, 700.7)
  assert.throws(() => buildDepositInvoice(dana, { invoiceDate: '2026-12-28', depositRate: 0 }), /deposit rate/)
  assert.throws(
    () => buildDepositInvoice(dana, { invoiceDate: '2026-12-28', existingInvoices: [{ invoiceNumber: 'INV-2099', quoteNumber: 'BF-1042' }] }),
    /already has invoice INV-2099/
  )
})

test('checks overdue balances, ignores paid invoices and classifies due dates accurately', () => {
  const result = checkOverdueInvoices(
    [
      ...data.invoices,
      {
        invoiceNumber: 'INV-2045',
        quoteNumber: 'BF-1045',
        name: 'Due Today Customer',
        dueDate: '2026-12-28',
        depositAmount: 1200,
        amountPaid: 0,
        status: 'sent'
      },
      {
        invoiceNumber: 'INV-2046',
        quoteNumber: 'BF-1046',
        name: 'Upcoming Customer',
        dueDate: '2026-12-30',
        depositAmount: 1500,
        amountPaid: 500,
        status: 'sent'
      }
    ],
    '2026-12-28'
  )

  assert.equal(result.overdue.length, 1)
  assert.equal(result.overdue[0].invoiceNumber, 'INV-2043')
  assert.equal(result.overdue[0].balanceDue, 2790)
  assert.equal(result.overdue[0].daysOverdue, 11)
  assert.equal(result.overdue[0].severity, 'firm')
  assert.equal(result.overdueTotal, 2790)
  assert.equal(result.dueToday.length, 1)
  assert.equal(result.dueToday[0].invoiceNumber, 'INV-2045')
  assert.equal(result.upcoming.length, 1)
  assert.equal(result.upcoming[0].balanceDue, 1000)
  assert.equal(result.upcoming[0].reminder, 'due_soon')
})

test('stops when an unpaid invoice has an invalid due date', () => {
  assert.throws(
    () =>
      checkOverdueInvoices(
        [{ invoiceNumber: 'INV-9', quoteNumber: 'BF-9', name: 'X', dueDate: '12/17/2026', depositAmount: 500, amountPaid: 0, status: 'sent' }],
        '2026-12-28'
      ),
    /YYYY-MM-DD/
  )
})

test('logs BF-1042 solar panels, battery, permits and labour costs and computes gross margin', () => {
  const expenses = logJobExpenses('BF-1042', dana.totalAmount, data.jobCosts)

  assert.equal(expenses.totalRevenue, 17700)
  assert.equal(expenses.totalCost, 13280)
  assert.equal(expenses.grossMargin, 4420)
  assert.equal(expenses.marginPercent, 25)
  assert.deepEqual(expenses.byCategory, {
    parts: 11400,
    permits: 530,
    labour: 1350
  })
})

test('stops expense calculation on missing costs, blank item or negative amount', () => {
  assert.throws(() => logJobExpenses('BF-8888', 5000, data.jobCosts), /No job costs are recorded/)
  assert.throws(() => logJobExpenses('BF-1', 5000, [{ quoteNumber: 'BF-1', item: '', category: 'parts', amount: 100 }]), /no item name/)
  assert.throws(() => logJobExpenses('BF-1', 5000, [{ quoteNumber: 'BF-1', item: 'Cable', category: 'parts', amount: -20 }]), /non-negative/)
})

test('verifies AI monthly summary numbers and rejects any invented dollar amount or percentage', () => {
  const invoice = buildDepositInvoice(dana, {
    invoiceDate: '2026-12-28',
    depositRate: 0.3,
    paymentTermsDays: 7,
    existingInvoices: data.invoices
  })
  const payments = checkOverdueInvoices(data.invoices, '2026-12-28')
  const expenses = logJobExpenses('BF-1042', dana.totalAmount, data.jobCosts)
  const { facts, allowedDollars, allowedPercents } = buildSummaryFacts({
    job: dana,
    depositInvoice: invoice,
    paymentStatus: payments,
    expenses,
    existingInvoices: data.invoices
  })

  assert.equal(facts.totalInvoicedDeposits, 9870)
  assert.equal(facts.paidDeposits, 1770)

  const goodSummary = {
    headline: 'Brightfold Solar December update: $17,700 job booked with 25% margin',
    summary: 'Draft deposit invoice INV-2044 is ready for $5,310 (30% of $17,700). Job costs total $13,280, leaving a $4,420 gross margin.',
    highlights: ['Paid deposits collected so far total $1,770.', 'Total deposits invoiced including this draft reach $9,870.'],
    watchItems: ['Invoice INV-2043 for Helen Marsh has $2,790 overdue by 11 days.']
  }

  assert.equal(verifySummaryNumbers(goodSummary, allowedDollars, allowedPercents), '')

  const inventedDollar = {
    ...goodSummary,
    summary: goodSummary.summary + ' A neighbour paid $8,200 for the battery.'
  }

  assert.match(verifySummaryNumbers(inventedDollar, allowedDollars, allowedPercents), /Unverified dollar amount \$8,200/)

  const inventedPercent = {
    ...goodSummary,
    watchItems: ['Projected margin could reach 38% next quarter.']
  }

  assert.match(verifySummaryNumbers(inventedPercent, allowedDollars, allowedPercents), /Unverified percentage 38%/)
})

test('blocks writing to Accounts if the quote was invoiced while waiting for approval', () => {
  assert.doesNotThrow(() => checkStillUninvoiced(data.invoices, 'BF-1042'))
  assert.throws(
    () => checkStillUninvoiced([...data.invoices, { invoiceNumber: 'INV-2044', quoteNumber: 'BF-1042' }], 'BF-1042'),
    /already has invoice INV-2044 in Accounts, so nothing was written/
  )
})

test('parses arrival day from ISO timestamp with time zone and fails when missing', () => {
  assert.equal(arrivalDay('2026-12-28T09:15:00.000+08:00'), '2026-12-28')
  assert.equal(arrivalDay('2026-12-28T23:55:00.000-05:00'), '2026-12-28')
  assert.throws(() => arrivalDay(''), /date the form arrived/)
})
