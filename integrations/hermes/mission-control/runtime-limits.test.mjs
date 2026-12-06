import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import ts from 'typescript'

const source = await readFile(new URL('../../../src/lib/mission-control/runtime-limits.ts', import.meta.url), 'utf8')

const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
})

const { parseRuntimeLimits } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`
)

const defaults = {
  revision: 1,
  dispatchPaused: false,
  maxConcurrent: 2,
  dailyTokenBudget: null,
  dailyCostBudgetUsd: null
}

test('dispatch limits accept a boolean pause with optional UTC daily budgets', () => {
  assert.deepEqual(parseRuntimeLimits(defaults), defaults)

  const bounded = {
    ...defaults,
    dispatchPaused: true,
    maxConcurrent: 5,
    dailyTokenBudget: 250_000,
    dailyCostBudgetUsd: 0.000001
  }

  assert.deepEqual(parseRuntimeLimits(bounded), bounded)
})

test('dispatch limits reject malformed or excessive values and forged owner fields', () => {
  for (const invalid of [
    { ...defaults, revision: 0 },
    { ...defaults, dispatchPaused: 'false' },
    { ...defaults, maxConcurrent: 0 },
    { ...defaults, maxConcurrent: -1 },
    { ...defaults, maxConcurrent: 6 },
    { ...defaults, maxConcurrent: 1.5 },
    { ...defaults, dailyTokenBudget: 0 },
    { ...defaults, dailyTokenBudget: 100_000_000_001 },
    { ...defaults, dailyCostBudgetUsd: Infinity },
    { ...defaults, dailyCostBudgetUsd: 0.0100001 },
    { ...defaults, owner: 'other-owner' },
    { ...defaults, keyDigest: 'sample' },
    null
  ])
    assert.equal(parseRuntimeLimits(invalid), null)

  assert.deepEqual(parseRuntimeLimits({ ...defaults, maxConcurrent: 1 }), { ...defaults, maxConcurrent: 1 })
})
