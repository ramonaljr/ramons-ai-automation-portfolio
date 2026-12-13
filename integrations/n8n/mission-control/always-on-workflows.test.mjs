import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Runs the always-on workflows' Code nodes and expressions against fixtures. No network, no credentials.
const files = ['outbox-dispatcher-v1.json', 'n8n-error-to-incident-v2.json', 'client-email-to-inbox-v1.json']
const env = { MISSION_CONTROL_BASE_URL: 'https://example.invalid', SLACK_CHANNEL_ID: 'C0123456789' }

const raw = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const load = file => JSON.parse(raw(file))
const nodeMap = def => Object.fromEntries(def.nodes.map(n => [n.name, n]))
const wrap = list => list.map(json => ({ json }))
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const claimToken = '33333333-3333-4333-8333-333333333333'

// items: plain json objects, or { json, pairedItem } when the test needs pairing. named: node name -> json list.
function runCode(node, items, named = {}, e = env) {
  const full = items.map(it => (it && it.json !== undefined && Object.keys(it).every(k => k === 'json' || k === 'pairedItem') ? it : { json: it }))
  const lookup = name => ({
    first: () => ({ json: named[name][0] }),
    all: () => wrap(named[name])
  })

  return new Function('$input', '$', '$runIndex', '$env', node.parameters.jsCode)(
    { first: () => full[0], all: () => full },
    lookup,
    0,
    e
  ).map(x => x.json)
}

function evalExpr(expr, json, named = {}, e = env) {
  assert.ok(expr.startsWith('={{') && expr.endsWith('}}'), 'expression form')
  const lookup = name => ({ first: () => ({ json: named[name][0] }) })

  return new Function('$json', '$', '$env', 'return (' + expr.slice(3, -2) + ')')(json, lookup, e)
}

const body = (node, json, named, e) => JSON.parse(evalExpr(node.parameters.jsonBody, json, named, e))

test('always-on workflows are inactive, portable and hold no secrets', () => {
  for (const file of files) {
    const text = raw(file)
    const def = JSON.parse(text)

    assert.equal(def.active, false, `${file} must be imported inactive`)
    assert.deepEqual(def.settings, {
      executionOrder: 'v1',
      saveDataErrorExecution: 'all',
      saveDataSuccessExecution: 'none',
      saveManualExecutions: false,
      saveExecutionProgress: false
    })
    assert.ok(!/ramonvallejera\.com/i.test(text), `${file} must not hard-code the personal domain`)
    assert.ok(!/\b(sk_(live|test)_[A-Za-z0-9]{10,}|xox[baprs]-[A-Za-z0-9-]{10,}|ghp_[A-Za-z0-9]{10,})\b/.test(text))
    assert.ok(!/Bearer\s+[A-Za-z0-9._-]{16,}/i.test(text), `${file} must not hold a bearer token`)
    assert.ok(!/\b[a-f0-9]{64}\b/i.test(text), `${file} must not hold a 64-character intake key`)
    assert.ok(!/p_credential|sendHeaders/.test(text), `${file} sends keys only through n8n credentials`)

    const names = new Set(def.nodes.map(n => n.name))

    assert.equal(names.size, def.nodes.length, `${file} node names are unique`)
    for (const [from, out] of Object.entries(def.connections)) {
      assert.ok(names.has(from), `${file} connection from unknown node ${from}`)
      for (const branch of out.main) for (const c of branch) assert.ok(names.has(c.node), `${file} unknown node ${c.node}`)
    }

    for (const node of def.nodes) {
      assert.equal(/\b(?:b|p|payload|evt|body)\.ownerBaseUrl\b/.test(node.parameters?.jsCode ?? ''), false)
      if (node.type === 'n8n-nodes-base.httpRequest') {
        assert.equal(node.parameters.options.redirect.redirect.followRedirects, false, `${file} ${node.name} redirects`)
      }
      for (const cred of Object.values(node.credentials ?? {})) {
        assert.ok(String(cred.id).startsWith('CONFIGURE_'), `${file} ${node.name} credential id must be a placeholder`)
      }
    }
  }
})

