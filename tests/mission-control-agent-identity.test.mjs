import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import ts from 'typescript'

function loadTs(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  new Function('exports', javascript)(moduleExports)

  return moduleExports
}

const { agentName, agentDepartment, agentPosition, agentTitle, defaultAgentName } = loadTs(
  '../src/lib/mission-control/agent-identity.ts'
)

test('agents read as Name, Position', () => {
  assert.equal(agentTitle('nash', 'Nash', 'Chief of Staff'), 'Nash, Chief of Staff')
  assert.equal(agentTitle('miku', 'Miku', 'Executive Office'), 'Miku, Orchestrator')
  assert.equal(agentTitle('sales-revenue-ops', 'Nami', 'Sales & Revenue Ops'), 'Nami, Sales & Revenue Ops')
  assert.equal(agentTitle('t-2', 'Kato', 'Task agents'), 'Kato, Task Agent')
  assert.equal(agentTitle('legal-review', 'Legal Review', 'Legal'), 'Legal Review, Legal')
  assert.equal(agentTitle('legal-review', 'Legal', 'Legal'), 'Legal')
})

test('only the original default names are replaced', () => {
  assert.equal(agentName('delivery-client-ops', 'Delivery & Client Ops'), 'Eren')
  assert.equal(agentName('finance-back-office', 'Finance & Back Office'), 'Mikasa')
  assert.equal(agentName('marketing', 'Marketing'), 'Gojo')
  assert.equal(agentName('client-success', 'Client Success'), 'Luffy')
  assert.equal(agentName('qa', 'QA'), 'Levi')
  assert.equal(agentName('t-1', 'Task agent 1'), 'Kurono')
  assert.equal(agentName('qa', 'Quality Lead'), 'Quality Lead')
  assert.equal(agentName('marketing', 'Gojo'), 'Gojo')
  assert.equal(agentName('constructor', 'constructor'), 'constructor')
  assert.equal(agentDepartment('miku', 'Executive Office'), 'Orchestrator')
  assert.equal(agentDepartment('miku', 'Studio'), 'Studio')
  assert.equal(agentPosition('engineering-data'), 'Engineering & Data')
  assert.equal(defaultAgentName('operations'), 'Erwin')
  assert.equal(defaultAgentName('unknown'), null)
})
