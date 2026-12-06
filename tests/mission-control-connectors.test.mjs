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

const {
  ACTION_REGISTRY,
  actionTypes,
  getConnectorStatuses,
  verifiedConnectorReceipt,
  verifiedTask
} = loadTs('../src/lib/mission-control/actions.ts')
const { businessEventSchema, missionEventTypes } = loadTs('../src/lib/mission-control/events.ts')

const uuidA = '9c45cf8a-e754-4e40-a8ae-05ff2f013927'
const uuidB = '4f0d8d58-7b32-4b68-9f5c-11b86d6ec813'

test('ACTION_REGISTRY covers all 8 actionTypes with expected metadata', () => {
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

  assert.deepEqual(ACTION_REGISTRY.clickup_kickoff, {
    label: 'ClickUp Kickoff',
    app: 'ClickUp',
    defaultWebhook: 'mission-control-kickoff-v3'
  })
  assert.deepEqual(ACTION_REGISTRY.email_draft, {
    label: 'Gmail Draft',
    app: 'Gmail',
    defaultWebhook: 'mission-control-gmail-draft-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_EMAIL_DRAFT'
  })
  assert.deepEqual(ACTION_REGISTRY.invoice_draft, {
    label: 'QBO Invoice Draft',
    app: 'QuickBooks & Stripe',
    defaultWebhook: 'mission-control-qbo-stripe-invoice-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_INVOICE_DRAFT'
  })
  assert.deepEqual(ACTION_REGISTRY.crm_update, {
    label: 'Airtable CRM Update',
    app: 'Airtable & Apollo',
    defaultWebhook: 'mission-control-airtable-apollo-crm-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_CRM_UPDATE'
  })
  assert.deepEqual(ACTION_REGISTRY.drive_artifact, {
    label: 'Google Drive Doc/Folder',
    app: 'Google Drive',
    defaultWebhook: 'mission-control-google-drive-sheets-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_DRIVE_ARTIFACT'
  })
  assert.deepEqual(ACTION_REGISTRY.sheet_row, {
    label: 'Google Sheet Row',
    app: 'Google Sheets',
    defaultWebhook: 'mission-control-google-drive-sheets-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_SHEET_ROW'
  })
  assert.deepEqual(ACTION_REGISTRY.slack_brief, {
    label: 'Slack Brief / Alert',
    app: 'Slack',
    defaultWebhook: 'mission-control-slack-executive-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_SLACK_BRIEF'
  })
  assert.deepEqual(ACTION_REGISTRY.contract_send, {
    label: 'PandaDoc eSign',
    app: 'PandaDoc',
    defaultWebhook: 'mission-control-pandadoc-esign-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_CONTRACT_SEND'
  })
})

test('getConnectorStatuses respects N8N_WEBHOOK_KEY, feature flags, and webhook overrides', () => {
  const withoutKey = getConnectorStatuses({
    MISSION_CONTROL_MISSION_ACTIONS_ENABLED: 'true',
    MISSION_CONTROL_MULTI_APP_ACTIONS_ENABLED: 'true',
    MISSION_CONTROL_WEBHOOK_EMAIL_DRAFT: 'custom-email-hook'
  })

  assert.equal(withoutKey.length, 8)
  assert.equal(withoutKey.every(c => c.enabled === false), true)

  const clickupOnly = getConnectorStatuses({
    N8N_WEBHOOK_KEY: 'secret-key',
    MISSION_CONTROL_MISSION_ACTIONS_ENABLED: 'true'
  })
  const byTypeClickup = Object.fromEntries(clickupOnly.map(c => [c.actionType, c]))

  assert.equal(byTypeClickup.clickup_kickoff.enabled, true)
  assert.equal(byTypeClickup.email_draft.enabled, false)
  assert.equal(byTypeClickup.contract_send.enabled, false)

  const multiApp = getConnectorStatuses({
    N8N_WEBHOOK_KEY: 'secret-key',
    MISSION_CONTROL_MULTI_APP_ACTIONS_ENABLED: 'true'
  })
  const byTypeMulti = Object.fromEntries(multiApp.map(c => [c.actionType, c]))

  assert.equal(byTypeMulti.clickup_kickoff.enabled, false)
  for (const type of actionTypes.filter(t => t !== 'clickup_kickoff')) {
    assert.equal(byTypeMulti[type].enabled, true)
    assert.equal(byTypeMulti[type].webhook, ACTION_REGISTRY[type].defaultWebhook)
  }

  const singleOverride = getConnectorStatuses({
    N8N_WEBHOOK_KEY: 'secret-key',
    MISSION_CONTROL_WEBHOOK_SLACK_BRIEF: '  custom-slack-hook  '
  })
  const byTypeOverride = Object.fromEntries(singleOverride.map(c => [c.actionType, c]))

  assert.equal(byTypeOverride.slack_brief.enabled, true)
  assert.equal(byTypeOverride.slack_brief.webhook, 'custom-slack-hook')
  assert.equal(byTypeOverride.email_draft.enabled, false)
})