test('outbox dispatcher: every 5 minutes, claims urgent before digest with the outbox bearer key', () => {
  const def = load('outbox-dispatcher-v1.json')
  const nodes = nodeMap(def)
  const slackAlerts = nodeMap(load('slack-executive-alerts-v1.json'))

  assert.equal(def.name, 'Mission Control · Outbox dispatcher v1')
  assert.equal(nodes['Every 5 minutes'].type, 'n8n-nodes-base.scheduleTrigger')
  assert.deepEqual(nodes['Every 5 minutes'].parameters.rule.interval, [{ field: 'minutes', minutesInterval: 5 }])
  assert.deepEqual(def.connections['Dispatcher settings'].main[0].map(c => c.node), ['Claim urgent', 'Claim digest'])
  // Execution order v1 runs the upper branch to the end first.
  assert.ok(nodes['Claim urgent'].position[1] < nodes['Claim digest'].position[1])

  const settings = runCode(nodes['Dispatcher settings'], [{}])[0]

  assert.equal(settings.dispatchUrl, 'https://example.invalid/api/mission-control/outbox/dispatch')
  assert.equal(settings.channel, 'C0123456789')
  assert.throws(() => runCode(nodes['Dispatcher settings'], [{}], {}, {}), /base URL/)
  assert.throws(
    () => runCode(nodes['Dispatcher settings'], [{}], {}, { MISSION_CONTROL_BASE_URL: 'http://evil.test' }),
    /base URL/
  )
  assert.throws(
    () => runCode(nodes['Dispatcher settings'], [{}], {}, { MISSION_CONTROL_BASE_URL: 'https://a.test', SLACK_CHANNEL_ID: 'x y' }),
    /Slack channel/
  )
  assert.ok(raw('outbox-dispatcher-v1.json').includes('CONFIGURE_MISSION_CONTROL_BASE_URL'))

  for (const [name, mode] of [
    ['Claim urgent', 'urgent'],
    ['Claim digest', 'digest']
  ]) {
    const n = nodes[name]

    assert.equal(n.parameters.method, 'POST')
    assert.equal(evalExpr(n.parameters.url, settings), settings.dispatchUrl)
    assert.equal(n.parameters.genericAuthType, 'httpBearerAuth')
    assert.equal(n.credentials.httpBearerAuth.id, 'CONFIGURE_MISSION_CONTROL_OUTBOX_BEARER_CREDENTIAL_ID')
    assert.deepEqual(body(n, settings), { action: 'claim', mode })
  }

  for (const name of ['Post urgent to Slack', 'Post digest to Slack']) {
    const n = nodes[name]

    assert.equal(n.parameters.url, 'https://slack.com/api/chat.postMessage')
    assert.deepEqual(n.credentials, slackAlerts['Post Slack message'].credentials)
    assert.equal(n.parameters.nodeCredentialType, 'slackApi')
  }

  for (const name of ['Mark urgent', 'Mark digest']) {
    assert.equal(evalExpr(nodes[name].parameters.url, {}, { 'Dispatcher settings': [settings] }), settings.dispatchUrl)
    assert.equal(nodes[name].credentials.httpBearerAuth.id, 'CONFIGURE_MISSION_CONTROL_OUTBOX_BEARER_CREDENTIAL_ID')
  }
})

test('outbox dispatcher: every Slack error path leads to a mark, never a silent drop', () => {
  const def = load('outbox-dispatcher-v1.json')
  const nodes = nodeMap(def)
  const next = name => def.connections[name]?.main[0]?.map(c => c.node) ?? []

  for (const [post, sort, mark] of [
    ['Post urgent to Slack', 'Sort urgent results', 'Mark urgent'],
    ['Post digest to Slack', 'Sort digest result', 'Mark digest']
  ]) {
    // The Slack node continues on error, so a failed post reaches the sorter, which marks it failed.
    assert.equal(nodes[post].onError, 'continueRegularOutput')
    assert.equal(nodes[post].alwaysOutputData, true)
    assert.deepEqual(next(post), [sort])
    assert.deepEqual(next(sort), [mark])
    assert.deepEqual(next(mark), [])
    assert.equal(def.connections[post].main.length, 1, `${post} has a single output that carries errors too`)
  }

  // Claims and marks stop the run loudly (Error workflow) instead of continuing: nothing is claimed or lost then.
  for (const name of ['Claim urgent', 'Claim digest', 'Mark urgent', 'Mark digest']) assert.equal(nodes[name].onError, undefined)
})

