import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function load(file) {
  const source = readFileSync(new URL(`../src/lib/mission-control/${file}`, import.meta.url), 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const exports = {}

  new Function('exports', 'require', outputText)(exports, require)

  return exports
}

const subs = load('subscriptions.ts')

const sample = subs.parseSubscriptions([
  {
    id: 'a',
    name: 'Google One AI Pro',
    amountMinor: 110000,
    currency: 'PHP',
    cadence: 'monthly',
    covers: ['ai_assistant', 'cloud_storage']
  },
  { id: 'b', name: 'Claude Pro', amountMinor: 2000, currency: 'USD', cadence: 'monthly', covers: ['ai_assistant'] },
  { id: 'c', name: 'iCloud', amountMinor: 69900, currency: 'PHP', cadence: 'monthly', covers: ['cloud_storage'] },
  {
    id: 'd',
    name: 'Hosting',
    amountMinor: 676300,
    currency: 'PHP',
    cadence: 'yearly',
    covers: ['hosting'],
    renewsOn: '2027-01-05'
  },
  {
    id: 'e',
    name: 'Old music',
    amountMinor: 27900,
    currency: 'PHP',
    cadence: 'monthly',
    covers: ['music'],
    active: false
  },
  { id: 'f', name: 'Broken', amountMinor: -5, currency: 'PHP', cadence: 'monthly', covers: [] },
  { id: 'g', name: 'Weird', amountMinor: 100, currency: 'EUR', cadence: 'monthly', covers: [] }
])

test('bad rows are dropped and unknown covers become other', () => {
  assert.deepEqual(
    sample.map(s => s.id),
    ['a', 'b', 'c', 'd', 'e']
  )

  const [odd] = subs.parseSubscriptions([
    { id: 'x', name: 'X', amountMinor: 100, currency: 'PHP', cadence: 'monthly', covers: ['__proto__'] }
  ])

  assert.deepEqual(odd.covers, ['other'])
})

test('monthly totals turn dollars and yearly plans into pesos a month', () => {
  const rate = 58

  assert.equal(subs.monthlyPesoMinor(sample[1], rate), 116000)
  assert.equal(subs.monthlyPesoMinor(sample[3], rate), Math.round(676300 / 12))

  const summary = subs.summarize(sample, rate, new Date('2026-12-11T00:00:00Z'))

  assert.equal(summary.activeCount, 4)
  assert.equal(summary.monthlyPesoMinor, 110000 + 116000 + 69900 + Math.round(676300 / 12))
  assert.equal(summary.yearlyPesoMinor, summary.monthlyPesoMinor * 12)
  assert.deepEqual(summary.renewingSoon, [{ name: 'Hosting', renewsOn: '2027-01-05', inDays: 25 }])
})

test('overlap flags covers paid twice and ignores stopped plans and other', () => {
  const overlaps = subs.findOverlaps(sample, 58)
  const covers = overlaps.map(o => o.cover).sort()

  assert.deepEqual(covers, ['ai_assistant', 'cloud_storage'])
  assert.deepEqual(overlaps.find(o => o.cover === 'cloud_storage').names, ['Google One AI Pro', 'iCloud'])

  const others = subs.parseSubscriptions([
    { id: '1', name: 'A', amountMinor: 100, currency: 'PHP', cadence: 'monthly', covers: ['other'] },
    { id: '2', name: 'B', amountMinor: 100, currency: 'PHP', cadence: 'monthly', covers: ['other'] }
  ])

  assert.deepEqual(subs.findOverlaps(others, 58), [])
})

test('input schema refuses bad prices, covers, control characters and extra fields', () => {
  const ok = {
    action: 'save',
    item: { name: 'Spotify', amount: 279, currency: 'PHP', cadence: 'monthly', covers: ['music'] }
  }

  assert.equal(subs.subscriptionCommandSchema.safeParse(ok).success, true)

  for (const bad of [
    { ...ok, item: { ...ok.item, amount: 0 } },
    { ...ok, item: { ...ok.item, covers: [] } },
    { ...ok, item: { ...ok.item, covers: ['bank'] } },
    { ...ok, item: { ...ok.item, name: 'a\u0000b' } },
    { ...ok, item: { ...ok.item, currency: 'EUR' } },
    { ...ok, item: { ...ok.item, renewsOn: '2026-13-40' } },
    { ...ok, item: { ...ok.item, owner: 'someone' } },
    { action: 'rate', usdRate: 0 },
    { action: 'delete', id: 'not-a-uuid' }
  ]) {
    assert.equal(subs.subscriptionCommandSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
})

test('stored rows use minor units and a deduplicated cover list', () => {
  const parsed = subs.subscriptionInputSchema.parse({
    name: ' Claude Pro ',
    amount: 20.5,
    currency: 'USD',
    cadence: 'monthly',
    covers: ['ai_assistant', 'ai_assistant']
  })

  assert.deepEqual(subs.toStoredSubscription(parsed), {
    id: null,
    name: 'Claude Pro',
    amountMinor: 2050,
    currency: 'USD',
    cadence: 'monthly',
    covers: ['ai_assistant'],
    renewsOn: null,
    note: null,
    active: true
  })
  assert.equal(subs.parseRate('abc'), subs.DEFAULT_USD_RATE)
  assert.equal(subs.parseRate('57.5'), 57.5)
})

test('renewals count days in Manila time, not UTC', () => {
  const due = subs.parseSubscriptions([
    {
      id: 'm',
      name: 'Due today',
      amountMinor: 100,
      currency: 'PHP',
      cadence: 'monthly',
      covers: ['music'],
      renewsOn: '2026-12-11'
    }
  ])

  // 06:00 on Dec 11 in Manila is still Dec 10 in UTC.
  const summary = subs.summarize(due, 58, new Date('2026-12-10T22:00:00Z'))

  assert.equal(summary.renewingSoon[0].inDays, 0)
})

test('amounts under one centavo are refused before they reach the database', () => {
  const base = { name: 'X', currency: 'PHP', cadence: 'monthly', covers: ['music'] }

  assert.equal(subs.subscriptionInputSchema.safeParse({ ...base, amount: 0.004 }).success, false)
  assert.equal(subs.subscriptionInputSchema.safeParse({ ...base, amount: 0.01 }).success, true)
})
