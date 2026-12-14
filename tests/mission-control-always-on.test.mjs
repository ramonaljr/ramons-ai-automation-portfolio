import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function load(file, stubs = {}) {
  const source = readFileSync(new URL(`../src/lib/mission-control/${file}`, import.meta.url), 'utf8')

  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })

  const exports = {}

  new Function('exports', 'require', outputText)(exports, id => stubs[id] ?? require(id))

  return exports
}

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const engine = load('engine.ts')
const always = load('always-on.ts', { './engine': engine })

const ID = '0b7c5a52-6f0e-4c3a-9a51-2a9f3e0d1c11'
const ID2 = '5f1c2d3e-4a5b-4c6d-8e7f-901234567890'

const event = (kind, payload, over = {}) => ({
  kind,
  eventId: 'n8n-exec:123',
  occurredAt: '2026-12-13T08:00:00Z',
  summary: 'Something happened',
  payload,
  ...over
})

test('inbox intake events: each kind needs its own payload', () => {
  const schema = always.inboxEventSchema

  assert.equal(schema.safeParse(event('n8n.failed', { workflowId: 'wf-1', executionId: '123' })).success, true)
  assert.equal(schema.safeParse(event('n8n.failed', { executionId: '123' })).success, false)
  assert.equal(schema.safeParse(event('lead.received', { email: 'a@example.com' })).success, true)
  assert.equal(schema.safeParse(event('lead.received', { company: 'Acme' })).success, false)
  assert.equal(schema.safeParse(event('client_email.received', { messageId: 'm1', threadId: 't1' })).success, true)
  assert.equal(schema.safeParse(event('client_email.received', { messageId: 'm1' })).success, false)
})

test('inbox intake events refuse hub kinds, extra fields, odd ids and control characters', () => {
  const schema = always.inboxEventSchema
  const good = event('n8n.failed', { workflowId: 'wf-1' })

  assert.equal(schema.safeParse(good).success, true)
  assert.equal(schema.safeParse({ ...good, kind: 'hub.question' }).success, false)
  assert.equal(schema.safeParse({ ...good, kind: 'owner.answer' }).success, false)
  assert.equal(schema.safeParse({ ...good, owner: ID }).success, false)
  assert.equal(schema.safeParse({ ...good, payload: { workflowId: 'wf-1', body: 'x' } }).success, false)
  assert.equal(schema.safeParse({ ...good, payload: { workflowId: 'x'.repeat(301) } }).success, false)
  assert.equal(schema.safeParse({ ...good, payload: { workflowId: 'a\u0000b' } }).success, false)
  assert.equal(schema.safeParse({ ...good, eventId: '../etc/passwd' }).success, false)
  assert.equal(schema.safeParse({ ...good, summary: '' }).success, false)
  assert.equal(schema.safeParse({ ...good, summary: 'x'.repeat(1201) }).success, false)
  assert.equal(schema.safeParse({ ...good, summary: 'a\u0007b' }).success, false)
  assert.equal(schema.safeParse({ ...good, occurredAt: 'yesterday' }).success, false)
})

test('empty optional payload values are left out before the event reaches the database', () => {
  const parsed = always.inboxEventSchema.parse(event('n8n.failed', { workflowId: 'wf-1', node: '', executionId: '9' }))

  assert.deepEqual(always.inboxEventForRpc(parsed).payload, { workflowId: 'wf-1', executionId: '9' })
  assert.equal(always.inboxEventForRpc(parsed).kind, 'n8n.failed')
})

test('Ask Hermes takes an optional answer or plan mode', () => {
  const schema = always.hubCommandSchema

  assert.equal(schema.safeParse({ action: 'ask', prompt: 'How are leads?' }).success, true)
  assert.equal(schema.safeParse({ action: 'ask', prompt: 'How are leads?', mode: 'answer' }).success, true)
  assert.equal(schema.safeParse({ action: 'ask', prompt: 'Plan the launch', mode: 'plan' }).success, true)
  assert.equal(schema.safeParse({ action: 'ask', prompt: 'Hi', mode: 'run_everything' }).success, false)
  assert.equal(schema.safeParse({ action: 'ask', prompt: '   ' }).success, false)
  assert.equal(schema.safeParse({ action: 'ask', prompt: 'x'.repeat(3001) }).success, false)
  assert.equal(schema.safeParse({ action: 'stop', runId: ID }).success, true)
  assert.equal(schema.safeParse({ action: 'stop', runId: 'nope' }).success, false)
})

