import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  buildInventoryFacts,
  classifyExpiryStatus,
  daysUntilExpiry,
  evaluateInventory,
  verifyInventoryNotesNumbers
} from './inventory-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('computes exact par reorder quantities and total PO of P29,350 as of 2026-12-25', () => {
  const result = evaluateInventory(data.items, data.referenceDate)

  assert.equal(result.summary.skuCount, 4)
  assert.equal(result.summary.reorderItemCount, 3)
  assert.equal(result.summary.totalReorderPo, 29350)
  assert.equal(result.summary.quarantineLots, 1)
  assert.equal(result.summary.useFirstLots, 1)

  const lidocaine = result.items.find(item => item.lotNumber === 'LID-2025-11')
  const whitening = result.items.find(item => item.lotNumber === 'WHT-2026-02')
  const composite = result.items.find(item => item.lotNumber === 'CMP-2026-08')
  const sutures = result.items.find(item => item.lotNumber === 'SUT-2026-04')

  assert.equal(lidocaine.reorderQty, 6)
  assert.equal(lidocaine.linePoTotal, 8700)
  assert.equal(lidocaine.daysUntilExpiry, 24)
  assert.equal(lidocaine.expiryStatus, 'QUARANTINE')

  assert.equal(whitening.reorderQty, 5)
  assert.equal(whitening.linePoTotal, 14000)
  assert.equal(whitening.daysUntilExpiry, 47)
  assert.equal(whitening.expiryStatus, 'USE_FIRST')

  assert.equal(composite.reorderQty, 0)
  assert.equal(composite.stockStatus, 'OK')
  assert.equal(composite.linePoTotal, 0)
  assert.equal(composite.expiryStatus, 'OK')

  assert.equal(sutures.reorderQty, 7)
  assert.equal(sutures.linePoTotal, 6650)
  assert.equal(sutures.expiryStatus, 'OK')
})

test('classifies exact boundary expiry windows accurately', () => {
  assert.equal(daysUntilExpiry('2026-12-25', '2026-12-25'), 0)
  assert.equal(classifyExpiryStatus(-3), 'QUARANTINE')
  assert.equal(classifyExpiryStatus(0), 'QUARANTINE')
  assert.equal(classifyExpiryStatus(30), 'QUARANTINE')
  assert.equal(classifyExpiryStatus(31), 'USE_FIRST')
  assert.equal(classifyExpiryStatus(60), 'USE_FIRST')
  assert.equal(classifyExpiryStatus(61), 'OK')
})

test('rejects invalid reference date or negative stock numbers', () => {
  assert.throws(() => evaluateInventory(data.items, '2026-13-01'), /not real/)
  assert.throws(
    () => evaluateInventory([{ ...data.items[0], onHand: -1 }], '2026-12-25'),
    /non-negative/
  )
})

test('verifies AI PO notes Peso amounts against computed inventory totals', () => {
  const evaluation = evaluateInventory(data.items, data.referenceDate)
  const { allowedPesos } = buildInventoryFacts(evaluation)

  const goodNotes = {
    headline: 'Draft PO totals ₱29,350 (VAT-inclusive) with 1 quarantine lot and 1 use-first lot',
    summary: 'Reorder 6 Lidocaine boxes (₱8,700), 5 Whitening kits (₱14,000), and 7 Suture packs (₱6,650).',
    poLines: ['LID-2025-11: 6 x ₱1,450 = ₱8,700', 'WHT-2026-02: 5 x ₱2,800 = ₱14,000', 'SUT-2026-04: 7 x ₱950 = ₱6,650'],
    expiryAlerts: ['Quarantine LID-2025-11 (24 days left); prioritize WHT-2026-02 (47 days left).']
  }

  assert.equal(verifyInventoryNotesNumbers(goodNotes, allowedPesos), '')

  const badNotes = {
    ...goodNotes,
    poLines: ['Express courier fee ₱500 added.']
  }

  assert.match(verifyInventoryNotesNumbers(badNotes, allowedPesos), /Unverified Peso amount ₱500/)
})
