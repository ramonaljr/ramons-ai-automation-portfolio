import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const workflows = [
  {
    file: 'gmail-draft-v1.json',
    path: 'mission-control-gmail-draft-v1',
    actionType: 'email_draft',
    provider: 'gmail'
  },
  {
    file: 'qbo-stripe-invoice-v1.json',
    path: 'mission-control-qbo-stripe-invoice-v1',
    actionType: 'invoice_draft',
    provider: 'qbo+stripe'
  },
  {
    file: 'airtable-apollo-crm-v1.json',
    path: 'mission-control-airtable-apollo-crm-v1',
    actionType: 'crm_update',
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
    actionType: 'slack_brief',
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

function evalExpr(expr, json, lookup, env = {}) {
  return new Function('$json', '$', '$env', 'return (' + expr.slice(3, -2) + ')')(json, lookup, env)
}

async function executeGraph(def, startNode, initialInput, httpHandler, env = { MISSION_CONTROL_BASE_URL: ownerBaseUrl }) {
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

      values = new Function('$input', '$', '$runIndex', '$env', node.parameters.jsCode)(
        { first: () => items[0], all: () => items },
        lookup,
        0,
        env
      ).map(x => x.json)
    } else if (node.type.endsWith('.if')) {
      const expr = node.parameters.conditions.conditions[0].leftValue

      branch = evalExpr(expr, values[0], lookup, env) ? 0 : 1
    } else if (node.type.endsWith('.httpRequest')) {
      const urlExpr = node.parameters.url
      const url = urlExpr.startsWith('={{') ? evalExpr(urlExpr, values[0], lookup, env) : urlExpr
      let reqBody = null

      if (typeof node.parameters.jsonBody === 'string') {
        const rawBody = node.parameters.jsonBody.startsWith('={{')
          ? evalExpr(node.parameters.jsonBody, values[0], lookup, env)
          : node.parameters.jsonBody

        reqBody = typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody
      } else if (node.parameters.contentType === 'raw') {
        reqBody = {
          type: evalExpr(node.parameters.rawContentType, values[0], lookup, env),
          raw: evalExpr(node.parameters.body, values[0], lookup, env)
        }
      }

      values = [await httpHandler(current, url, values[0], state, reqBody)]
    } else if (node.type.endsWith('.respondToWebhook')) {
      const expr = node.parameters.responseBody.slice(3, -2)

      return JSON.parse(new Function('$json', '$execution', 'return (' + expr + ')')(values[0], { id: 'exec-wave1' }))
    }

    state[current] = values
    current = def.connections[current]?.main[branch]?.[0]?.node
  }

  assert.fail('Workflow ended without Respond to Webhook')
}

function assertCanonicalReceipt(res, expectedActionType, expectedProvider) {
  assert.equal(res.status, 'verified')
  assert.equal(res.operationId, operationId)
  assert.equal(res.actionType, expectedActionType)
  assert.equal(res.executionId, 'exec-wave1')
  assert.equal(typeof res.receipt, 'object')
  assert.equal(res.receipt.provider, expectedProvider)
  assert.equal(typeof res.receipt.externalId, 'string')
  assert.ok(res.receipt.externalId.length > 0)
  assert.equal(typeof res.receipt.summary, 'string')
  assert.ok(res.receipt.summary.length > 0)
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

    for (const node of def.nodes) {
      assert.equal(
        /\b(?:b|p|payload|evt|body)\.ownerBaseUrl\b/.test(node.parameters?.jsCode ?? ''),
        false,
        `${spec.file} node ${node.name} must not take the owner base URL from the request`
      )
    }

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
      () =>
        new Function('$input', '$', '$runIndex', nodes['Require claim'].parameters.jsCode)(
          { first: () => ({ json: { allowed: false } }) },
          () => ({ first: () => ({ json: {} }) }),
          0
        ),
      /Authorization denied/
    )
  }
})

