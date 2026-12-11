import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const wave2Files = [
  'pandadoc-esign-v1.json',
  'tally-onboarding-intake-v1.json',
  'cal-booking-intake-v1.json',
  'fireflies-call-intake-v1.json',
  'support-inbox-intake-v1.json',
  'n8n-error-to-incident-v1.json',
  'clickup-milestone-to-billing-v1.json'
]

const load = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const nodeMap = def => Object.fromEntries(def.nodes.map(n => [n.name, n]))

const runCode = (node, input, context = {}, env = { MISSION_CONTROL_BASE_URL: 'https://example.invalid' }) => {
  const get = key => ({
    first: () => ({ json: context[key] }),
    all: () => [{ json: context[key] }]
  })

  return new Function('$input', '$', '$runIndex', '$env', node.parameters.jsCode)(
    { first: () => ({ json: input }) },
    get,
    0,
    env
  ).map(x => x.json)
}

const sourceRefRe = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$/
const noControlRe = /^[^\u0000-\u001f\u007f]+$/

function assertValidBusinessEvent(ev, expectedType) {
  assert.equal(ev.type, expectedType)
  assert.match(ev.eventId, sourceRefRe)
  assert.ok(!Number.isNaN(Date.parse(ev.occurredAt)) && ev.occurredAt.endsWith('Z'))
  assert.ok(ev.summary.length >= 1 && ev.summary.length <= 1200)
  assert.match(ev.summary, noControlRe)
  assert.ok(Array.isArray(ev.references) && ev.references.length >= 1 && ev.references.length <= 5)
  for (const ref of ev.references) assert.match(ref, sourceRefRe)
}

test('all Wave 2 workflows follow portable n8n conventions and contain no hardcoded secrets', () => {
  for (const file of wave2Files) {
    const raw = readFileSync(new URL(file, import.meta.url), 'utf8')
    const def = JSON.parse(raw)

    assert.equal(def.active, false, `${file} must be imported inactive`)
    assert.equal(def.settings.executionOrder, 'v1', `${file} executionOrder`)
    assert.equal(def.settings.saveDataErrorExecution, 'all', `${file} saveDataErrorExecution`)
    assert.equal(def.settings.saveDataSuccessExecution, 'none', `${file} saveDataSuccessExecution`)
    assert.equal(def.settings.saveManualExecutions, false, `${file} saveManualExecutions`)
    assert.equal(def.settings.saveExecutionProgress, false, `${file} saveExecutionProgress`)

    assert.ok(!/ramonvallejera\.com/i.test(raw), `${file} must not hardcode personal domain`)

    for (const node of def.nodes) {
      assert.equal(
        /\b(?:b|p|payload|evt|body)\.ownerBaseUrl\b/.test(node.parameters?.jsCode ?? ''),
        false,
        `${file} node ${node.name} must not take the owner base URL from the request`
      )
    }
    assert.ok(!/\b(sk_(live|test)_[A-Za-z0-9]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|ghp_[A-Za-z0-9]{10,})\b/.test(raw))
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]{20,}/i.test(raw))

    for (const node of def.nodes) {
      if (node.credentials) {
        for (const cred of Object.values(node.credentials)) {
          assert.ok(
            typeof cred.id === 'string' && cred.id.startsWith('CONFIGURE_'),
            `${file} node ${node.name} credential id must be a CONFIGURE_* placeholder`
          )
        }
      }
    }
  }
})

