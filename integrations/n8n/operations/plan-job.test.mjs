import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { arrivalDay, checkJobSheet, checkStillFree, findQuote, orderParts, permitTasks, visitDate, visitMessage } from './plan-job.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))
const SOLAR = '6.6 kW solar system, installed'
const BATTERY = '10 kWh battery, installed'
const EV = 'EV charger, installed'
const dana = findQuote(data.acceptedQuotes, 'BF-1042')
const part = (item, name, qtyPerItem, inStock, daysToArrive) => ({ item, part: name, qtyPerItem, inStock, daysToArrive })

test('a quote is found by its number, whatever the case and spaces', () => {
  assert.deepEqual(findQuote(data.acceptedQuotes, ' bf-1042 '), {
    quoteNumber: 'BF-1042',
    name: 'Dana Whitlock',
    items: [
      { item: SOLAR, qty: 1 },
      { item: BATTERY, qty: 1 }
    ]
  })
})

test('an unknown quote number is a clear error', () => {
  assert.throws(() => findQuote(data.acceptedQuotes, 'BF-9999'), /No accepted quote has the number BF-9999/)
})

test('a job sheet that matches the quote passes', () => {
  assert.equal(checkJobSheet([...dana.items].reverse(), dana.items), '')
})

test('a job sheet that adds an item fails and names it', () => {
  assert.match(checkJobSheet([...dana.items, { item: EV, qty: 1 }], dana.items), /EV charger, installed: quote 0, job sheet 1/)
})

test('a job sheet with a missing item or another quantity fails', () => {
  assert.match(checkJobSheet([dana.items[0]], dana.items), /10 kWh battery, installed: quote 1, job sheet 0/)
  assert.match(checkJobSheet([dana.items[0], { item: BATTERY, qty: 2 }], dana.items), /quote 1, job sheet 2/)
})

test('the arrival day is the calendar date the form arrived, in its own time zone', () => {
  assert.equal(arrivalDay('2026-12-25T23:30:00.000-05:00'), '2026-12-25')
  assert.equal(arrivalDay('2026-12-25T00:10:00.000+08:00'), '2026-12-25')
  assert.throws(() => arrivalDay(undefined), /date the form arrived/)
})

test('nothing short gives no arrival date', () => {
  const result = orderParts([{ item: EV, qty: 1 }], data.parts, '2026-12-25')

  assert.equal(result.arrivalDate, null)
  assert.deepEqual(result.lines.map(line => line.short), [0, 0])
})

test('two short parts give the date of the slowest one', () => {
  const parts = [part(EV, 'Charger', 2, 1, 5), part(EV, 'Cable', 1, 0, 20), part(EV, 'Screws', 1, 9, 40)]
  const result = orderParts([{ item: EV, qty: 1 }], parts, '2026-12-25')

  assert.deepEqual(result.lines, [
    { part: 'Charger', needed: 2, inStock: 1, short: 1 },
    { part: 'Cable', needed: 1, inStock: 0, short: 1 },
    { part: 'Screws', needed: 1, inStock: 9, short: 0 }
  ])
  assert.equal(result.arrivalDate, '2027-01-14')
})

test('a part used by two items is counted once, for both', () => {
  const parts = [part(EV, 'Isolator', 1, 2, 5), part(SOLAR, 'Isolator', 2, 2, 5)]
  const result = orderParts(
    [
      { item: EV, qty: 1 },
      { item: SOLAR, qty: 1 }
    ],
    parts,
    '2026-12-25'
  )

  assert.deepEqual(result.lines, [{ part: 'Isolator', needed: 3, inStock: 2, short: 1 }])
})

test('an item without parts, or a part without numbers, stops the run', () => {
  assert.throws(() => orderParts([{ item: 'Tesla', qty: 1 }], data.parts, '2026-12-25'), /No parts are listed for Tesla/)
  assert.throws(() => orderParts([{ item: EV, qty: 1 }], [part(EV, 'Charger', '', 1, 5)], '2026-12-25'), /Charger/)
})

test('permit tasks are dated, ordered and never doubled', () => {
  assert.deepEqual(permitTasks(dana.items, data.permitRules, '2026-12-25'), [
    { task: 'Battery installation notice', dueDate: '2026-12-30' },
    { task: 'Building permit', dueDate: '2027-01-04' },
    { task: 'Grid connection approval', dueDate: '2027-01-09' }
  ])
})

test('an item without permit rules adds no task', () => {
  assert.deepEqual(permitTasks([{ item: EV, qty: 1 }], data.permitRules, '2026-12-25'), [])
})

