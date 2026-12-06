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

const { missionCommandSchema, missionTemplates, swarmConfigSchema, swarmTopologies } = loadTs(
  '../src/lib/mission-control/missions.ts'
)

const { actionFields, actionTypes, isActionType, isPlainRecord, parseExecutionId, verifiedTask } = loadTs(
  '../src/lib/mission-control/actions.ts'
)

const uuidA = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const uuidB = '4f0d8d58-7b32-4b68-9f5c-11b86d6ec813'

test('missionTemplates includes all 17 templates including new Agency OS templates', () => {
  assert.equal(missionTemplates.length, 17)

  for (const template of [
    'content_campaign',
    'ops_audit',
    'outbound_prospecting',
    'pre_call_brief',
    'post_call_proposal',
    'support_triage'
  ]) {
    assert.equal(missionTemplates.includes(template), true)
    assert.equal(
      missionCommandSchema.safeParse({
        action: 'create',
        requestId: uuidA,
        template
      }).success,
      true
    )
  }
})

test('missionCommandSchema accepts 16000-char submit artifact summaries and optional swarmConfig', () => {
  assert.equal(
    missionCommandSchema.safeParse({
      action: 'submit',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 1,
      artifact: {
        kind: 'document',
        reference: 'ops-report-v1',
        summary: 'x'.repeat(16000)
      }
    }).success,
    true
  )

  assert.equal(
    missionCommandSchema.safeParse({
      action: 'submit',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 1,
      artifact: {
        kind: 'document',
        reference: 'ops-report-v1',
        summary: 'x'.repeat(16001)
      }
    }).success,
    false
  )

  assert.deepEqual([...swarmTopologies], ['hierarchical', 'pipeline', 'star', 'mesh'])

  for (const topology of swarmTopologies) {
    assert.equal(
      missionCommandSchema.safeParse({
        action: 'create',
        requestId: uuidA,
        template: 'outbound_prospecting',
        swarmConfig: {
          topology,
          team: ['sales-revenue-ops', 'marketing'],
          capabilities: ['CRM Update', 'Email Draft']
        }
      }).success,
      true
    )
  }

  assert.equal(
    swarmConfigSchema.safeParse({
      topology: 'star',
      team: ['nash'],
      capabilities: []
    }).success,
    true
  )

  assert.equal(
    swarmConfigSchema.safeParse({
      topology: 'ring',
      team: ['nash']
    }).success,
    false
  )
  assert.equal(
    swarmConfigSchema.safeParse({
      topology: 'pipeline',
      team: []
    }).success,
    false
  )
  assert.equal(
    swarmConfigSchema.safeParse({
      topology: 'pipeline',
      team: ['unknown-agent']
    }).success,
    false
  )
  assert.equal(
    swarmConfigSchema.safeParse({
      topology: 'mesh',
      team: Array.from({ length: 9 }, () => 'nash')
    }).success,
    false
  )
  assert.equal(
    swarmConfigSchema.safeParse({
      topology: 'mesh',
      team: ['nash'],
      capabilities: Array.from({ length: 9 }, (_, i) => `cap-${i}`)
    }).success,
    false
  )
})

test('missionCommandSchema validates strict retry assignment command', () => {
  assert.equal(
    missionCommandSchema.safeParse({
      action: 'retry',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 2
    }).success,
    true
  )

  const withNote = missionCommandSchema.safeParse({
    action: 'retry',
    missionId: uuidA,
    assignmentId: uuidB,
    expectedVersion: 3,
    note: '  Retry after fixing credentials  '
  })

  assert.equal(withNote.success, true)
  assert.equal(withNote.data.note, 'Retry after fixing credentials')

  assert.equal(
    missionCommandSchema.safeParse({
      action: 'retry',
      missionId: 'not-a-uuid',
      assignmentId: uuidB,
      expectedVersion: 1
    }).success,
    false
  )
  assert.equal(
    missionCommandSchema.safeParse({
      action: 'retry',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 0
    }).success,
    false
  )
  assert.equal(
    missionCommandSchema.safeParse({
      action: 'retry',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 1,
      note: '   '
    }).success,
    false
  )
  assert.equal(
    missionCommandSchema.safeParse({
      action: 'retry',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 1,
      note: 'x'.repeat(3001)
    }).success,
    false
  )
  assert.equal(
    missionCommandSchema.safeParse({
      action: 'retry',
      missionId: uuidA,
      assignmentId: uuidB,
      expectedVersion: 1,
      extraField: true
    }).success,
    false
  )
})

test('actions module exports typed action contracts and preserves ClickUp v3 verification', () => {
  assert.deepEqual(
    [...actionTypes],
    [
      'clickup_kickoff',
      'email_draft',
      'invoice_draft',
      'crm_update',
      'drive_artifact',
      'sheet_row',
      'slack_brief',
      'contract_send'
    ]
  )

  for (const field of ['action_type', 'payload', 'destination', 'execution_id', 'receipt']) {
    assert.equal(actionFields.split(',').includes(field), true)
  }

  for (const type of actionTypes) assert.equal(isActionType(type), true)
  assert.equal(isActionType('unknown_action'), false)
  assert.equal(isActionType(null), false)

  assert.equal(isPlainRecord({ to: 'client@example.com' }), true)
  assert.equal(isPlainRecord(['not', 'plain']), false)
  assert.equal(isPlainRecord(null), false)

  assert.equal(parseExecutionId('  exec-123  '), 'exec-123')
  assert.equal(parseExecutionId('   '), null)
  assert.equal(parseExecutionId('x'.repeat(129)), null)

  const sampleAction = {
    id: uuidA,
    mission_id: uuidB,
    revision: 1,
    title: 'Kickoff',
    checklist: ['Create board'],
    list_id: '12345',
    status: 'dispatching',
    reason: null,
    task_id: null,
    action_type: 'clickup_kickoff',
    expires_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-06T00:00:00Z'
  }

  assert.equal(
    verifiedTask({ status: 'verified', operationId: uuidA, listId: '12345', taskId: 'cu_abc123' }, sampleAction),
    'cu_abc123'
  )
  assert.equal(
    verifiedTask({ status: 'verified', operationId: uuidB, listId: '12345', taskId: 'cu_abc123' }, sampleAction),
    null
  )
})