test('gmail-draft-v1 handles canonical email_draft dispatch envelope, $env base URL, and legacy gmail_draft alias', async () => {
  const { def } = loadWorkflow('gmail-draft-v1.json')
  const calls = []

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'email_draft',
        ownerBaseUrl: 'https://ignored-when-env-set.invalid',
        listId: 'external',
        title: 'Kickoff follow-up',
        checklist: [],
        destination: 'client@example.com',
        payload: {
          recipient: 'client@example.com',
          subject: 'Kickoff follow-up for Ellen’s clinic – next steps and a longer line',
          body: 'Hello from Mission Control – it’s ready',
          cc: 'ops@example.com',
          threadId: 'thr_123'
        }
      }
    },
    async (node, url, _input, _state, reqBody) => {
      calls.push({ node, url, reqBody })

      if (node === 'Authorize action') {
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/actions/authorize`)
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'email_draft' })

        return { allowed: true }
      }

      if (node === 'Create Gmail draft') {
        assert.equal(reqBody.message.threadId, 'thr_123')

        const decoded = Buffer.from(reqBody.message.raw, 'base64url').toString('utf8')

        assert.ok(decoded.includes('To: client@example.com'))
        assert.ok(decoded.includes('Cc: ops@example.com'))
        assert.match(decoded, /^[\x00-\x7f]*$/, 'the message must be plain ASCII on the wire')

        const [head, text] = decoded.split('\r\n\r\n')
        const subjectLines = /Subject: ((?:.|\r\n )*)/.exec(head)[1].split('\r\n ')

        assert.ok(subjectLines.every(line => line.length <= 75))
        assert.equal(
          subjectLines.map(line => Buffer.from(line.slice(10, -2), 'base64').toString('utf8')).join(''),
          'Kickoff follow-up for Ellen’s clinic – next steps and a longer line'
        )
        assert.equal(Buffer.from(text, 'base64').toString('utf8'), 'Hello from Mission Control – it’s ready')

        return { id: 'draft-123', message: { id: 'msg-456' } }
      }

      if (node === 'Read back Gmail draft') return { id: 'draft-123', message: { id: 'msg-456' } }

      assert.fail(`Unexpected HTTP node ${node}`)
    },
    { MISSION_CONTROL_BASE_URL: ownerBaseUrl }
  )

  assert.equal(
    calls.some(c => c.url.includes('/messages/send')),
    false
  )
  assertCanonicalReceipt(res, 'email_draft', 'gmail')
  assert.equal(res.receipt.externalId, 'draft-123')
  assert.ok(res.receipt.url.includes('msg-456'))

  const legacyRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        ownerBaseUrl,
        operationId,
        claimToken,
        actionType: 'gmail_draft',
        to: 'legacy@example.com',
        subject: 'Legacy draft',
        bodyText: 'Hello legacy'
      }
    },
    async (node, _url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'email_draft' })

        return { allowed: true }
      }

      if (node === 'Create Gmail draft') return { id: 'draft-124', message: { id: 'msg-457' } }
      if (node === 'Read back Gmail draft') return { id: 'draft-124', message: { id: 'msg-457' } }

      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assertCanonicalReceipt(legacyRes, 'email_draft', 'gmail')
})

test('qbo-stripe-invoice-v1 handles canonical invoice_draft dispatch (client/amount/description and lineItems) and Stripe webhooks', async () => {
  const { def } = loadWorkflow('qbo-stripe-invoice-v1.json')

  const canonicalRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'invoice_draft',
        ownerBaseUrl,
        listId: 'external',
        title: 'Phase 1 Retainer Invoice',
        checklist: [],
        payload: {
          client: 'Acme Corp',
          amount: 2500,
          description: 'Phase 1 Retainer',
          currency: 'USD',
          createStripePaymentLink: true
        }
      }
    },
    async (node, url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/actions/authorize`)
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'invoice_draft' })

        return { allowed: true }
      }

      if (node === 'Create QBO draft invoice') {
        assert.deepEqual(reqBody.CustomerRef, { name: 'Acme Corp' })
        assert.equal(reqBody.Line[0].Amount, 2500)
        assert.equal(reqBody.Line[0].Description, 'Phase 1 Retainer')

        return { Invoice: { Id: 'inv-77' } }
      }

      if (node === 'Read back QBO invoice') return { Invoice: { Id: 'inv-77' } }
      if (node === 'Create Stripe payment link') return { id: 'plink_1', url: 'https://buy.stripe.com/test_123' }

      assert.fail(`Unexpected HTTP node ${node}`)
    },
    { QBO_REALM_ID: '9130350000', MISSION_CONTROL_BASE_URL: ownerBaseUrl }
  )

  assertCanonicalReceipt(canonicalRes, 'invoice_draft', 'qbo+stripe')
  assert.equal(canonicalRes.receipt.externalId, 'inv-77')
  assert.equal(canonicalRes.receipt.url, 'https://buy.stripe.com/test_123')

  const lineItemsRes = await executeGraph(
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
    async (node, _url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'invoice_draft' })

        return { allowed: true }
      }

      if (node === 'Create QBO draft invoice') return { Invoice: { Id: 'inv-78' } }
      if (node === 'Read back QBO invoice') return { Invoice: { Id: 'inv-78' } }
      if (node === 'Create Stripe payment link') return { id: 'plink_2', url: 'https://buy.stripe.com/test_456' }

      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assertCanonicalReceipt(lineItemsRes, 'invoice_draft', 'qbo+stripe')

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