test('pandadoc-esign-v1 validates canonical contract_send dispatch, authorizes with typed payload, and returns verified receipt', () => {
  const def = load('pandadoc-esign-v1.json')
  const nodes = nodeMap(def)
  const opId = '22222222-2222-4222-8222-222222222222'
  const claimId = '33333333-3333-4333-8333-333333333333'

  assert.equal(nodes['Mission action'].parameters.path, 'mission-control-pandadoc-esign-v1')
  assert.equal(nodes['Mission action'].parameters.authentication, 'headerAuth')
  assert.equal(nodes['Mission action'].parameters.responseMode, 'responseNode')
  assert.ok(nodes['Authorize action'].parameters.url.includes('/api/mission-control/actions/authorize'))
  assert.ok(nodes['Emit contract.signed'].parameters.url.includes('/api/mission-control/events'))
  assert.equal(nodes['Emit contract.signed'].parameters.genericAuthType, 'httpBearerAuth')

  assert.throws(
    () =>
      runCode(nodes['Validate action'], {
        body: { operationId: opId, claimToken: claimId, actionType: 'email_draft', title: 'SOW', payload: {} }
      }),
    /actionType/
  )
  assert.throws(
    () =>
      runCode(nodes['Validate action'], {
        body: { operationId: opId, claimToken: claimId, actionType: 'contract_send', title: 'SOW', payload: {} }
      }),
    /signerEmail/
  )
  assert.throws(() => runCode(nodes['Require claim'], { allowed: false }), /denied/)

  const validated = runCode(nodes['Validate action'], {
    body: {
      mode: 'dispatch',
      operationId: opId,
      claimToken: claimId,
      actionType: 'contract_send',
      ownerBaseUrl: 'https://example.invalid',
      listId: 'external',
      title: 'Acme Retainer SOW',
      checklist: [],
      destination: 'ceo@acme.test',
      payload: {
        signerEmail: 'ceo@acme.test',
        sowTitle: 'Acme Retainer SOW',
        signerName: 'Ada Lovelace',
        templateId: 'tpl-123'
      }
    }
  })[0]

  assert.equal(validated.actionType, 'contract_send')
  assert.equal(validated.firstName, 'Ada')
  assert.equal(validated.lastName, 'Lovelace')

  const authBody = JSON.parse(
    new Function('$json', 'return (' + nodes['Authorize action'].parameters.jsonBody.slice(3, -2) + ')')(validated)
  )

  assert.deepEqual(authBody, {
    operationId: opId,
    claimToken: claimId,
    actionType: 'contract_send'
  })

  const authUrl = new Function('$json', '$env', 'return (' + nodes['Authorize action'].parameters.url.slice(3, -2) + ')')(
    validated,
    {}
  )

  assert.equal(authUrl, 'https://example.invalid/api/mission-control/actions/authorize')

  const created = runCode(
    nodes['Check document created'],
    { id: 'pd_doc_999', name: 'Acme Retainer SOW' },
    { 'Validate action': validated }
  )[0]

  const receiptPayload = runCode(nodes['Build verified receipt'], {}, { 'Check document created': created })[0]
  const responseBody = nodes['Return receipt'].parameters.responseBody

  const finalJson = JSON.parse(
    new Function('$json', '$execution', 'return (' + responseBody.slice(3, -2) + ')')(receiptPayload, { id: 'exec-77' })
  )

  assert.equal(finalJson.status, 'verified')
  assert.equal(finalJson.operationId, opId)
  assert.equal(finalJson.actionType, 'contract_send')
  assert.equal(finalJson.executionId, 'exec-77')
  assert.equal(finalJson.receipt.provider, 'pandadoc')
  assert.equal(finalJson.receipt.externalId, 'pd_doc_999')
  assert.ok(finalJson.receipt.url.startsWith('https://'))
})

test('pandadoc-esign-v1 inbound webhook normalizes document.completed into contract.signed', () => {
  const nodes = nodeMap(load('pandadoc-esign-v1.json'))

  const ignored = runCode(nodes['Normalize PandaDoc event'], {
    body: [{ event: 'document_state_changed', data: { id: 'pd_1', status: 'document.viewed' } }]
  })

  assert.equal(ignored.length, 0)

  const emitted = runCode(nodes['Normalize PandaDoc event'], {
    body: [
      {
        event: 'document_state_changed',
        data: {
          id: 'pd_123',
          name: 'Acme Retainer SOW',
          status: 'document.completed',
          date_completed: '2026-12-06T10:00:00Z',
          recipients: [{ email: 'ceo@acme.test', has_completed: true }],
          metadata: { mission_control_operation_id: '22222222-2222-4222-8222-222222222222' }
        }
      }
    ]
  })

  assert.equal(emitted.length, 1)
  assertValidBusinessEvent(emitted[0], 'contract.signed')
  assert.ok(emitted[0].summary.includes('Acme Retainer SOW'))
})