test('outbox dispatcher: urgent items post one by one and are marked sent or failed with a short error', () => {
  const nodes = nodeMap(load('outbox-dispatcher-v1.json'))
  const settings = runCode(nodes['Dispatcher settings'], [{}])[0]
  const named = { 'Dispatcher settings': [settings] }
  const claim = {
    claimToken,
    mode: 'urgent',
    items: [
      { id: uuid(1), priority: 'urgent', title: 'Billing sync failed', body: 'Error at <!channel> & retry', missionId: null },
      { id: uuid(2), priority: 'urgent', title: 'Lead question\nexpires today', body: '', missionId: uuid(9) },
      { id: uuid(3), priority: 'urgent', title: '', body: 'line one\n\n\n\nline two' },
      { id: 'not-a-uuid', title: 'ignored' }
    ]
  }

  const posts = runCode(nodes['Split urgent items'], [claim], named)

  assert.equal(posts.length, 3)
  assert.deepEqual(
    posts.map(p => p.id),
    [uuid(1), uuid(2), uuid(3)]
  )
  for (const p of posts) {
    assert.equal(p.claimToken, claimToken)
    assert.equal(p.channel, 'C0123456789')
    assert.ok(p.text.endsWith('<https://example.invalid/dashboards/mission-control|Open Mission Control>'))
  }
  assert.ok(posts[0].text.includes('*Billing sync failed*'))
  assert.ok(posts[0].text.includes('&lt;!channel&gt; &amp; retry'), 'agent text is escaped for Slack')
  assert.ok(!posts[0].text.includes('<!channel>'))
  assert.ok(posts[1].text.includes('*Lead question expires today*'))
  assert.ok(posts[2].text.includes('Mission Control update'))
  assert.ok(posts[2].text.includes('line one\n\nline two'))

  const postBody = body(nodes['Post urgent to Slack'], posts[0])

  assert.deepEqual(Object.keys(postBody).sort(), ['channel', 'text', 'unfurl_links', 'unfurl_media'])

  // Slack answers: ok, an ok:false answer, and a network error the node passed on (continue on error).
  const answers = [
    { json: { ok: true, ts: '1765000000.000100', channel: 'C0123456789' }, pairedItem: { item: 0 } },
    { json: { ok: false, error: 'channel_not_found' }, pairedItem: { item: 1 } },
    { json: { error: { message: 'ECONNRESET token=abcdef123456' } }, pairedItem: { item: 2 } }
  ]
  const marks = runCode(nodes['Sort urgent results'], answers, { 'Split urgent items': posts })

  assert.deepEqual(marks[0], { claimToken, ids: [uuid(1)], status: 'sent' })
  assert.equal(marks[1].status, 'failed')
  assert.deepEqual(marks[1].ids, [uuid(2), uuid(3)])
  assert.ok(marks[1].error.includes('channel_not_found'))
  assert.ok(marks[1].error.includes('ECONNRESET'))
  assert.ok(!marks[1].error.includes('abcdef123456'), 'errors are redacted')
  assert.ok(marks[1].error.length <= 200)

  assert.deepEqual(body(nodes['Mark urgent'], marks[0], named), {
    action: 'mark',
    claimToken,
    ids: [uuid(1)],
    status: 'sent'
  })
  assert.deepEqual(body(nodes['Mark urgent'], marks[1], named), {
    action: 'mark',
    claimToken,
    ids: [uuid(2), uuid(3)],
    status: 'failed',
    error: marks[1].error
  })

  // Answers out of order still pair by item; a missing answer is a failure, not a drop.
  const shuffled = runCode(
    nodes['Sort urgent results'],
    [{ json: { ok: true, ts: '1.2' }, pairedItem: { item: 2 } }],
    { 'Split urgent items': posts }
  )

  assert.deepEqual(shuffled[0].ids, [uuid(3)])
  assert.deepEqual(shuffled[1].ids, [uuid(1), uuid(2)])
  assert.equal(shuffled[1].error, 'No answer from Slack')

  // An empty item (the node had no output) still marks everything failed.
  const empty = runCode(nodes['Sort urgent results'], [{}], { 'Split urgent items': posts })

  assert.equal(empty.length, 1)
  assert.equal(empty[0].status, 'failed')
  assert.equal(empty[0].ids.length, 3)
})