test('airtable-apollo-crm-v1 handles canonical crm_update dispatch envelope and CRM inbound events', async () => {
  const { def } = loadWorkflow('airtable-apollo-crm-v1.json')

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'crm_update',
        ownerBaseUrl,
        listId: 'external',
        title: 'Move Acme to Proposal Sent',
        checklist: [],
        payload: {
          record: 'rec1234567890abcd',
          stage: 'Proposal Sent',
          baseId: 'app1234567890abcd',
          tableId: 'tbl1234567890abcd'
        }
      }
    },
    async (node, url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/actions/authorize`)
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'crm_update' })

        return { allowed: true }
      }

      if (node === 'Update Airtable record') {
        assert.deepEqual(reqBody, { fields: { Stage: 'Proposal Sent' } })

        return { id: 'rec1234567890abcd', fields: { Stage: 'Proposal Sent' } }
      }

      if (node === 'Read back Airtable record') return { id: 'rec1234567890abcd', fields: { Stage: 'Proposal Sent' } }

      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assertCanonicalReceipt(res, 'crm_update', 'airtable')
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

test('google-drive-sheets-v1 routes canonical drive_artifact and sheet_row payloads (array and string row) with read-back verification', async () => {
  const { def } = loadWorkflow('google-drive-sheets-v1.json')

  const driveRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'drive_artifact',
        ownerBaseUrl,
        listId: 'external',
        title: 'Create Acme Kickoff Brief',
        checklist: [],
        payload: {
          folder: '1A2B3C4D5E6F7G8H9I0J',
          docTitle: 'Acme Kickoff Brief',
          content: 'Scope and deliverables overview',
          artifactType: 'document'
        }
      }
    },
    async (node, url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/actions/authorize`)
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'drive_artifact' })

        return { allowed: true }
      }

      if (node === 'Create Drive artifact') {
        assert.ok(url.startsWith('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart'))
        assert.equal(reqBody.type, `multipart/related; boundary=mc-${operationId}`)

        const parts = reqBody.raw.split(`--mc-${operationId}`)
        const details = JSON.parse(parts[1].split('\r\n\r\n')[1])

        assert.equal(details.name, 'Acme Kickoff Brief')
        assert.deepEqual(details.parents, ['1A2B3C4D5E6F7G8H9I0J'])
        assert.ok(parts[2].endsWith('\r\n\r\nScope and deliverables overview\r\n'))
        assert.equal(parts[3], '--\r\n')

        return {
          id: 'doc-99',
          name: 'Acme Kickoff Brief',
          mimeType: 'application/vnd.google-apps.document',
          webViewLink: 'https://docs.google.com/document/d/doc-99'
        }
      }

      if (node === 'Read back Drive artifact') {
        return {
          id: 'doc-99',
          name: 'Acme Kickoff Brief',
          mimeType: 'application/vnd.google-apps.document',
          webViewLink: 'https://docs.google.com/document/d/doc-99'
        }
      }

      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assertCanonicalReceipt(driveRes, 'drive_artifact', 'google_drive')
  assert.equal(driveRes.receipt.externalId, 'doc-99')

  const sheetRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'sheet_row',
        ownerBaseUrl,
        listId: 'external',
        title: 'Log qualified lead in sheet',
        checklist: [],
        payload: {
          tab: 'Leads',
          row: ['Acme', 'Qualified', 15000],
          spreadsheetId: '1SheetId1234567890'
        }
      }
    },
    async (node, url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/actions/authorize`)
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'sheet_row' })

        return { allowed: true }
      }

      if (node === 'Append Sheet row') {
        assert.ok(url.includes(encodeURIComponent("'Leads'!A:Z")))
        assert.ok(url.includes('valueInputOption=RAW'), 'a row an agent wrote must never run as a formula')
        assert.deepEqual(reqBody, { values: [['Acme', 'Qualified', 15000]] })

        return { updates: { updatedRange: 'Leads!A12:C12' } }
      }

      if (node === 'Read back Sheet range') return { values: [['Acme', 'Qualified', '15000']] }

      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assertCanonicalReceipt(sheetRes, 'sheet_row', 'google_sheets')
  assert.equal(sheetRes.receipt.externalId, 'Leads!A12:C12')

  const csvRowRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'sheet_row',
        ownerBaseUrl,
        listId: 'external',
        title: 'Log UI comma-separated row',
        checklist: [],
        payload: {
          tab: 'Leads',
          row: 'Acme, Qualified, 15000'
        }
      }
    },
    async (node, _url, _input, _state, reqBody) => {
      if (node === 'Authorize action') return { allowed: true }

      if (node === 'Append Sheet row') {
        assert.deepEqual(reqBody, { values: [['Acme', 'Qualified', '15000']] })

        return { updates: { updatedRange: 'Leads!A13:C13' } }
      }

      if (node === 'Read back Sheet range') return { values: [['Acme', 'Qualified', '15000']] }

      assert.fail(`Unexpected HTTP node ${node}`)
    },
    { GOOGLE_SHEET_ID: '1SheetId1234567890', MISSION_CONTROL_BASE_URL: ownerBaseUrl }
  )

  assertCanonicalReceipt(csvRowRes, 'sheet_row', 'google_sheets')

  const jsonStringRowRes = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'sheet_row',
        ownerBaseUrl,
        listId: 'external',
        title: 'Log UI JSON string row',
        checklist: [],
        payload: {
          tab: 'Leads',
          row: '["Acme", "Won", 25000]'
        }
      }
    },
    async (node, _url, _input, _state, reqBody) => {
      if (node === 'Authorize action') return { allowed: true }

      if (node === 'Append Sheet row') {
        assert.deepEqual(reqBody, { values: [['Acme', 'Won', 25000]] })

        return { updates: { updatedRange: 'Leads!A14:C14' } }
      }

      if (node === 'Read back Sheet range') return { values: [['Acme', 'Won', '25000']] }

      assert.fail(`Unexpected HTTP node ${node}`)
    },
    { GOOGLE_SHEET_ID: '1SheetId1234567890', MISSION_CONTROL_BASE_URL: ownerBaseUrl }
  )

  assertCanonicalReceipt(jsonStringRowRes, 'sheet_row', 'google_sheets')
})

test('slack-executive-alerts-v1 posts canonical slack_brief with Block Kit deep link and reads back message', async () => {
  const { def } = loadWorkflow('slack-executive-alerts-v1.json')

  const res = await executeGraph(
    def,
    'Mission action',
    {
      body: {
        mode: 'dispatch',
        operationId,
        claimToken,
        actionType: 'slack_brief',
        ownerBaseUrl,
        listId: 'external',
        title: 'Daily Executive Brief',
        checklist: [],
        destination: 'C0123456789',
        payload: {
          channel: 'C0123456789',
          message: 'Daily executive brief: 2 deals closed.'
        }
      }
    },
    async (node, url, _input, _state, reqBody) => {
      if (node === 'Authorize action') {
        assert.equal(url, `${ownerBaseUrl}/api/mission-control/actions/authorize`)
        assert.deepEqual(reqBody, { operationId, claimToken, actionType: 'slack_brief' })

        return { allowed: true }
      }

      if (node === 'Post Slack message') {
        assert.equal(reqBody.channel, 'C0123456789')
        assert.equal(reqBody.text, 'Daily executive brief: 2 deals closed.')
        assert.ok(Array.isArray(reqBody.blocks))
        assert.ok(JSON.stringify(reqBody.blocks).includes(`${ownerBaseUrl}/dashboards/mission-control#tasks`))

        return { ok: true, channel: 'C0123456789', ts: '1735689600.000100' }
      }

      if (node === 'Read back Slack message') {
        return { ok: true, messages: [{ ts: '1735689600.000100', text: 'Daily executive brief: 2 deals closed.' }] }
      }

      assert.fail(`Unexpected HTTP node ${node}`)
    }
  )

  assertCanonicalReceipt(res, 'slack_brief', 'slack')
  assert.equal(res.receipt.externalId, '1735689600.000100')
})