test('tally-onboarding-intake-v1 normalizes client assets and goals into onboarding.form_submitted', () => {
  const nodes = nodeMap(load('tally-onboarding-intake-v1.json'))

  assert.equal(nodes['Tally webhook'].parameters.path, 'mission-control-tally-onboarding-v1')

  const [ev] = runCode(nodes['Normalize Tally submission'], {
    body: {
      eventType: 'FORM_RESPONSE',
      createdAt: '2026-12-06T09:15:00Z',
      data: {
        submissionId: 'sub_abc123',
        formId: 'form_xyz',
        formName: 'Client Kickoff Intake',
        fields: [
          { label: 'Company Name', value: 'Acme Corp' },
          { label: 'Primary Email', value: 'ops@acme.test' },
          { label: 'Project Goals', value: 'Automate lead intake and billing' },
          { label: 'Brand Assets Link', value: 'https://drive.google.com/drive/folders/123' }
        ]
      }
    }
  })

  assertValidBusinessEvent(ev, 'onboarding.form_submitted')
  assert.ok(ev.summary.includes('Acme Corp'))
  assert.ok(ev.summary.includes('Automate lead intake'))
})

test('cal-booking-intake-v1 normalizes BOOKING_CREATED into sales.call_booked and ignores PING or cancellations', () => {
  const nodes = nodeMap(load('cal-booking-intake-v1.json'))

  assert.equal(nodes['Cal.com webhook'].parameters.path, 'mission-control-cal-booking-v1')
  assert.ok(nodes['Emit sales.call_booked'].parameters.url.includes('/api/mission-control/events'))
  assert.equal(nodes['Emit sales.call_booked'].parameters.genericAuthType, 'httpBearerAuth')

  const ping = runCode(nodes['Normalize Cal.com booking'], { body: { triggerEvent: 'PING' } })

  assert.equal(ping.length, 0)

  const cancelled = runCode(nodes['Normalize Cal.com booking'], { body: { triggerEvent: 'BOOKING_CANCELLED' } })

  assert.equal(cancelled.length, 0)

  const [ev] = runCode(nodes['Normalize Cal.com booking'], {
    body: {
      triggerEvent: 'BOOKING_CREATED',
      createdAt: '2026-12-06T08:00:00Z',
      payload: {
        uid: 'cal_uid_555',
        title: 'AI Automation Discovery',
        startTime: '2026-12-08T14:00:00Z',
        attendees: [{ name: 'Grace Hopper', email: 'grace@navy.test' }]
      }
    }
  })

  assertValidBusinessEvent(ev, 'sales.call_booked')
  assert.ok(ev.summary.includes('Grace Hopper'))
})

test('fireflies-call-intake-v1 normalizes completed calls into sales.call_completed', () => {
  const nodes = nodeMap(load('fireflies-call-intake-v1.json'))

  assert.equal(nodes['Fireflies webhook'].parameters.path, 'mission-control-fireflies-call-v1')
  assert.equal(nodes['Fireflies webhook'].parameters.authentication, 'headerAuth')
  assert.ok(nodes['Emit sales.call_completed'].parameters.url.includes('/api/mission-control/events'))
  assert.equal(nodes['Emit sales.call_completed'].parameters.genericAuthType, 'httpBearerAuth')

  const ignored = runCode(nodes['Normalize Fireflies transcript'], {
    body: { eventType: 'Meeting started', meetingId: 'ff_1' }
  })

  assert.equal(ignored.length, 0)

  const [ev] = runCode(nodes['Normalize Fireflies transcript'], {
    body: {
      eventType: 'Transcription completed',
      occurredAt: '2026-12-06T16:30:00Z',
      data: {
        id: 'ff_call_789',
        title: 'Acme Discovery Call',
        transcript_url: 'https://app.fireflies.ai/view/ff_call_789',
        meeting_attendees: [
          { displayName: 'Ada Lovelace', email: 'ada@acme.test' },
          { displayName: 'Nash', email: 'nash@agency.test' }
        ],
        summary: {
          overview: 'Prospect wants RevOps automation and PandaDoc SOW.',
          action_items: ['Send proposal', 'Schedule technical deep-dive']
        }
      }
    }
  })

  assertValidBusinessEvent(ev, 'sales.call_completed')
  assert.ok(ev.summary.includes('Acme Discovery Call'))
  assert.ok(ev.summary.includes('Send proposal'))
})