test('outbox dispatcher: an empty claim ends quietly and an unreadable claim stops the run', () => {
  const nodes = nodeMap(load('outbox-dispatcher-v1.json'))
  const named = { 'Dispatcher settings': [runCode(nodes['Dispatcher settings'], [{}])[0]] }

  assert.deepEqual(runCode(nodes['Split urgent items'], [{ claimToken, mode: 'urgent', items: [] }], named), [])
  assert.deepEqual(runCode(nodes['Build digest'], [{ claimToken, mode: 'digest', items: [] }], named), [])
  // What the live route answers when nothing is queued.
  assert.deepEqual(runCode(nodes['Split urgent items'], [{ claimToken: null, mode: 'urgent', items: [] }], named), [])
  assert.deepEqual(runCode(nodes['Build digest'], [{ claimToken: null, mode: 'digest', items: [] }], named), [])
  assert.throws(() => runCode(nodes['Split urgent items'], [{ error: 'Invalid intake credential.' }], named), /not readable/)
  assert.throws(() => runCode(nodes['Build digest'], [{ claimToken: 'x', items: [] }], named), /not readable/)
})

test('outbox dispatcher: the digest is one message with at most 40 bullets and "+N more"', () => {
  const nodes = nodeMap(load('outbox-dispatcher-v1.json'))
  const named = { 'Dispatcher settings': [runCode(nodes['Dispatcher settings'], [{}])[0]] }
  const items = Array.from({ length: 45 }, (_, i) => ({
    id: uuid(i + 1),
    priority: i % 2 ? 'normal' : 'held',
    title: `Update ${i + 1} <b>`,
    body: 'never in the digest bullets'
  }))

  const out = runCode(nodes['Build digest'], [{ claimToken, mode: 'digest', items }], named)

  assert.equal(out.length, 1, 'one Slack message')
  const lines = out[0].text.split('\n')

  assert.equal(lines[0], '*Mission Control digest: 45 updates*')
  assert.equal(lines.filter(l => l.startsWith('• ')).length, 40)
  assert.ok(lines.includes('+5 more in Mission Control'))
  assert.ok(out[0].text.includes('• Update 1 &lt;b&gt;'))
  assert.ok(!out[0].text.includes('Update 41 '))
  assert.ok(!out[0].text.includes('never in the digest'))
  assert.equal(out[0].ids.length, 45, 'every claimed item is marked with the digest')

  const sent = runCode(nodes['Sort digest result'], [{ json: { ok: true, ts: '1.1' }, pairedItem: { item: 0 } }], {
    'Build digest': out
  })

  assert.deepEqual(sent, [{ claimToken, ids: out[0].ids, status: 'sent' }])
  assert.deepEqual(body(nodes['Mark digest'], sent[0], named), {
    action: 'mark',
    claimToken,
    ids: out[0].ids,
    status: 'sent'
  })

  const failed = runCode(nodes['Sort digest result'], [{ json: { ok: false, error: 'ratelimited' } }], {
    'Build digest': out
  })

  assert.equal(failed.length, 1)
  assert.equal(failed[0].status, 'failed')
  assert.equal(failed[0].ids.length, 45)
  assert.equal(failed[0].error, 'Slack: ratelimited')

  const one = runCode(nodes['Build digest'], [{ claimToken, items: [items[0]] }], named)[0]

  assert.ok(one.text.startsWith('*Mission Control digest: 1 update*'))
  assert.ok(!one.text.includes('more in Mission Control'))
})

test('error to incident v2 sends a redacted n8n.failed event to the inbox; v1 is unchanged', () => {
  const nodes = nodeMap(load('n8n-error-to-incident-v2.json'))
  const v1 = nodeMap(load('n8n-error-to-incident-v1.json'))

  assert.equal(nodes['Workflow error'].type, 'n8n-nodes-base.errorTrigger')
  assert.ok(v1['Emit incident.workflow_failed'].parameters.url.endsWith("'/api/mission-control/events' }}"))
  assert.ok(v1['Sanitize workflow error'].parameters.jsCode.includes("type: 'incident.workflow_failed'"))

  const [ev] = runCode(nodes['Build inbox event'], [
    {
      workflow: { id: 'wf_42', name: 'Billing Sync' },
      execution: {
        id: '9001',
        error: {
          message: '401 Unauthorized: Bearer supersecrettokenvalue12345 api_key=sk_live_abc1234567890\nstack',
          node: { name: 'Create Invoice' }
        }
      }
    }
  ])

  assert.deepEqual(Object.keys(ev).sort(), ['eventId', 'kind', 'occurredAt', 'payload', 'summary'])
  assert.equal(ev.kind, 'n8n.failed')
  assert.equal(ev.eventId, 'n8n-exec:9001')
  assert.match(ev.eventId, /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,199}$/)
  assert.ok(ev.occurredAt.endsWith('Z') && !Number.isNaN(Date.parse(ev.occurredAt)))
  assert.deepEqual(ev.payload, {
    workflowId: 'wf_42',
    executionId: '9001',
    workflowName: 'Billing Sync',
    node: 'Create Invoice'
  })
  for (const value of Object.values(ev.payload)) assert.ok(typeof value === 'string' && value.length <= 300)
  assert.ok(ev.summary.length >= 1 && ev.summary.length <= 1200)
  assert.ok(!/[\u0000-\u001f]/.test(ev.summary))
  assert.ok(!ev.summary.includes('supersecrettokenvalue12345'))
  assert.ok(!ev.summary.includes('sk_live_abc1234567890'))
  assert.ok(ev.summary.includes('[REDACTED]'))

  const [bare] = runCode(nodes['Build inbox event'], [{ workflow: { id: '%%%' }, execution: {} }])

  assert.equal(bare.payload.workflowId, 'unknown_wf')
  assert.match(bare.eventId, /^n8n-exec:exec_\d+$/)
  assert.equal(bare.payload.node, undefined)

  const send = nodes['Send n8n.failed to inbox']

  assert.equal(evalExpr(send.parameters.url, ev), 'https://example.invalid/api/mission-control/inbox')
  assert.equal(send.parameters.genericAuthType, 'httpBearerAuth')
  assert.deepEqual(body(send, ev), ev)
})

