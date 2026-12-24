import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { arrivalDay, checkJobSheet, findQuote, orderParts, permitTasks, visitDate, visitMessage } from './plan-job.mjs'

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
