import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

import ts from 'typescript'

const source = await readFile(new URL('../src/lib/mission-control/hub-output.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const moduleExports = {}

new Function('exports', javascript)(moduleExports)
const { describeHubOutput } = moduleExports

test('a clean plan becomes readable steps that can be accepted', () => {
  const view = describeHubOutput(
    JSON.stringify({
      steps: [{ profile: 'marketing', title: 'Nurture emails', instructions: 'Draft three.', dependsOn: [] }]
    })
  )

  assert.equal(view.kind, 'plan')
  assert.equal(view.valid, true)
  assert.deepEqual(view.steps, [{ profile: 'marketing', title: 'Nurture emails', instructions: 'Draft three.' }])
})

test('a slightly broken plan still shows its titles, marked as not acceptable', () => {
  const broken =
    '{"steps":[{"profile":"sales-revenue-ops","title":"Automated Lead Routing Rules","instructions":"Design routing by territory,"dependsOn":[]},{"profile":"marketing","title":"Triggered Nurture Email Series","instructions":"Create a sequence,"dependsOn":[]}]}'

  const view = describeHubOutput(broken)

  assert.equal(view.kind, 'plan')
  assert.equal(view.valid, false)
  assert.deepEqual(
    view.steps.map(step => [step.profile, step.title]),
    [
      ['sales-revenue-ops', 'Automated Lead Routing Rules'],
      ['marketing', 'Triggered Nurture Email Series']
    ]
  )
  assert.match(view.steps[0].instructions, /^Design routing by territory/)
})

test('plain answers stay plain text and empty output shows nothing', () => {
  assert.deepEqual(describeHubOutput('Nash answered.'), { kind: 'text', text: 'Nash answered.' })
  assert.equal(describeHubOutput('   '), null)
  assert.equal(describeHubOutput(null), null)
  assert.deepEqual(describeHubOutput('{"steps": nonsense'), { kind: 'text', text: '{"steps": nonsense' })
})
