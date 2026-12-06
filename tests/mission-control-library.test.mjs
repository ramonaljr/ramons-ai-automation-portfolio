import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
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

const { libraryCommandSchema } = loadTs('../src/lib/mission-control/library.ts')

const id = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'

test('library commands validate owner-editable content and optimistic versions', () => {
  const create = {
    action: 'create',
    engagementId: id,
    title: 'Client handoff',
    kind: 'sop',
    content: 'Check the scope.'
  }

  assert.equal(libraryCommandSchema.safeParse(create).success, true)
  assert.equal(libraryCommandSchema.safeParse({ ...create, content: 'c'.repeat(16000) }).success, true)
  assert.equal(libraryCommandSchema.safeParse({ ...create, content: 'c'.repeat(16001) }).success, false)
  assert.equal(libraryCommandSchema.safeParse({ ...create, engagementId: 'bad' }).success, false)
  assert.equal(libraryCommandSchema.safeParse({ ...create, content: ' ' }).success, false)
  assert.equal(libraryCommandSchema.safeParse({ ...create, owner: id }).success, false)
  assert.equal(
    libraryCommandSchema.safeParse({ action: 'save', id, expectedVersion: 0, title: 'x', kind: 'sop', content: 'x' })
      .success,
    false
  )
  assert.equal(libraryCommandSchema.safeParse({ action: 'restore', id, expectedVersion: 2, version: 1 }).success, true)
})

test('library commands validate departments against missionAssignees IDs with max 10', () => {
  const baseCreate = {
    action: 'create',
    engagementId: id,
    title: 'Department SOP',
    kind: 'sop',
    content: 'Follow the checklist.'
  }

  assert.equal(
    libraryCommandSchema.safeParse({ ...baseCreate, departments: ['marketing', 'engineering-data'] }).success,
    true
  )
  assert.equal(
    libraryCommandSchema.safeParse({
      action: 'save',
      id,
      expectedVersion: 1,
      title: 'Updated SOP',
      kind: 'artifact',
      content: 'Updated content.',
      departments: ['qa', 'operations']
    }).success,
    true
  )
  assert.equal(
    libraryCommandSchema.safeParse({ ...baseCreate, departments: ['unknown-dept'] }).success,
    false
  )
  assert.equal(
    libraryCommandSchema.safeParse({ ...baseCreate, departments: Array(11).fill('qa') }).success,
    false
  )
})

test('library migration restricts scope and exposes only a bounded trusted worker helper', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20261205000500_mission_control_library.sql', import.meta.url),
    'utf8'
  )

  assert.match(sql, /where id = v_scope and owner = v_owner/)
  assert.match(sql, /where id = v_id and owner = v_owner for update/)
  assert.match(sql, /v_current <> \(p_command->>'expectedVersion'\)::integer/)
  assert.match(sql, /i\.owner = m\.owner and \(i\.engagement_id is null or i\.engagement_id = m\.engagement_id\)/)
  assert.match(sql, /limit 10/)
  assert.match(sql, /revoke all on function public\.mc_worker_continuity\(uuid\) from public, anon, authenticated/)
})
