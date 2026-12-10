import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import ts from 'typescript'

function loadTs(relativePath) {
  const fileUrl = new URL(relativePath, import.meta.url)
  const source = readFileSync(fileUrl, 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  new Function('exports', javascript)(moduleExports)

  return moduleExports
}

const { formatClock, formatStamp } = loadTs('../src/lib/mission-control/time.ts')

test('formatStamp gives date, 12-hour time and Manila zone', () => {
  assert.equal(formatStamp('2026-12-09T17:43:00Z'), 'Dec 10, 1:43 AM GMT+8')
})

test('formatClock uses 12-hour Manila time', () => {
  assert.equal(formatClock('2026-12-09T17:43:07Z'), '1:43:07 AM')
  assert.equal(formatClock('2026-12-09T17:43:07Z', false), '1:43 AM')
})

test('formatters show a dash for missing or invalid values', () => {
  assert.equal(formatStamp(null), '—')
  assert.equal(formatClock('not a date'), '—')
})
