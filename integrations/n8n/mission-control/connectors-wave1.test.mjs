import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const workflows = [
  {
    file: 'gmail-draft-v1.json',
    path: 'mission-control-gmail-draft-v1',
    actionType: 'gmail_draft',
    provider: 'gmail'
  },
  {
    file: 'qbo-stripe-invoice-v1.json',
    path: 'mission-control-qbo-stripe-invoice-v1',
    actionType: 'qbo_stripe_invoice',
    provider: 'qbo+stripe'
  },
  {
    file: 'airtable-apollo-crm-v1.json',
    path: 'mission-control-airtable-apollo-crm-v1',
    actionType: 'airtable_update_deal',
    provider: 'airtable'
  },
  {
    file: 'google-drive-sheets-v1.json',
    path: 'mission-control-google-drive-sheets-v1',
    actionType: 'drive_artifact',
    provider: 'google_drive'
  },
  {
    file: 'slack-executive-alerts-v1.json',
    path: 'mission-control-slack-executive-v1',
    actionType: 'founder_brief',
    provider: 'slack'
  }
]

const operationId = '22222222-2222-4222-8222-222222222222'
const claimToken = '33333333-3333-4333-8333-333333333333'
const ownerBaseUrl = 'https://example.invalid'

function loadWorkflow(file) {
  const raw = readFileSync(new URL(file, import.meta.url), 'utf8')
  const def = JSON.parse(raw)
  return { raw, def, nodes: Object.fromEntries(def.nodes.map(n => [n.name, n])) }
}

async function executeGraph(def, startNode, initialInput, httpHandler) {
  const nodes = Object.fromEntries(def.nodes.map(n => [n.name, n]))
  const state = {}
  const lookup = name => ({
    first: () => ({ json: state[name][0] }),
    all: () => state[name].map(json => ({ json }))
  })

  let current = startNode
  let values = [initialInput]

  while (current) {
    const node = nodes[current]
    let branch = 0

    if (node.type.endsWith('.code')) {
      const items = values.map(json => ({ json }))
      values = new Function('$input', '$', '$runIndex', node.parameters.jsCode)(
        { first: () => items[0], all: () => items },
        lookup,
        0
      ).map(x => x.json)
    } else if (node.type.endsWith('.if')) {
      const expr = node.parameters.conditions.conditions[0].leftValue.slice(3, -2)
      branch = new Function('$json', '$', 'return (' + expr + ')')(values[0], lookup) ? 0 : 1
    } else if (node.type.endsWith('.httpRequest')) {
      const urlExpr = node.parameters.url
      const url = urlExpr.startsWith('={{')
        ? new Function('$json', '$', 'return (' + urlExpr.slice(3, -2) + ')')(values[0], lookup)
        : urlExpr
      values = [await httpHandler(current, url, values[0], state)]
    } else if (node.type.endsWith('.respondToWebhook')) {
      const expr = node.parameters.responseBody.slice(3, -2)
      return JSON.parse(new Function('$json', '$execution', 'return (' + expr + ')')(values[0], { id: 'exec-wave1' }))
    }

    state[current] = values
    current = def.connections[current]?.main[branch]?.[0]?.node
  }

  assert.fail('Workflow ended without Respond to Webhook')
}

test('all 5 Wave 1 workflows meet portable Mission Control security and config conventions', () => {
  const forbiddenPatterns = [
    /ramonvallejera\.com/i,
    /sk_live_[A-Za-z0-9]+/,
    /xoxb-[A-Za-z0-9-]+/,
    /Bearer\s+[A-Za-z0-9._-]{16,}/
  ]

  for (const spec of workflows) {
    const { raw, def, nodes } = loadWorkflow(spec.file)

    assert.equal(def.active, false, `${spec.file} must be inactive`)
    assert.equal(def.settings.executionOrder, 'v1', `${spec.file} executionOrder`)
    assert.equal(def.settings.saveDataErrorExecution, 'all', `${spec.file} saveDataErrorExecution`)
    assert.equal(def.settings.saveDataSuccessExecution, 'none', `${spec.file} saveDataSuccessExecution`)

    const webhook = nodes['Mission action']
    assert.ok(webhook, `${spec.file} missing Mission action webhook`)
    assert.equal(webhook.parameters.authentication, 'headerAuth', `${spec.file} must require headerAuth`)
    assert.equal(webhook.parameters.path, spec.path, `${spec.file} webhook path`)

    const authorizeNode = nodes['Authorize action']
    assert.ok(authorizeNode, `${spec.file} missing Authorize action node`)
    assert.ok(
      authorizeNode.parameters.url.includes('/api/mission-control/actions/authorize'),
      `${spec.file} must call /api/mission-control/actions/authorize`
    )

    assert.ok(raw.includes('CONFIGURE_MISSION_CONTROL_BASE_URL'), `${spec.file} must use configurable owner base URL`)

    for (const pattern of forbiddenPatterns) {
      assert.equal(pattern.test(raw), false, `${spec.file} contains forbidden hardcoded pattern ${pattern}`)
    }

    for (const node of def.nodes) {
      if (node.credentials) {
        for (const cred of Object.values(node.credentials)) {
          assert.ok(
            String(cred.id).startsWith('CONFIGURE_'),
            `${spec.file} node ${node.name} must use placeholder credential ID`
          )
        }
      }
    }

    assert.throws(
      () => new Function('$input', '$', '$runIndex', nodes['Require claim'].parameters.jsCode)(
        { first: () => ({ json: { allowed: false } }) },
        () => ({ first: () => ({ json: {} }) }),
        0
      ),
      /Authorization denied/
    )
  }
})

