import assert from 'node:assert/strict'
import test from 'node:test'

import { checkDraft } from './check-draft.mjs'

const prices = [
  { item: '6.6 kW solar system, installed', unitPrice: 7900, available: true },
  { item: '10 kWh battery, installed', unitPrice: 9800, available: true },
  { item: '5 kWh battery, installed', unitPrice: 5200, available: false }
]

const good = {
  items: [
    { item: '6.6 kW solar system, installed', qty: 1, unitPrice: 7900 },
    { item: '10 kWh battery, installed', qty: 1, unitPrice: 9800 }
  ],
  total: 17700,
  body: 'The solar system is $7,900 and the battery is $9,800, so $17,700 in total.'
}

const failed = draft => checkDraft(draft, prices).filter(check => !check.ok).map(check => check.label)

test('a correct draft passes every check', () => assert.deepEqual(failed(good), []))

test('an item that is not on the list fails', () => {
  const draft = { ...good, items: [{ item: 'Tesla Powerwall', qty: 1, unitPrice: 9000 }], total: 9000, body: '$9,000' }

  assert.deepEqual(failed(draft), ['Every item is on the price list'])
})

test('a discontinued item fails', () => {
  const draft = { items: [{ item: '5 kWh battery, installed', qty: 1, unitPrice: 5200 }], total: 5200, body: '$5,200' }

  assert.deepEqual(failed(draft), ['Every item is still sold'])
})

test('a discontinued item still fails when the sheet returns FALSE as text', () => {
  const asText = prices.map(row => ({ ...row, available: String(row.available).toUpperCase() }))
  const draft = { items: [{ item: '5 kWh battery, installed', qty: 1, unitPrice: 5200 }], total: 5200, body: '$5,200' }

  assert.equal(checkDraft(draft, asText).find(check => check.label === 'Every item is still sold').ok, false)
  assert.ok(checkDraft(good, asText).every(check => check.ok))
})

test('a changed price fails and says both numbers', () => {
  const items = [{ item: '10 kWh battery, installed', qty: 1, unitPrice: 9000 }]
  const check = checkDraft({ items, total: 9000, body: '$9,000' }, prices).find(c => !c.ok)

  assert.equal(check.label, 'Prices match the list')
  assert.match(check.note, /\$9,000, list says \$9,800/)
})

test('a wrong total fails', () => assert.deepEqual(failed({ ...good, total: 17000 }), ['The total adds up']))

test('a negative quantity fails and names the item', () => {
  const items = [good.items[1], { ...good.items[0], qty: -1 }]
  const draft = { items, total: 1900, body: 'That is $1,900 in total.' }

  assert.deepEqual(failed(draft), ['The total adds up'])
  assert.match(checkDraft(draft, prices).find(c => !c.ok).note, /6\.6 kW solar system, installed: quantity -1 /)
})

test('a fractional quantity fails and names the item', () => {
  const draft = { items: [{ ...good.items[1], qty: 0.5 }], total: 4900, body: 'That is $4,900 in total.' }

  assert.deepEqual(failed(draft), ['The total adds up'])
  assert.match(checkDraft(draft, prices).find(c => !c.ok).note, /10 kWh battery, installed: quantity 0\.5 /)
})

test('a discount only mentioned in the message fails', () => {
  assert.deepEqual(failed({ ...good, body: `${good.body} I can take $500 off.` }), ['No other amounts in the message'])
})

test('an empty draft never passes', () => assert.ok(failed({}).length > 0))
