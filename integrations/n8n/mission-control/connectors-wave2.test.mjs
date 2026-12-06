import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const wave2Files = [
  'pandadoc-esign-v1.json',
  'tally-onboarding-intake-v1.json',
  'cal-booking-intake-v1.json',
  'n8n-error-to-incident-v1.json',
  'clickup-milestone-to-billing-v1.json'
]

const load = file => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'))
const nodeMap = def => Object.fromEntries(def.nodes.map(n => [n.name, n]))
const runCode = (node, input, context = {}) => {
  const get = key => ({
    first: () => ({ json: context[key] }),
    all: () => [{ json: context[key] }]
  })
  return new Function('$input', '$', '$runIndex', node.parameters.jsCode)(
    { first: () => ({ json: input }) },
    get,
    0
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

test('pandadoc-esign-v1 validates outbound contract_send, authorizes, and returns verified receipt', () => {
  const def = load('pandadoc-esign-v1.json')
  const nodes = nodeMap(def)
  const opId = '22222222-2222-4222-8222-222222222222'

  assert.equal(nodes['Mission action'].parameters.path, 'mission-control-pandadoc-esign-v1')
  assert.equal(nodes['Mission action'].parameters.authentication, 'headerAuth')
  assert.equal(nodes['Mission action'].parameters.responseMode, 'responseNode')
  assert.ok(nodes['Authorize action'].parameters.url.includes('/api/mission-control/actions/authorize'))
  assert.ok(nodes['Emit contract.signed'].parameters.url.includes('/api/mission-control/events'))
  assert.equal(nodes['Emit contract.signed'].parameters.genericAuthType, 'httpBearerAuth')

  assert.throws(
    () =>
      runCode(nodes['Validate action'], {
        body: { operationId: opId, claimToken: opId, actionType: 'email_draft', title: 'SOW', payload: {} }
      }),
    /actionType/
  )
  assert.throws(
    () =>
      runCode(nodes['Validate action'], {
        body: { operationId: opId, claimToken: opId, actionType: 'contract_send', title: 'SOW', payload: {} }
      }),
    /signerEmail/
  )
  assert.throws(() => runCode(nodes['Require claim'], { allowed: false }), /denied/)

  const validated = runCode(nodes['Validate action'], {
    body: {
      operationId: opId,
      claimToken: opId,
      actionType: 'contract_send',
      title: 'Acme Retainer SOW',
      payload: { signerEmail: 'ceo@acme.test', signerName: 'Ada Lovelace', templateId: 'tpl-123' }
    }
  })[0]

  assert.equal(validated.actionType, 'contract_send')
  assert.equal(validated.firstName, 'Ada')
  assert.equal(validated.lastName, 'Lovelace')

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

test('cal-booking-intake-v1 normalizes bookings into crm.lead_received and ignores PING', () => {
  const nodes = nodeMap(load('cal-booking-intake-v1.json'))
  assert.equal(nodes['Cal.com webhook'].parameters.path, 'mission-control-cal-booking-v1')

  const ping = runCode(nodes['Normalize Cal.com booking'], { body: { triggerEvent: 'PING' } })
  assert.equal(ping.length, 0)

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

  assertValidBusinessEvent(ev, 'crm.lead_received')
  assert.ok(ev.summary.includes('Grace Hopper'))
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