test('support-inbox-intake-v1 normalizes incoming tickets into support.ticket_received', () => {
  const nodes = nodeMap(load('support-inbox-intake-v1.json'))

  assert.equal(nodes['Support inbox webhook'].parameters.path, 'mission-control-support-inbox-v1')
  assert.equal(nodes['Support inbox webhook'].parameters.authentication, 'headerAuth')
  assert.ok(nodes['Emit support.ticket_received'].parameters.url.includes('/api/mission-control/events'))
  assert.equal(nodes['Emit support.ticket_received'].parameters.genericAuthType, 'httpBearerAuth')

  const ping = runCode(nodes['Normalize support ticket'], { body: { type: 'ping' } })

  assert.equal(ping.length, 0)

  const [ev] = runCode(nodes['Normalize support ticket'], {
    body: {
      source: 'email',
      createdAt: '2026-12-06T11:20:00Z',
      ticket: {
        id: 'tkt_404',
        subject: 'Webhook failing with 401 on invoice sync',
        priority: 'high',
        requesterEmail: 'ops@client.test',
        requesterName: 'Taylor',
        description: 'Our QBO sync webhook started returning 401 after key rotation.'
      }
    }
  })

  assertValidBusinessEvent(ev, 'support.ticket_received')
  assert.ok(ev.summary.includes('Webhook failing with 401'))
  assert.ok(ev.summary.includes('high'))
})

test('n8n-error-to-incident-v1 sanitizes secrets and emits incident.workflow_failed', () => {
  const nodes = nodeMap(load('n8n-error-to-incident-v1.json'))

  assert.equal(nodes['Workflow error'].type, 'n8n-nodes-base.errorTrigger')

  const [ev] = runCode(nodes['Sanitize workflow error'], {
    workflow: { id: 'wf_42', name: 'Billing Sync' },
    execution: {
      id: 'exec_9001',
      error: {
        message: '401 Unauthorized: Bearer supersecrettokenvalue12345 api_key=sk_live_abc1234567890\nstack',
        node: { name: 'Create Invoice' }
      }
    }
  })

  assertValidBusinessEvent(ev, 'incident.workflow_failed')
  assert.ok(!ev.summary.includes('supersecrettokenvalue12345'))
  assert.ok(!ev.summary.includes('sk_live_abc1234567890'))
  assert.ok(ev.summary.includes('[REDACTED]'))
})

test('clickup-milestone-to-billing-v1 emits clickup.milestone_completed only on completion', () => {
  const nodes = nodeMap(load('clickup-milestone-to-billing-v1.json'))

  assert.equal(nodes['ClickUp webhook'].parameters.path, 'mission-control-clickup-milestone-v1')

  const inProgress = runCode(nodes['Normalize ClickUp milestone'], {
    body: {
      event: 'taskStatusUpdated',
      task_id: 'cu_task_1',
      history_items: [{ id: 'h1', field: 'status', after: { status: 'in progress', type: 'custom' } }]
    }
  })

  assert.equal(inProgress.length, 0)

  const [ev] = runCode(nodes['Normalize ClickUp milestone'], {
    body: {
      event: 'taskStatusUpdated',
      webhook_id: 'wh_77',
      task_id: 'cu_task_1',
      task: { name: 'Phase 1 Go-Live' },
      history_items: [{ id: 'h2', field: 'status', date: '1765015200000', after: { status: 'complete', type: 'closed' } }]
    }
  })

  assertValidBusinessEvent(ev, 'clickup.milestone_completed')
  assert.ok(ev.summary.includes('Phase 1 Go-Live'))
})
