import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import ts from 'typescript'

const source = await readFile(new URL('../src/lib/mission-control/fx.ts', import.meta.url), 'utf8')

const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText

const moduleExports = {}

new Function('exports', javascript)(moduleExports)
const { readUsdPhp } = moduleExports

test("today's peso rate is read only when it is sensible", () => {
  assert.deepEqual(readUsdPhp({ date: '2026-12-10', rates: { PHP: 58.4567 } }), { rate: 58.46, day: '2026-12-10' })
  assert.equal(readUsdPhp({ rates: { PHP: 0.017 } }), null)
  assert.equal(readUsdPhp({ rates: {} }), null)
  assert.equal(readUsdPhp(null), null)
})
