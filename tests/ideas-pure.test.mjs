import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

function loadTsModule(filePath, customRequire = () => ({})) {
  const source = readFileSync(filePath, 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const mod = { exports: {} }
  const fn = new Function('exports', 'require', 'module', outputText)

  fn(mod.exports, customRequire, mod)

  return mod.exports
}

const pure = loadTsModule('src/lib/ideas/pure.ts')

const report = loadTsModule('src/lib/ideas/report.ts', (id) => {
  if (id === './pure') return pure

  return {}
})

test('validateRunJson recognizes business, auto@1, and auto@2 runs and rejects unknown objects', () => {
  assert.equal(
    pure.validateRunJson({
      format: 'idea-gen/run@1',
      run: 'dental',
      intake: {},
      ranking: [],
      ideas: [],
      briefs: [],
      pains: [],
      findings: []
    }),
    null
  )
  assert.equal(pure.validateRunJson({ format: 'idea-gen/auto@1', run: 'ops', intake: {} }), null)
  assert.equal(pure.validateRunJson({ format: 'idea-gen/auto@2', run: 'ops2', intake: {} }), null)
  assert.ok(pure.validateRunJson(null))
  assert.ok(pure.validateRunJson({ foo: 'bar' }))
})

test('checkTargets validates bounds, pct cap, and direction', () => {
  const items = [
    {
      kpi: 'Conversion rate',
      unit: 'pct',
      direction: 'increase',
      baseline: { low: 10, high: 15 },
      target: { low: 18, high: 25 }
    },
    {
      kpi: 'Handle time',
      unit: 'minutes',
      direction: 'decrease',
      baseline: { low: 20, high: 30 },
      target: { low: 10, high: 15 }
    }
  ]

  const good = pure.checkTargets(items, {})

  assert.equal(good.ok, true)
  assert.equal(good.targets.length, 2)

  const over100 = pure.checkTargets(items, { 0: { low: '18', high: '105' } })

  assert.equal(over100.ok, false)
  assert.match(over100.errs[0], /above 100/)

  const wrongDir = pure.checkTargets(items, { 0: { low: '5', high: '9' } })

  assert.equal(wrongDir.ok, false)
  assert.match(wrongDir.errs[0], /above baseline low/)
})

test('combineKpiDeltas flags overlapping moves without independence_basis', () => {
  const data = {
    map: {
      baseline: [{ kpi: 'Reply Rate', direction: 'increase', value: { low: 10, high: 12, unit: 'pct' } }],
      targets: [{ kpi: 'Reply Rate', unit: 'pct', direction: 'increase', baseline: { low: 10, high: 12 }, target: { low: 15, high: 20 } }]
    },
    automations: [
      { id: 'a1', moves: [{ kpi: 'Reply Rate', delta: { low: 2, high: 4 } }] },
      { id: 'a2', moves: [{ kpi: 'Reply Rate', delta: { low: 3, high: 5 } }] }
    ]
  }

  const combined = pure.combineKpiDeltas(data, ['a1', 'a2'])

  assert.equal(combined.length, 1)
  assert.match(combined[0].overlap, /independence evidence/i)
  assert.equal(combined[0].proj, null)
})

test('buildBusinessDocx and buildAutomationZip produce valid PK zip archives', () => {
  const bizDoc = report.buildBusinessDocx({
    id: 'r1',
    run: 'dental-saas',
    input: { pipeline: 'business', mode: 'industry', text: 'Dental clinics' },
    status: 'done',
    stage: 'done',
    gate: null,
    answer: null,
    log: [],
    error: null,
    retry_after: null,
    created_at: '2026-12-06T00:00:00Z',
    updated_at: '2026-12-06T00:00:00Z',
    data: {
      format: 'ideas/1',
      ideas: [{ id: 'i1', title: 'Recall Bot', pitch: 'Automates patient recall' }],
      ranking: [{ id: 'i1', rank: 1, total: 82, recommendation: 'build' }],
      briefs: [
        {
          id: 'i1',
          problem: 'Missed recalls',
          economics: { pricing_model: '$299/mo' }
        }
      ]
    }
  })

  assert.equal(typeof bizDoc, 'object')
  assert.ok(bizDoc.bytes instanceof Uint8Array)
  assert.equal(bizDoc.bytes[0], 0x50)
  assert.equal(bizDoc.bytes[1], 0x4b)

  const autoZip = report.buildAutomationZip(
    {
      id: 'r2',
      run: 'acme-ops',
      input: { pipeline: 'auto@2', text: 'Invoice triage' },
      status: 'done',
      stage: 'done',
      gate: null,
      answer: null,
      log: [],
      error: null,
      retry_after: null,
      created_at: '2026-12-06T00:00:00Z',
      updated_at: '2026-12-06T00:00:00Z',
      data: {
        format: 'idea-gen/auto@2',
        automations: [{ id: 'a1', name: 'Invoice Router' }],
        exports: { a1: { n8n: { nodes: [] }, checklist: 'Check credentials' } }
      }
    },
    { pricing: true }
  )

  assert.equal(typeof autoZip, 'object')
  assert.ok(autoZip.bytes instanceof Uint8Array)
  assert.equal(autoZip.bytes[0], 0x50)
  assert.equal(autoZip.bytes[1], 0x4b)
})
