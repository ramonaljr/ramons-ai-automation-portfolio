import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const nodeRequire = createRequire(import.meta.url)

function load(file) {
  const source = readFileSync(new URL(`../src/lib/mission-control/${file}`, import.meta.url), 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const exports = {}
  const localRequire = name => (name.startsWith('./') ? load(`${name.slice(2)}.ts`) : nodeRequire(name))

  new Function('exports', 'require', outputText)(exports, localRequire)

  return exports
}

const suite = load('suite.ts')
const { HUB_PROMPT_MAX } = load('engine.ts')

const project = {
  id: 'p1',
  name: 'Notion finance tracker',
  offer: 'A ready-made Notion template that tracks income, bills and savings goals.',
  audience: 'Freelancers in the Philippines',
  priceMinor: 49900,
  currency: 'PHP',
  stage: 'build',
  spendCapMinor: 200000,
  spentMinor: 150000,
  updatedAt: null,
  spend: []
}

test('project input is checked and stored in minor units', () => {
  const parsed = suite.suiteProjectInputSchema.parse({
    name: '  Tracker ',
    offer: 'Template',
    audience: '',
    price: 499,
    currency: 'PHP',
    stage: 'build',
    spendCap: 2000
  })

  const stored = suite.toStoredProject(parsed)

  assert.equal(stored.name, 'Tracker')
  assert.equal(stored.priceMinor, 49900)
  assert.equal(stored.spendCapMinor, 200000)
  assert.equal(stored.audience, null)
  assert.equal(stored.id, null)
})

test('bad input is refused', () => {
  const base = { name: 'X', offer: 'Y', price: 1, currency: 'PHP', stage: 'build', spendCap: 1 }

  assert.equal(suite.suiteProjectInputSchema.safeParse({ ...base, stage: 'done' }).success, false)
  assert.equal(suite.suiteProjectInputSchema.safeParse({ ...base, currency: 'EUR' }).success, false)
  assert.equal(suite.suiteProjectInputSchema.safeParse({ ...base, price: -1 }).success, false)
  assert.equal(suite.suiteProjectInputSchema.safeParse({ ...base, extra: 1 }).success, false)
  assert.equal(suite.suiteProjectInputSchema.safeParse({ ...base, name: 'a\u0000b' }).success, false)
  assert.equal(suite.suiteCommandSchema.safeParse({ action: 'step', projectId: 'nope', step: 'build' }).success, false)
  assert.equal(
    suite.suiteCommandSchema.safeParse({
      action: 'spend',
      projectId: '00000000-0000-4000-8000-000000000000',
      amount: 0.004
    }).success,
    false
  )
})

test('the spend cap is checked before a spend', () => {
  assert.equal(suite.remainingMinor(project), 50000)
  assert.equal(suite.fitsCap(project, 50000), true)
  assert.equal(suite.fitsCap(project, 50001), false)
  assert.equal(suite.fitsCap(project, 0), false)
  assert.equal(suite.remainingMinor({ spendCapMinor: 100, spentMinor: 500 }), 0)
})

test('paused projects cannot start a step', () => {
  assert.equal(suite.stepBlock(project), null)
  assert.match(suite.stepBlock({ stage: 'paused' }), /paused/)
})

test('step briefs are draft-only and carry the budget left', () => {
  const brief = suite.stepPrompt(project, 'launch')

  assert.match(brief, /Draft only\. Do not send, post, publish, buy or contact anyone\./)
  assert.match(brief, /approval/)
  assert.match(brief, /₱500/)
  assert.ok(brief.length <= HUB_PROMPT_MAX)

  const broke = suite.stepPrompt({ ...project, spentMinor: 200000, offer: 'x'.repeat(5000) }, 'build')

  assert.match(broke, /none\. Plan free steps only/)
  assert.ok(broke.length <= HUB_PROMPT_MAX)
})

test('stored rows are parsed defensively', () => {
  const rows = suite.parseSuite([
    {
      ...project,
      stage: 'weird',
      currency: 'EUR',
      spentMinor: -4,
      spend: [{ id: 's', amountMinor: 10, spentOn: '2026-12-10' }, 5]
    },
    { id: 1, name: 'bad' },
    null
  ])

  assert.equal(rows.length, 1)
  assert.equal(rows[0].stage, 'build')
  assert.equal(rows[0].currency, 'PHP')
  assert.equal(rows[0].spentMinor, 0)
  assert.equal(rows[0].spend.length, 1)
  assert.deepEqual(suite.parseSuite('nope'), [])
})
