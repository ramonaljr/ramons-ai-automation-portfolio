import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadTs(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const moduleExports = {}

  new Function('require', 'exports', javascript)(require, moduleExports)

  return moduleExports
}

const { parseConsults, summarizeConsultPairs, isUuid } = loadTs('../src/lib/mission-control/consults.ts')

const id = n => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`

const row = (n, extra = {}) => ({
  id: id(n),
  missionId: id(100),
  parentAssignmentId: id(200 + n),
  childAssignmentId: id(300 + n),
  askingProfile: 'marketing',
  targetProfile: 'qa',
  question: 'Does the claim hold?',
  answer: null,
  declineReason: null,
  status: 'open',
  createdAt: '2026-12-08T10:00:00Z',
  resolvedAt: null,
  ...extra
})

test('consult rows are parsed strictly and bounded', () => {
  assert.deepEqual(parseConsults(null), [])
  assert.deepEqual(parseConsults([null, 7, {}, row(1, { id: 'nope' }), row(2, { status: 'bogus' })]), [])

  const [parsed] = parseConsults([row(3, { status: 'answered', answer: 'a'.repeat(20000), question: 'q'.repeat(2000) })])

  assert.equal(parsed.status, 'answered')
  assert.equal(parsed.answer.length, 16000)
  assert.equal(parsed.question.length, 1500)
  assert.equal(parsed.declineReason, null)
  assert.equal(isUuid(id(1)), true)
  assert.equal(isUuid('not-a-uuid'), false)
})

test('consult pairs count total and open consults per asking and asked profile', () => {
  const pairs = summarizeConsultPairs(
    parseConsults([
      row(1),
      row(2, { status: 'answered', answer: 'Yes.' }),
      row(3, { askingProfile: 'qa', targetProfile: 'marketing', status: 'declined', declineReason: 'No evidence' })
    ])
  )

  assert.deepEqual(pairs, [
    { from: 'marketing', to: 'qa', count: 2, open: 1 },
    { from: 'qa', to: 'marketing', count: 1, open: 0 }
  ])
})

test('the consults API is owner only and the dashboard surfaces consult edges, thread and cancel', () => {
  const route = readFileSync(new URL('../src/app/api/mission-control/consults/route.ts', import.meta.url), 'utf8')
  const workflows = readFileSync(new URL('../src/app/(dashboard)/dashboards/mission-control/views/workflows-view.tsx', import.meta.url), 'utf8')
  const canvas = readFileSync(new URL('../src/app/(dashboard)/dashboards/mission-control/components/mc-n8n-canvas.tsx', import.meta.url), 'utf8')
  const dag = readFileSync(new URL('../src/app/(dashboard)/dashboards/mission-control/mission-dag.tsx', import.meta.url), 'utf8')
  const live = readFileSync(new URL('../src/app/(dashboard)/dashboards/mission-control/live-missions.tsx', import.meta.url), 'utf8')
  const thread = readFileSync(new URL('../src/app/(dashboard)/dashboards/mission-control/components/consult-thread.tsx', import.meta.url), 'utf8')

  assert.equal((route.match(/getMissionOwner\(request\)/g) ?? []).length, 2)
  assert.match(route, /mc_consults_list/)
  assert.match(route, /mc_consult_cancel/)
  assert.match(workflows, /<ConsultThread/)
  assert.match(workflows, /consults=\{missionConsults\}/)
  assert.match(workflows, /consults=\{deptConsults\}/)
  assert.match(canvas, /kind: 'handoff' \| 'coral' \| 'consult'/)
  assert.match(canvas, /edge\.kind === 'consult'/)
  assert.match(canvas, /mc-n8n-edge is-consult/)
  assert.match(canvas, /selectAssignment\(assignment, 'consults'\)/)
  assert.match(canvas, /<ConsultThread/)
  assert.match(dag, /consult for/)
  assert.match(live, /useConsults\(/)
  assert.match(live, /<ConsultThread/)
  assert.match(live, /onConsultChanged=/)
  assert.match(thread, /Cancel consult/)
})