test('verifiedConnectorReceipt validates multi-app receipts and preserves verifiedTask', () => {
  const emailAction = {
    id: uuidA,
    mission_id: uuidB,
    revision: 1,
    title: 'Draft kickoff email',
    checklist: [],
    list_id: '0',
    status: 'dispatching',
    reason: null,
    task_id: null,
    action_type: 'email_draft',
    expires_at: '2026-12-10T00:00:00Z',
    updated_at: '2026-12-06T00:00:00Z'
  }

  assert.equal(
    verifiedConnectorReceipt(
      {
        status: 'verified',
        operationId: uuidA,
        actionType: 'email_draft',
        receipt: { draftId: 'draft_123', to: 'client@example.com' }
      },
      emailAction
    ),
    'draft_123'
  )

  assert.equal(
    verifiedConnectorReceipt(
      {
        status: 'verified',
        operationId: uuidA,
        actionType: 'email_draft',
        receipt: { ok: true }
      },
      emailAction
    ),
    uuidA
  )

  assert.equal(
    verifiedConnectorReceipt(
      { status: 'partial', operationId: uuidA, actionType: 'email_draft', receipt: { draftId: 'draft_123' } },
      emailAction
    ),
    null
  )
  assert.equal(
    verifiedConnectorReceipt(
      { status: 'verified', operationId: uuidB, actionType: 'email_draft', receipt: { draftId: 'draft_123' } },
      emailAction
    ),
    null
  )
  assert.equal(
    verifiedConnectorReceipt(
      { status: 'verified', operationId: uuidA, actionType: 'invoice_draft', receipt: { draftId: 'draft_123' } },
      emailAction
    ),
    null
  )
  assert.equal(
    verifiedConnectorReceipt(
      { status: 'verified', operationId: uuidA, actionType: 'email_draft', receipt: ['not-an-object'] },
      emailAction
    ),
    null
  )
  assert.equal(
    verifiedConnectorReceipt(
      { status: 'verified', operationId: uuidA, actionType: 'email_draft', receipt: null },
      emailAction
    ),
    null
  )

  const clickupAction = { ...emailAction, list_id: '12345', action_type: 'clickup_kickoff' }

  assert.equal(
    verifiedTask({ status: 'verified', operationId: uuidA, listId: '12345', taskId: 'cu_abc123' }, clickupAction),
    'cu_abc123'
  )
})

test('missionEventTypes includes billing, contract, and onboarding event types', () => {
  const addedTypes = [
    'billing.payment_received',
    'billing.payment_failed',
    'contract.signed',
    'onboarding.form_submitted'
  ]

  for (const eventType of addedTypes) {
    assert.equal(missionEventTypes.includes(eventType), true)
    const parsed = businessEventSchema.safeParse({
      type: eventType,
      eventId: 'evt_123',
      occurredAt: '2026-12-06T02:00:00Z',
      summary: `Event ${eventType} received`,
      references: ['ref-1']
    })

    assert.equal(parsed.success, true)
  }
})