test('gmail-draft-v1 creates a Gmail draft, reads it back, and returns a verified receipt', async () => {
  const { def } = loadWorkflow('gmail-draft-v1.json')
  const calls = []

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        operationId,
        claimToken,
        actionType: 'gmail_draft',
        to: 'client@example.com',
        subject: 'Kickoff follow-up',
        bodyText: 'Hello from Mission Control'
      }
    },
    async (node, url) => {
      calls.push({ node, url })
      if (node === 'Authorize action') return { allowed: true }
      if (node === 'Create Gmail draft') return { id: 'draft-123', message: { id: 'msg-456' } }
      if (node === 'Read back Gmail draft') return { id: 'draft-123', message: { id: 'msg-456' } }
      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assert.equal(calls.some(c => c.url.includes('/messages/send')), false)
  assert.equal(res.status, 'verified')
  assert.equal(res.operationId, operationId)
  assert.equal(res.actionType, 'gmail_draft')
  assert.equal(res.executionId, 'exec-wave1')
  assert.equal(res.receipt.provider, 'gmail')
  assert.equal(res.receipt.externalId, 'draft-123')
  assert.ok(res.receipt.url.includes('msg-456'))
})

test('qbo-stripe-invoice-v1 creates QBO draft invoice + Stripe link and normalizes Stripe webhooks', async () => {
  const { def } = loadWorkflow('qbo-stripe-invoice-v1.json')

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        realmId: '9130350000',
        operationId,
        claimToken,
        actionType: 'qbo_stripe_invoice',
        customerId: 'cust-42',
        currency: 'USD',
        lineItems: [{ description: 'Retainer', amountCents: 250000 }],
        createStripePaymentLink: true
      }
    },
    async node => {
      if (node === 'Authorize action') return { allowed: true }
      if (node === 'Create QBO draft invoice') return { Invoice: { Id: 'inv-77' } }
      if (node === 'Read back QBO invoice') return { Invoice: { Id: 'inv-77' } }
      if (node === 'Create Stripe payment link') return { id: 'plink_1', url: 'https://buy.stripe.com/test_123' }
      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assert.equal(res.status, 'verified')
  assert.equal(res.executionId, 'exec-wave1')
  assert.equal(res.receipt.provider, 'qbo+stripe')
  assert.equal(res.receipt.externalId, 'inv-77')
  assert.equal(res.receipt.url, 'https://buy.stripe.com/test_123')

  for (const [stripeType, expectedType] of [
    ['payment_intent.succeeded', 'billing.payment_received'],
    ['invoice.payment_failed', 'billing.payment_failed']
  ]) {
    let postedEvent = null
    const ack = await executeGraph(
      def,
      'Stripe webhook',
      {
        body: {
          ownerBaseUrl,
          id: 'evt_stripe_1',
          type: stripeType,
          created: 1735689600,
          data: { object: { id: 'pi_1', amount_received: 250000, currency: 'usd' } }
        }
      },
      async (node, url, body) => {
        assert.equal(node, 'Post billing event')
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/events`)
        postedEvent = body.event
        return { ingested: true }
      }
    )
    assert.equal(ack.received, true)
    assert.equal(postedEvent.type, expectedType)
  }
})

test('airtable-apollo-crm-v1 updates Airtable record and normalizes CRM inbound events', async () => {
  const { def } = loadWorkflow('airtable-apollo-crm-v1.json')

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        baseId: 'app1234567890abcd',
        tableId: 'tbl1234567890abcd',
        operationId,
        claimToken,
        actionType: 'airtable_update_deal',
        recordId: 'rec1234567890abcd',
        fields: { Stage: 'Proposal Sent' }
      }
    },
    async node => {
      if (node === 'Authorize action') return { allowed: true }
      if (node === 'Update Airtable record') return { id: 'rec1234567890abcd', fields: { Stage: 'Proposal Sent' } }
      if (node === 'Read back Airtable record') return { id: 'rec1234567890abcd', fields: { Stage: 'Proposal Sent' } }
      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assert.equal(res.status, 'verified')
  assert.equal(res.receipt.provider, 'airtable')
  assert.equal(res.receipt.externalId, 'rec1234567890abcd')

  for (const [payload, expectedType] of [
    [{ eventId: 'apollo-1', source: 'apollo', email: 'lead@acme.com', company: 'Acme' }, 'crm.lead_received'],
    [{ eventId: 'at-2', event: 'deal_won', recordId: 'rec1234567890abcd', company: 'Acme' }, 'crm.deal_won']
  ]) {
    let postedEvent = null
    const ack = await executeGraph(
      def,
      'CRM inbound webhook',
      { body: { ownerBaseUrl, ...payload } },
      async (node, url, body) => {
        assert.equal(node, 'Post CRM event')
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/events`)
        postedEvent = body.event
        return { ingested: true }
      }
    )
    assert.equal(ack.received, true)
    assert.equal(postedEvent.type, expectedType)
  }
})