test('direct answers count as Hub runs; other missions do not', () => {
  assert.equal(engine.isHubRun({ sourceContext: null, template: 'direct_answer' }), true)
  assert.equal(engine.isHubRun({ sourceContext: engine.hubSource(ID), template: 'custom_mission' }), true)
  assert.equal(engine.isHubRun({ sourceContext: null, template: 'custom_mission' }), false)
  assert.equal(engine.isHubRun({ sourceContext: 'AI Console · Target: All Agents' }), false)
})

test('owner commands are strict', () => {
  assert.equal(always.inboxRetrySchema.safeParse({ id: ID }).success, true)
  assert.equal(always.inboxRetrySchema.safeParse({ action: 'retry', id: ID }).success, true)
  assert.equal(always.inboxRetrySchema.safeParse({ action: 'retry_all' }).success, false)
  assert.equal(always.inboxRetrySchema.safeParse({ id: "1' or '1'='1" }).success, false)

  assert.equal(always.timersCommandSchema.safeParse({ action: 'cancel', id: ID }).success, true)
  assert.equal(always.timersCommandSchema.safeParse({ action: 'fire', id: ID }).success, false)

  const answer = { action: 'answer', requestId: ID, answer: 'Yes, send it on Monday.\nThanks' }

  assert.equal(always.waitingCommandSchema.safeParse(answer).success, true)
  assert.equal(always.waitingCommandSchema.safeParse({ ...answer, answer: ' ' }).success, false)
  assert.equal(always.waitingCommandSchema.safeParse({ ...answer, answer: 'x'.repeat(1001) }).success, false)
  assert.equal(always.waitingCommandSchema.safeParse({ ...answer, owner: ID }).success, false)
})

test('rule commands: add, update, delete and move only', () => {
  const schema = always.ruleCommandSchema

  assert.equal(schema.safeParse({ action: 'add', content: 'Never email clients on Sundays.' }).success, true)
  assert.equal(schema.safeParse({ action: 'add', content: 'x'.repeat(501) }).success, false)
  assert.equal(schema.safeParse({ action: 'update', id: ID, enabled: false }).success, true)
  assert.equal(schema.safeParse({ action: 'update', id: ID, content: 'Shorter rule' }).success, true)
  assert.equal(schema.safeParse({ action: 'update', id: ID }).success, false)
  assert.equal(schema.safeParse({ action: 'delete', id: ID }).success, true)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: 1 }).success, true)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: 2 }).success, true)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: 50 }).success, true)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: 0 }).success, false)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: 51 }).success, false)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: -1 }).success, false)
  assert.equal(schema.safeParse({ action: 'move', id: ID, position: 1.5 }).success, false)
  assert.equal(schema.safeParse({ action: 'drop_all' }).success, false)
})

test('outbox owner commands: mute for up to a day, cancel one item', () => {
  const schema = always.outboxCommandSchema

  assert.equal(schema.safeParse({ action: 'mute', minutes: 120 }).success, true)
  assert.equal(schema.safeParse({ action: 'mute', minutes: 0 }).success, true)
  assert.equal(schema.safeParse({ action: 'mute', minutes: 1441 }).success, false)
  assert.equal(schema.safeParse({ action: 'cancel', id: ID }).success, true)
  assert.equal(schema.safeParse({ action: 'send', id: ID }).success, false)
})

