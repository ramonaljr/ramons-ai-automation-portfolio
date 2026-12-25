import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadTs(relativePath, extraRequire = {}) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const moduleExports = {}

  new Function('require', 'exports', javascript)(name => extraRequire[name] ?? require(name), moduleExports)

  return moduleExports
}

const consults = loadTs('../src/lib/mission-control/consults.ts')

const { parseMemories, cleanMemoryText, memoriesForRail, proposedForAssignment, memoryKinds } = loadTs(
  '../src/lib/mission-control/memories.ts',
  { './consults': consults }
)

const id = n => `00000000-0000-4000-a000-${String(n).padStart(12, '0')}`

const row = (n, extra = {}) => ({
  id: id(n),
  engagementId: id(100),
  profile: 'marketing',
  kind: 'fact',
  content: 'The client runs payroll on the 15th.',
  status: 'active',
  acceptedBy: 'owner',
  missionId: id(200),
  assignmentId: id(300 + n),
  createdAt: `2026-12-08T10:0${n}:00Z`,
  archivedAt: null,
  ...extra
})

test('memory rows are parsed strictly and bounded', () => {
  assert.deepEqual(parseMemories(null), [])
  assert.deepEqual(
    parseMemories([null, 7, {}, row(1, { id: 'nope' }), row(2, { kind: 'secret' }), row(3, { status: 'bogus' }), row(4, { content: 4 })]),
    []
  )

  const [parsed] = parseMemories([row(5, { content: 'c'.repeat(900), engagementId: 'not-a-uuid', acceptedBy: 'robot', archivedAt: 3 })])

  assert.equal(parsed.content.length, 500)
  assert.equal(parsed.engagementId, null)
  assert.equal(parsed.acceptedBy, null)
  assert.equal(parsed.archivedAt, null)
  assert.deepEqual(memoryKinds, ['fact', 'decision', 'preference'])
})

test('memory text is trimmed and held to 10 to 500 characters without control characters', () => {
  assert.equal(cleanMemoryText('  Invoices go to the finance lead.  '), 'Invoices go to the finance lead.')
  assert.equal(cleanMemoryText('short'), null)
  assert.equal(cleanMemoryText('x'.repeat(501)), null)
  assert.equal(cleanMemoryText('x'.repeat(500)), 'x'.repeat(500))
  assert.equal(cleanMemoryText('x'.repeat(10)), 'x'.repeat(10))
  assert.equal(cleanMemoryText('bad\u0000byte here ok'), null)
  assert.equal(cleanMemoryText('bad\nnewline here ok'), null)
  assert.equal(cleanMemoryText(12345678901234), null)
})

test('the rail shows active memories by engagement plus general ones, newest first; proposed ones sit on their assignment', () => {
  const memories = parseMemories([
    row(1),
    row(2, { engagementId: id(101), content: 'The other client closes on the 5th.' }),
    row(3, { engagementId: null, content: 'Always write in plain English.' }),
    row(4, { status: 'archived', archivedAt: '2026-12-08T11:00:00Z' }),
    row(5, { status: 'proposed', acceptedBy: null, assignmentId: id(999) })
  ])

  assert.deepEqual(memoriesForRail(memories, 'all').map(m => m.id), [id(3), id(2), id(1)])
  assert.deepEqual(memoriesForRail(memories, id(100)).map(m => m.id), [id(3), id(1)])
  assert.deepEqual(memoriesForRail(memories, 'general').map(m => m.id), [id(3)])
  assert.deepEqual(proposedForAssignment(memories, id(999)).map(m => m.id), [id(5)])
  assert.deepEqual(proposedForAssignment(memories, id(301)), [])
})

test('the memories API is owner only, validates every command and maps database errors', () => {
  const route = readFileSync(new URL('../src/app/api/mission-control/memories/route.ts', import.meta.url), 'utf8')

  assert.equal((route.match(/getMissionOwner\(request\)/g) ?? []).length, 2)
  assert.match(route, /mc_memories_list/)
  assert.match(route, /mc_memory_add/)
  assert.match(route, /mc_memory_update/)
  assert.match(route, /mc_memory_archive/)
  assert.match(route, /'action,content,engagementId,kind'/)
  assert.match(route, /cleanMemoryText\(body\.content\)/)
  assert.match(route, /P0002/)
  assert.match(route, /MC409/)
  assert.match(route, /available: false/)
})

test('the Agent Memory rail reads mc_memories and the assignment card shows proposed memories before acceptance', () => {
  const dir = '../src/app/(dashboard)/dashboards/mission-control/'
  const component = readFileSync(new URL(`${dir}components/agent-memory.tsx`, import.meta.url), 'utf8')
  const hook = readFileSync(new URL(`${dir}components/use-memories.ts`, import.meta.url), 'utf8')
  const knowledge = readFileSync(new URL(`${dir}views/knowledge-view.tsx`, import.meta.url), 'utf8')
  const canvas = readFileSync(new URL(`${dir}components/mc-n8n-canvas.tsx`, import.meta.url), 'utf8')
  const live = readFileSync(new URL(`${dir}live-missions.tsx`, import.meta.url), 'utf8')

  assert.match(hook, /\/api\/mission-control\/memories/)
  assert.match(hook, /action: 'add'/)
  assert.match(hook, /action: 'update'/)
  assert.match(hook, /action: 'archive'/)
  assert.match(component, /export function AgentMemoryRail/)
  assert.match(component, /memoriesForRail\(memories, scope\)/)
  assert.match(component, /Add a memory/)
  assert.match(component, /Archive/)
  assert.match(component, /Edit/)
  assert.match(component, /Kept for later steps only if you accept this step/)
  assert.match(component, /Proposed memories/)
  assert.match(knowledge, /<AgentMemoryRail/)
  assert.match(canvas, /<ProposedMemories[\s\S]*?assignmentId=/)
  assert.match(live, /<ProposedMemories assignmentId=\{assignment\.id\}/)
  assert.match(live, /useMemories\(/)
  assert.doesNotMatch(component + hook, /useCallback|useMemo\(/)
})

test('the migration and worker keep memories optional, owner-gated and out of consults, reviews and plans', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261208000400_mission_control_memory.sql', import.meta.url), 'utf8')
  const worker = readFileSync(new URL('../integrations/hermes/mission-control/worker.mjs', import.meta.url), 'utf8')

  assert.match(sql, /create table public\.mc_memories/)
  assert.match(sql, /status in \('proposed', 'active', 'archived'\)/)
  assert.match(sql, /accepted_by in \('owner', 'auto'\)/)
  assert.match(sql, /char_length\(content\) between 10 and 500/)
  assert.match(sql, /subject_kind/)
  assert.doesNotMatch(sql, /create (or replace )?function public\.mc_worker_finish/)
  assert.match(sql, /consults_cannot_write_memories/)
  assert.match(sql, /review_runs_cannot_write_memories/)
  assert.match(sql, /planning_steps_cannot_write_memories/)
  assert.match(worker, /rpc\('memory_context'/)
  assert.match(worker, /rpc\('memories'/)
})