test('google-drive-sheets-v1 routes drive_artifact and sheet_row with read-back verification', async () => {
  const { def } = loadWorkflow('google-drive-sheets-v1.json')

  const driveRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        operationId,
        claimToken,
        actionType: 'drive_artifact',
        artifactType: 'folder',
        name: 'Acme Client Workspace',
        parentFolderId: '1A2B3C4D5E6F7G8H9I0J'
      }
    },
    async node => {
      if (node === 'Authorize action') return { allowed: true }
      if (node === 'Create Drive artifact') {
        return {
          id: 'folder-99',
          name: 'Acme Client Workspace',
          mimeType: 'application/vnd.google-apps.folder',
          webViewLink: 'https://drive.google.com/drive/folders/folder-99'
        }
      }
      if (node === 'Read back Drive artifact') {
        return {
          id: 'folder-99',
          name: 'Acme Client Workspace',
          mimeType: 'application/vnd.google-apps.folder',
          webViewLink: 'https://drive.google.com/drive/folders/folder-99'
        }
      }
      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assert.equal(driveRes.status, 'verified')
  assert.equal(driveRes.receipt.provider, 'google_drive')
  assert.equal(driveRes.receipt.externalId, 'folder-99')

  const sheetRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        operationId,
        claimToken,
        actionType: 'sheet_row',
        spreadsheetId: '1SheetId1234567890',
        range: 'Leads!A:C',
        values: ['Acme', 'Qualified', 15000]
      }
    },
    async node => {
      if (node === 'Authorize action') return { allowed: true }
      if (node === 'Append Sheet row') return { updates: { updatedRange: 'Leads!A12:C12' } }
      if (node === 'Read back Sheet range') return { values: [['Acme', 'Qualified', '15000']] }
      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assert.equal(sheetRes.status, 'verified')
  assert.equal(sheetRes.receipt.provider, 'google_sheets')
  assert.equal(sheetRes.receipt.externalId, 'Leads!A12:C12')
})

test('slack-executive-alerts-v1 posts approved brief, reads back message, and returns verified receipt', async () => {
  const { def } = loadWorkflow('slack-executive-alerts-v1.json')

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        operationId,
        claimToken,
        actionType: 'founder_brief',
        channel: 'C0123456789',
        text: 'Daily executive brief: 2 deals closed.'
      }
    },
    async node => {
      if (node === 'Authorize action') return { allowed: true }
      if (node === 'Post Slack message') return { ok: true, channel: 'C0123456789', ts: '1735689600.000100' }
      if (node === 'Read back Slack message') {
        return { ok: true, messages: [{ ts: '1735689600.000100', text: 'Daily executive brief: 2 deals closed.' }] }
      }
      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assert.equal(res.status, 'verified')
  assert.equal(res.executionId, 'exec-wave1')
  assert.equal(res.receipt.provider, 'slack')
  assert.equal(res.receipt.externalId, '1735689600.000100')
})