test('client email to inbox sends sender and subject only, never the body', () => {
  const def = load('client-email-to-inbox-v1.json')
  const nodes = nodeMap(def)
  const trigger = nodes['Gmail client label']

  assert.equal(trigger.type, 'n8n-nodes-base.gmailTrigger')
  assert.match(trigger.parameters.filters.q, /\blabel:Clients\b/)
  assert.equal(trigger.credentials.gmailOAuth2.id, 'CONFIGURE_GMAIL_CREDENTIAL_ID')

  const send = nodes['Send client_email.received to inbox']

  assert.equal(send.credentials.httpBearerAuth.id, 'CONFIGURE_MISSION_CONTROL_SUPPORT_INTAKE_BEARER_CREDENTIAL_ID')
  assert.ok(!/snippet|html|textPlain|\.text\b|body/i.test(send.parameters.jsonBody.replace('JSON.stringify', '')))

  const secret = 'PRIVATE-BODY-CONTENT'
  const events = runCode(nodes['Build inbox event'], [
    {
      id: '18c1a2b3c4d5e6f7',
      threadId: '18c1a2b3c4d5e000',
      internalDate: '1765000000000',
      snippet: secret,
      From: 'Jane Doe <jane@acme.test>',
      Subject: 'Invoice question\r\nfor December',
      text: secret,
      html: `<p>${secret}</p>`,
      textAsHtml: secret,
      payload: { body: { data: secret }, headers: [{ name: 'X-Secret', value: secret }] }
    },
    {
      id: 'msg2',
      threadId: 'thr2',
      from: { text: 'ops@client.test' },
      subject: 'x'.repeat(2000),
      date: 'not a date'
    }
  ])

  assert.equal(events.length, 2)
  assert.ok(!JSON.stringify(events).includes(secret), 'the body never leaves n8n')

  const [first, second] = events

  assert.deepEqual(Object.keys(first).sort(), ['eventId', 'kind', 'occurredAt', 'payload', 'summary'])
  assert.equal(first.kind, 'client_email.received')
  assert.equal(first.eventId, 'gmail:18c1a2b3c4d5e6f7')
  assert.equal(first.occurredAt, new Date(1765000000000).toISOString())
  assert.equal(first.summary, 'Email from Jane Doe <jane@acme.test>: Invoice question for December')
  assert.deepEqual(first.payload, {
    messageId: '18c1a2b3c4d5e6f7',
    threadId: '18c1a2b3c4d5e000',
    from: 'Jane Doe <jane@acme.test>',
    subject: 'Invoice question for December'
  })

  assert.equal(second.summary.length, 1200)
  assert.ok(second.summary.startsWith('Email from ops@client.test: xxx'))
  assert.equal(second.payload.subject.length, 300)
  assert.ok(!Number.isNaN(Date.parse(second.occurredAt)))

  assert.deepEqual(body(send, { ...first, extra: secret }), first, 'only the five event fields are sent')
  assert.equal(evalExpr(send.parameters.url, first), 'https://example.invalid/api/mission-control/inbox')

  assert.throws(() => runCode(nodes['Build inbox event'], [{ id: 'm1', From: 'a' }]), /thread id/)
})