test('a visit that would fall on a weekend moves to Monday', () => {
  // Friday 8 January: the next day is a Saturday
  assert.equal(visitDate('2026-12-25', '2027-01-08', [], []), '2027-01-11')
})

test('a day already booked is skipped', () => {
  assert.equal(visitDate('2026-12-25', null, [{ task: 'x', dueDate: '2027-01-09' }], data.schedule), '2027-01-13')
})

test('with nothing to wait for, the visit is the next weekday', () => {
  assert.equal(visitDate('2026-12-23', null, [], []), '2026-12-24')
})

test('a booked date that is not YYYY-MM-DD stops the run', () => {
  assert.throws(() => visitDate('2026-12-25', null, [], [{ date: '1/11/2027' }]), /YYYY-MM-DD/)
})

test('the visit message comes from the template', () => {
  const message = visitMessage({ ...dana, date: '2027-01-13' })

  assert.equal(message.subject, 'Your visit on Wednesday 13 January 2027')
  assert.match(message.body, /^Hi Dana Whitlock,/)
  assert.match(message.body, /quote BF-1042/)
  assert.match(message.body, /- 1 x 10 kWh battery, installed/)
})

const logged = (quoteNumber, visitDate) => ({ quoteNumber, name: 'x', visitDate })

test('a Schedule with rows but no date column stops, and an empty one does not', () => {
  assert.throws(() => visitDate('2026-12-25', null, [], [{ row_number: 2, Date: '2026-12-28', job: 'a' }]), /Schedule has no date column/)
  assert.equal(visitDate('2026-12-25', null, [], [{}]), '2026-12-28')
})

test('Permit rules without item and task columns stop', () => {
  assert.throws(() => permitTasks(dana.items, [{ Item: SOLAR, task: 'x', daysNeeded: 1 }], '2026-12-25'), /Permit rules has no row with both an item and a task/)
  assert.throws(() => permitTasks(dana.items, [{}], '2026-12-25'), /Permit rules/)
})

test('a quote already in the job log stops with its date', () => {
  assert.throws(() => findQuote(data.acceptedQuotes, 'bf-1042', [logged('BF-1042 ', '2027-01-13')]), /^Error: BF-1042 is already booked for 2027-01-13$/)
  assert.equal(findQuote(data.acceptedQuotes, 'BF-1042', [{}]).name, 'Dana Whitlock')
})

test('a day in the job log counts as booked', () => {
  assert.equal(visitDate('2026-12-25', null, [], [], [logged('BF-1', '2026-12-28')]), '2026-12-29')
  assert.throws(() => visitDate('2026-12-25', null, [], [], [logged('BF-1', '12/28/2026')]), /job log has a date that is not YYYY-MM-DD/)
})

test('after approval, a quote or a day taken in the meantime stops the write', () => {
  const job = { quoteNumber: 'BF-1042', date: '2027-01-13' }

  assert.doesNotThrow(() => checkStillFree([{}], job))
  assert.doesNotThrow(() => checkStillFree([logged('BF-1043', '2027-01-14')], job))
  assert.throws(() => checkStillFree([logged('BF-1042', '2027-01-20')], job), /BF-1042 is already booked for 2027-01-20, so nothing was written/)
  assert.throws(() => checkStillFree([logged('BF-1043', '2027-01-13')], job), /2027-01-13 was taken .* nothing was written/)
})

test('a quantity below 1 or with a fraction fails, even when the sum matches', () => {
  const evs = [{ item: EV, qty: 1 }]

  assert.match(checkJobSheet([{ item: EV, qty: 2 }, { item: EV, qty: -1 }], evs), /quantity -1 is not a whole number of 1 or more/)
  assert.match(checkJobSheet([{ item: EV, qty: 0.5 }, { item: EV, qty: 0.5 }], evs), /quantity 0.5/)
  assert.match(checkJobSheet([{ item: EV, qty: 1 }, { item: SOLAR, qty: 0 }], evs), /quantity 0/)
})

test('one quote number with two names stops', () => {
  const rows = [
    { quoteNumber: 'BF-1', name: 'A', item: EV, qty: 1 },
    { quoteNumber: 'BF-1', name: 'B', item: SOLAR, qty: 1 }
  ]

  assert.throws(() => findQuote(rows, 'BF-1'), /BF-1 has more than one name/)
})

test('a matching part row without a part name stops', () => {
  assert.throws(() => orderParts([{ item: EV, qty: 1 }], [part(EV, ' ', 1, 1, 5)], '2026-12-25'), /A part of EV charger, installed has no name/)
})