test('outbox dispatcher commands: claim a mode, mark up to 100 ids', () => {
  const schema = always.outboxDispatchSchema

  assert.equal(schema.safeParse({ action: 'claim', mode: 'urgent' }).success, true)
  assert.equal(schema.safeParse({ action: 'claim', mode: 'digest' }).success, true)
  assert.equal(schema.safeParse({ action: 'claim', mode: 'everything' }).success, false)

  const mark = { action: 'mark', claimToken: ID, ids: [ID2], status: 'sent' }

  assert.equal(schema.safeParse(mark).success, true)
  assert.equal(schema.safeParse({ ...mark, status: 'failed', error: 'Slack said no' }).success, true)
  assert.equal(schema.safeParse({ ...mark, ids: [] }).success, false)
  assert.equal(schema.safeParse({ ...mark, ids: Array.from({ length: 100 }, () => ID2) }).success, true)
  assert.equal(schema.safeParse({ ...mark, ids: Array.from({ length: 101 }, () => ID2) }).success, false)
  assert.equal(schema.safeParse({ ...mark, ids: ['not-a-uuid'] }).success, false)
  assert.equal(schema.safeParse({ ...mark, status: 'held' }).success, false)
  assert.equal(schema.safeParse({ ...mark, owner: ID }).success, false)

  assert.deepEqual(always.uniqueIds([ID2, ID2.toUpperCase(), ID]), [ID2, ID])
})

test('settings: any subset, times as HH:MM, a real time zone, numbers in range', () => {
  const schema = always.alwaysOnSettingsSchema

  assert.equal(schema.safeParse({ inboxEnabled: true }).success, true)
  assert.equal(schema.safeParse({ digestTime: '20:30', timezone: 'Asia/Manila' }).success, true)
  assert.equal(schema.safeParse({ quietStart: '22:00', quietEnd: '07:00' }).success, true)
  assert.equal(schema.safeParse({ quietStart: null, quietEnd: null }).success, true)
  assert.equal(schema.safeParse({ quietStart: '22:00' }).success, false)
  assert.equal(schema.safeParse({ quietEnd: '07:00' }).success, false)
  assert.equal(schema.safeParse({ quietStart: '22:00', quietEnd: null }).success, false)
  assert.equal(schema.safeParse({ quietStart: null, quietEnd: '07:00' }).success, false)
  assert.equal(schema.safeParse({ mutedUntil: null }).success, true)
  assert.equal(schema.safeParse({}).success, false)
  assert.equal(schema.safeParse({ digestTime: '24:00' }).success, false)
  assert.equal(schema.safeParse({ digestTime: '8:30' }).success, false)
  assert.equal(schema.safeParse({ timezone: 'Mars/Olympus' }).success, false)
  assert.equal(schema.safeParse({ timezone: '../../etc' }).success, false)
  assert.equal(schema.safeParse({ hubBatchSeconds: 301 }).success, false)
  assert.equal(schema.safeParse({ emailBatchSeconds: 900 }).success, true)
  assert.equal(schema.safeParse({ dedupHours: 0 }).success, false)
  assert.equal(schema.safeParse({ urgentDailyCap: 51 }).success, false)
  assert.equal(schema.safeParse({ lastDigestOn: '2026-12-13' }).success, false)

  assert.equal(always.isTimeZone('Asia/Manila'), true)
  assert.equal(always.isTimeZone('UTC'), true)
  assert.equal(always.isTimeZone('Nowhere/Land'), false)
})

test('a missing database function reads as "not switched on yet"', () => {
  const text = { unavailable: 'The inbox is unavailable.' }

  assert.equal(always.isMissingRpc({ code: 'PGRST202' }), true)
  assert.equal(always.isMissingRpc({ code: '42883' }), true)
  assert.equal(always.isMissingRpc({ code: '22023' }), false)
  assert.equal(always.isMissingRpc(null), false)

  assert.deepEqual(always.ownerRpcFailure({ code: 'PGRST202' }, text), {
    status: 503,
    error: always.ALWAYS_ON_UNAVAILABLE
  })
  assert.equal(always.ownerRpcFailure({ code: '28000' }, text).status, 401)
  assert.equal(always.ownerRpcFailure({ code: '42501' }, text).status, 403)
  assert.equal(always.ownerRpcFailure({ code: '22023' }, text).status, 400)
  assert.equal(always.ownerRpcFailure({ code: 'P0002' }, text).status, 404)
  assert.equal(always.ownerRpcFailure({ code: 'MC409' }, text).status, 409)
  assert.deepEqual(always.ownerRpcFailure({ code: 'XX000' }, text), { status: 503, error: text.unavailable })
})

