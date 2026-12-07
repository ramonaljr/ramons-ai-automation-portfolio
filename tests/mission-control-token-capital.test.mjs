import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadTs(relativePath) {
  const fileUrl = new URL(relativePath, import.meta.url)
  const source = readFileSync(fileUrl, 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  const localRequire = specifier => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      return loadTs(new URL(specifier + '.ts', fileUrl).href)
    }

    return require(specifier)
  }

  new Function('require', 'exports', javascript)(localRequire, moduleExports)

  return moduleExports
}

const { parseTokenCapital, buildCapitalRows, summarizeCapital, projectMonth, formatTokens } = loadTs(
  '../src/lib/mission-control/token-capital.ts'
)

const sales = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const marketing = '1c45cf8a-e754-4e40-a8ae-05ff2f013928'
const qa = '2c45cf8a-e754-4e40-a8ae-05ff2f013929'

const agent = (id, slug, extra = {}) => ({
  id,
  slug,
  kind: 'specialist',
  displayName: slug,
  department: slug,
  status: 'active',
  allowApiFallback: false,
  dailyTokenBudget: null,
  dailyCostBudgetUsd: null,
  today: { runs: 0, tokens: 0, costUsd: 0, meteredRuns: 0 },
  blockedReason: null,
  monthTokens: 0,
  series: [{ day: '2026-12-07', tokens: 0, runs: 0 }],
  ...extra
})

const payload = {
  day: '2026-12-10',
  ownerCeiling: { dailyTokenBudget: 100000, dailyCostBudgetUsd: null },
  agents: [
    agent(sales, 'sales', {
      dailyTokenBudget: 60000,
      today: { runs: 3, tokens: 66000, costUsd: 0, meteredRuns: 0 },
      blockedReason: 'budget_reached',
      monthTokens: 300000
    }),
    agent(marketing, 'marketing', {
      dailyTokenBudget: 50000,
      today: { runs: 2, tokens: 42000, costUsd: 0, meteredRuns: 0 },
      monthTokens: 100000
    }),
    agent(qa, 'qa', { today: { runs: 1, tokens: 900, costUsd: 0.0123, meteredRuns: 1 } })
  ]
}

test('the table model gives each agent its share of budget, tone, remaining and hold', () => {
  const rows = buildCapitalRows(parseTokenCapital(payload))
  const [s, m, q] = rows

  assert.deepEqual([s.percent, s.tone, s.remaining, s.label], [100, 'danger', 0, 'Budget reached'])
  assert.deepEqual([m.percent, m.tone, m.remaining, m.label], [84, 'accent', 8000, 'Within budget'])
  assert.deepEqual([q.percent, q.tone, q.remaining, q.label], [null, 'default', null, 'No budget set'])
  assert.equal(s.hold, 'budget_reached')
  assert.equal(m.hold, null)
})

test('the bar never passes 100 and a hold is always shown as danger', () => {
  const [over] = buildCapitalRows(
    parseTokenCapital({ ...payload, agents: [payload.agents[0]] })
  )

  assert.equal(over.percent, 100)

  const [unknown] = buildCapitalRows(
    parseTokenCapital({
      ...payload,
      agents: [agent(sales, 'sales', { dailyTokenBudget: 1000, blockedReason: 'usage_unknown' })]
    })
  )

  assert.deepEqual([unknown.percent, unknown.tone, unknown.label], [0, 'danger', 'Usage unknown'])

  const [fallback] = buildCapitalRows(
    parseTokenCapital({ ...payload, agents: [agent(sales, 'sales', { blockedReason: 'fallback_blocked' })] })
  )

  assert.deepEqual([fallback.tone, fallback.label], ['danger', 'API fallback blocked'])
})

test('cost shows only when a metered run reported one, never a made-up zero', () => {
  const rows = buildCapitalRows(parseTokenCapital(payload))

  assert.equal(rows[0].costUsd, null)
  assert.equal(rows[2].costUsd, 0.0123)
  assert.equal(rows[2].meteredRuns, 1)
})

test('the summary totals tokens, counts held agents and warns when budgets exceed the owner ceiling', () => {
  const summary = summarizeCapital(parseTokenCapital(payload))

  assert.deepEqual(summary, {
    tokensToday: 108900,
    budgeted: 2,
    budgetSum: 110000,
    held: 1,
    meteredRuns: 1,
    overCeiling: true
  })

  assert.equal(
    summarizeCapital(parseTokenCapital({ ...payload, ownerCeiling: { dailyTokenBudget: null } })).overCeiling,
    false
  )
})

test('the month is projected from the days that have passed, for planning only', () => {
  assert.equal(projectMonth(300000, '2026-12-10'), 930000)
  assert.equal(projectMonth(5, '2026-02-14'), 10)
  assert.equal(projectMonth(5, null), 5)
  assert.equal(buildCapitalRows(parseTokenCapital(payload))[0].projectedMonth, 930000)
})

test('malformed input never reaches the table', () => {
  assert.equal(parseTokenCapital(null).available, false)
  assert.equal(parseTokenCapital({ agents: 'x' }).available, false)

  const parsed = parseTokenCapital({
    agents: [
      { id: 'not-a-uuid', slug: 'x', displayName: 'X' },
      agent(sales, 'sales', {
        dailyTokenBudget: -5,
        blockedReason: 'because',
        today: { runs: 'many', tokens: -1, costUsd: Infinity },
        series: [{ day: 'yesterday', tokens: 1 }, { day: '2026-12-09', tokens: 4, runs: 1 }]
      })
    ]
  })

  assert.equal(parsed.agents.length, 1)

  const [only] = parsed.agents

  assert.deepEqual(
    [only.dailyTokenBudget, only.hold, only.runs, only.tokens, only.costUsd, only.series.length],
    [null, null, 0, 0, 0, 1]
  )
})

test('token counts read compactly', () => {
  assert.deepEqual([0, 999, 1500, 66000, 1200000, 25000000].map(formatTokens), ['0', '999', '1.5k', '66k', '1.2M', '25M'])
})
