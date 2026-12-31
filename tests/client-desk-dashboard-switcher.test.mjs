import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import ts from 'typescript'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

const { outputText } = ts.transpileModule(read('../src/lib/dashboards.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS }
})

const shared = {}

new Function('exports', outputText)(shared)
const { DASHBOARDS } = shared
const desk = read('../public/dashboard/index.html')

test('Client Desk lists the same dashboards, in the same order, as every other switcher', () => {
  const menu = desk.match(/<div class="brand-drop" id="brand-dropdown"[\s\S]*?<\/div>\s*<\/div>/)[0]

  const rows = [...menu.matchAll(/role="menuitemradio" aria-checked="(\w+)" href="([^"]+)"[\s\S]*?<b>(.*?)<\/b><small>(.*?)<\/small>/g)]
    .map(([, checked, href, name, detail]) => ({ checked, href, name, detail: detail.replaceAll('&amp;', '&') }))

  assert.deepEqual(
    rows,
    DASHBOARDS.map(d => ({
      checked: String(d.id === 'client-desk'),
      href: d.id === 'client-desk' ? '#overview' : d.href,
      name: d.name,
      detail: d.detail
    }))
  )
})

test('the chooser and Mission Control both read the shared list', () => {
  for (const file of [
    '../src/components/dashboard/dashboard-chooser.tsx',
    '../src/app/(dashboard)/dashboards/mission-control/mission-control.tsx'
  ]) {
    assert.match(read(file), /DASHBOARDS\.map\(/)
  }
})