test('JSON bodies over the cap or malformed are refused', () => {
  assert.deepEqual(always.parseJsonBody('{"a":1}', 100), { ok: true, value: { a: 1 } })
  assert.deepEqual(always.parseJsonBody('{"a":', 100), { ok: false, status: 400 })
  assert.deepEqual(always.parseJsonBody(`"${'x'.repeat(200)}"`, 100), { ok: false, status: 413 })
})

// Static checks: the two bearer doors only write to the database. Neither starts a run or reaches a model.
test('the bearer routes call only their intake functions and never a model', () => {
  const inbox = read('src/app/api/mission-control/inbox/route.ts')
  const dispatch = read('src/app/api/mission-control/outbox/dispatch/route.ts')

  assert.match(inbox, /rpc\('mc_inbox_ingest'/)
  assert.match(inbox, /Bearer \(\[a-f0-9\]\{64\}\)/)
  assert.match(inbox, /INBOX_EVENT_MAX_BYTES/)
  assert.match(inbox, /eventIsFresh/)
  assert.match(dispatch, /rpc\('mc_outbox_claim'/)
  assert.match(dispatch, /rpc\('mc_outbox_mark'/)
  assert.match(dispatch, /Bearer \(\[a-f0-9\]\{64\}\)/)

  for (const source of [inbox, dispatch]) {
    assert.doesNotMatch(source, /openai|anthropic|@ai-sdk|generateText|completions|fetch\(/i)
    assert.doesNotMatch(source, /hermes-engine|startRun|mc_mission_apply/)
    assert.match(source, /export const runtime = 'nodejs'/)
  }
})

test('the owner routes sign the owner in and call their contract functions', () => {
  const routes = {
    'src/app/api/mission-control/timers/route.ts': ['mc_timers_snapshot', 'mc_timer_cancel'],
    'src/app/api/mission-control/waiting/route.ts': ['mc_waiting_on_you', 'mc_owner_answer'],
    'src/app/api/mission-control/memory-layers/route.ts': ['mc_memory_layers', 'mc_owner_rule_apply'],
    'src/app/api/mission-control/outbox/route.ts': ['mc_outbox_snapshot', 'mc_outbox_mute', 'mc_outbox_cancel'],
    'src/app/api/mission-control/always-on/route.ts': ['mc_always_on_settings', 'mc_always_on_settings_save'],
    'src/app/api/client-desk/lead-states/route.ts': ['mc_lead_states']
  }

  for (const [path, functions] of Object.entries(routes)) {
    const source = read(path)

    assert.match(source, /getMissionOwner\(request\)/, path)
    assert.match(source, /export const dynamic = 'force-dynamic'/, path)
    for (const name of functions) assert.ok(source.includes(`rpc('${name}'`), `${path} calls ${name}`)
  }

  const inbox = read('src/app/api/mission-control/inbox/route.ts')
  const shared = read('src/lib/mission-control/always-on-routes.ts')

  assert.match(inbox, /rpc\('mc_inbox_snapshot'/)
  assert.match(shared, /getMissionOwner\(request\)/)
  assert.match(shared, /rpc\('mc_inbox_retry'/)
})

test('Ask Hermes queues through the inbox only when the switch is on', () => {
  const route = read('src/app/api/mission-control/hub/route.ts')
  const adapter = read('src/lib/mission-control/hermes-engine.ts')

  assert.match(route, /settings\.inboxEnabled/)
  assert.match(route, /\{ queued \}, 202/)
  assert.match(route, /\{ run: await startRun\(access\.db, prompt, mode\) \}, 201/)
  assert.match(adapter, /rpc\('mc_always_on_settings'/)
  assert.match(adapter, /rpc\('mc_inbox_submit_hub'/)
  assert.match(adapter, /rpc\('mc_inbox_item'/)
  assert.match(adapter, /DIRECT_ANSWER_TEMPLATE : 'custom_mission'/)
})
