import fs from 'node:fs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

// Executes the runner workflow's Code nodes against fixtures. No network, no credentials.
const wf = JSON.parse(fs.readFileSync(new URL('./agent-tools-runner-v1.json', import.meta.url), 'utf8'))
const mcp = JSON.parse(fs.readFileSync(new URL('./agent-tools-mcp-v1.json', import.meta.url), 'utf8'))

test('MCP workflow exposes exactly the ten tools, bearer-protected and inactive', () => {
  const trigger = mcp.nodes.find(n => n.type === '@n8n/n8n-nodes-langchain.mcpTrigger')
  const tools = mcp.nodes
    .filter(n => n.type === '@n8n/n8n-nodes-langchain.toolWorkflow')
    .map(n => n.name)
    .sort()

  assert.equal(trigger.parameters.authentication, 'bearerAuth')
  assert.equal(mcp.active, false)
  assert.equal(wf.active, false)
  assert.deepEqual(tools, [
    'clickup_comment',
    'clickup_task_read',
    'crm_lookup',
    'drive_read',
    'drive_search',
    'gmail_create_draft',
    'sandbox_doc_create',
    'sandbox_sheet_append',
    'sheet_read',
    'web_fetch'
  ])
  assert.doesNotMatch(JSON.stringify([mcp, wf]), /gmail_send|messages\/send|:send|"DELETE"|sk-|Bearer [A-Za-z0-9]{20}/)
})

test('runner never reads $env and keeps the tool-log key in a credential', () => {
  const text = JSON.stringify(wf)
  assert.doesNotMatch(text, /\$env/)
  assert.doesNotMatch(text, /p_credential|[a-f0-9]{64}/)
  const log = wf.nodes.find(n => n.name === 'Log tool call')
  assert.equal(log.parameters.genericAuthType, 'httpHeaderAuth')
  assert.match(log.parameters.url, /mc_tool_log_record$/)
})

test('runner uses dedicated nodes; only web_fetch and the two Supabase calls stay on HTTP', () => {
  const http = wf.nodes.filter(n => n.type === 'n8n-nodes-base.httpRequest').map(n => n.name).sort()
  assert.deepEqual(http, ['Check capability', 'Fetch public web page', 'Log tool call'])
  const type = name => wf.nodes.find(n => n.name === name).type
  assert.equal(type('Create Gmail draft'), 'n8n-nodes-base.gmail')
  assert.equal(wf.nodes.find(n => n.name === 'Create Gmail draft').parameters.resource, 'draft')
  assert.equal(type('Airtable CRM search'), 'n8n-nodes-base.airtable')
  assert.equal(type('Append sandbox sheet row'), 'n8n-nodes-base.googleSheets')
  assert.equal(wf.nodes.find(n => n.name === 'Create sandbox doc').parameters.operation, 'createFromText')
  assert.equal(type('Post ClickUp comment'), 'n8n-nodes-base.clickUp')
  for (const n of wf.nodes) for (const t of Object.keys(wf.connections[n.name] || {}))
    for (const out of wf.connections[n.name][t]) for (const c of out) assert.ok(wf.nodes.some(m => m.name === c.node), c.node)
})

test('runner Code nodes enforce the sandbox, draft-only and SSRF rules', () => {
  const code = name => wf.nodes.find(n => n.name === name).parameters.jsCode
  const M = '123e4567-e89b-42d3-a456-426614174001'
  const A = '123e4567-e89b-42d3-a456-426614174002'
  const env = {
    MISSION_CONTROL_SANDBOX_SHEET_ID: 'sheet12345abc',
    MISSION_CONTROL_SANDBOX_DRIVE_FOLDER_ID: 'folder12345abc',
    MISSION_CONTROL_CLICKUP_LIST_ID: '900100',
    MISSION_CONTROL_AIRTABLE_BASE_ID: 'appABCDEFGHIJKL',
    MISSION_CONTROL_AIRTABLE_CRM_TABLE: 'Leads'
  }

  function run(name, json, { env: e = env, named = {} } = {}) {
    const src = code(name).replace(/\/\*MC_CONFIG\*\/[\s\S]*?\/\*END_MC_CONFIG\*\//, JSON.stringify(e))
    const fn = new Function('$input', '$', 'Buffer', src)
    const items = Array.isArray(json) ? json : [json]
    return fn(
      { first: () => ({ json: items[0] }), all: () => items.map(j => ({ json: j })) },
      n => ({ first: () => ({ json: named[n] }) }),
      Buffer
    )[0].json
  }
  // Validate call reads the call from the trigger and the capability gate's answer as its input.
  const gateAllowed = { allowed: true }
  const call = (tool, args, over = {}) => {
    const input = { tool, missionId: M, assignmentId: A, profile: 'mc-nash', args: JSON.stringify(args), ...over }
    return run('Validate call', over.gate ?? gateAllowed, {
      ...over.ctx,
      named: { 'Agent tool call': input }
    })
  }

  // reads
  assert.equal(call('crm_lookup', { query: 'Acme "x"' }).ok, true)
  assert.match(call('crm_lookup', { query: 'Acme "x"' }).p.filterByFormula, /Acme \\"x\\"/)
  assert.equal(call('crm_lookup', { query: 'x' }).p.base, 'appABCDEFGHIJKL')
  assert.equal(call('drive_search', { query: "it's" }).p.q, "name contains 'it\\'s' and trashed = false")
  assert.deepEqual(call('sheet_read', { spreadsheetId: 'sheet12345abc', range: 'Tab!A1:B2' }).p, {
    spreadsheetId: 'sheet12345abc',
    tab: 'Tab',
    a1: 'A1:B2'
  })
  assert.equal(call('sheet_read', { spreadsheetId: 'sheet12345abc', range: 'Tab' }).p.a1, '')
  assert.match(call('sheet_read', { spreadsheetId: 'othersheet12345', range: 'Tab!A1:B2' }).refusal, /readable list/)

  // web_fetch SSRF
  for (const url of [
    'http://example.com',
    'https://localhost/x',
    'https://127.0.0.1/',
    'https://10.0.0.1/',
    'https://[::1]/',
    'https://2130706433/',
    'https://intranet/',
    'https://x.internal/',
    'https://u:p@example.com/',
    'https://example.com:8443/'
  ])
    assert.equal(call('web_fetch', { url }).ok, false, url)
  assert.equal(call('web_fetch', { url: 'https://example.com/a?b=1' }).ok, true)

  // gmail: draft only, header injection refused
  const g = call('gmail_create_draft', { to: 'a@b.co', subject: 'Hi', body: 'Line1\nLine2' })
  assert.equal(g.ok, true)
  assert.deepEqual(g.p, { to: 'a@b.co', subject: 'Hi', body: 'Line1\nLine2' })
  assert.equal(call('gmail_create_draft', { to: 'a@b.co\nBcc: x@y.z', subject: 'Hi', body: 'x' }).ok, false)
  assert.equal(call('gmail_create_draft', { to: 'a@b.co', subject: 'Hi\nBcc: x', body: 'x' }).ok, false)
  assert.equal(call('gmail_create_draft', { to: 'a@b.co,c@d.co', subject: 'Hi', body: 'x' }).ok, false)

  // sandbox writes are pinned to configured ids
  const s = call('sandbox_sheet_append', { tab: 'Log', row: ['a', 1] })
  assert.equal(s.p.spreadsheetId, 'sheet12345abc')
  assert.deepEqual([s.p.cells.Mission, s.p.cells.C1, s.p.cells.C2], [M, 'a', '1'])
  assert.equal(call('sandbox_sheet_append', { tab: 'Log', row: ['a'], spreadsheetId: 'evil' }).p.spreadsheetId, 'sheet12345abc')
  assert.equal(call('sandbox_sheet_append', { tab: 'Log', row: [] }).ok, false)
  assert.equal(call('sandbox_doc_create', { title: 'T', content: 'C' }).p.folderId, 'folder12345abc')
  assert.equal(
    call('sandbox_doc_create', { title: 'T', content: 'C', parents: ['evil'] }).p.folderId,
    'folder12345abc'
  )
  assert.equal(call('sandbox_sheet_append', { tab: 'Log', row: ['a'] }, { ctx: { env: {} } }).ok, false)

  // clickup + guards
  const c = call('clickup_comment', { taskId: 'abc123xyz', comment: 'hi' })
  assert.equal(c.listId, '900100')
  assert.equal(call('gmail_send_email', {}).refusal, 'unknown tool')
  assert.match(call('crm_lookup', { query: 'x' }, { missionId: 'nope' }).refusal, /missionId/)
  assert.equal(call('crm_lookup', {}).ok, false)

  // list guard
  const task = id => ({ id: 't1', list: { id } })
  assert.equal(
    run('Check task is in Mission Control list', task('999'), { named: { 'Validate call': c } }).notAllowed,
    true
  )
  assert.equal(
    run('Check task is in Mission Control list', task('900100'), { named: { 'Validate call': c } }).comment,
    'hi'
  )
  assert.equal(
    run('Check task is in Mission Control list', { error: { message: 'x' } }, { named: { 'Validate call': c } }).error
      .message,
    'x'
  )

  // shape + return
  const shape = (item, v) =>
    run('Shape result', item, { named: { 'Validate call': v, 'Create sandbox doc': { id: 'd1', name: 'T' } } })
  assert.equal(shape({ records: [] }, call('crm_lookup', { query: 'x' })).outcome, 'ok')
  assert.equal(shape({ error: { message: 'boom' } }, call('crm_lookup', { query: 'x' })).outcome, 'error')
  assert.equal(shape({}, call('nope', {})).outcome, 'refused')
  const big = shape({ data: 'x'.repeat(50000) }, call('web_fetch', { url: 'https://example.com' }))
  assert.ok(big.result.length < 12500 && big.detail.length <= 300)
  assert.equal(shape({ notAllowed: true, reason: 'r' }, c).outcome, 'refused')
  assert.match(shape({}, call('sandbox_doc_create', { title: 'T', content: 'C' })).result, /document\/d\/d1/)
  const many = shape([{ id: 'f1' }, { id: 'f2' }], call('drive_search', { query: 'x' }))
  assert.equal(JSON.parse(many.result).data.length, 2)
  assert.deepEqual(JSON.parse(shape([{}], call('drive_search', { query: 'x' })).result).data, [])
  assert.equal(JSON.parse(shape({ data: 'doc text' }, call('drive_read', { fileId: 'abc12345' })).result).data.text, 'doc text')
  const ret = run('Return result', {}, { named: { 'Shape result': { result: JSON.stringify({ status: 'ok' }) } } })
  assert.match(ret.result, /not be written|could not be written/)
})

test('runner refuses a tool outside the run capability subset and fails closed, logging it as refused', () => {
  const code = name => wf.nodes.find(n => n.name === name).parameters.jsCode
  const M = '123e4567-e89b-42d3-a456-426614174001'
  const A = '123e4567-e89b-42d3-a456-426614174002'
  const run = (name, json, named = {}) => {
    const src = code(name).replace(
      /\/\*MC_CONFIG\*\/[\s\S]*?\/\*END_MC_CONFIG\*\//,
      JSON.stringify({ MISSION_CONTROL_AIRTABLE_BASE_ID: 'appABCDEFGHIJKL', MISSION_CONTROL_AIRTABLE_CRM_TABLE: 'Leads' })
    )

    return new Function('$input', '$', 'Buffer', src)(
      { first: () => ({ json }), all: () => [{ json }] },
      n => ({ first: () => ({ json: named[n] }) }),
      Buffer
    )[0].json
  }
  const input = { tool: 'crm_lookup', missionId: M, assignmentId: A, profile: 't-1', args: JSON.stringify({ query: 'Acme' }) }
  const validate = gate => run('Validate call', gate, { 'Agent tool call': input })

  // The gate is a Supabase call made before validation, with the key in the header credential.
  const gateNode = wf.nodes.find(n => n.name === 'Check capability')

  assert.equal(gateNode.parameters.genericAuthType, 'httpHeaderAuth')
  assert.match(gateNode.parameters.url, /mc_tool_allowed_record$/)
  assert.equal(gateNode.onError, 'continueRegularOutput')
  assert.match(gateNode.parameters.jsonBody, /p_assignment: \$json\.assignmentId/)
  assert.match(gateNode.parameters.jsonBody, /p_tool: \$json\.tool/)
  assert.doesNotMatch(JSON.stringify(gateNode), /\$env|p_credential|Bearer [A-Za-z0-9]{20}|[a-f0-9]{64}/)
  assert.deepEqual(wf.connections['Agent tool call'].main[0].map(c => c.node), ['Check capability'])
  assert.deepEqual(wf.connections['Check capability'].main[0].map(c => c.node), ['Validate call'])

  // Allowed: the call goes on to its tool.
  assert.equal(validate({ allowed: true }).ok, true)

  // Not allowed: refused with the database's reason, and Shape result records it as refused.
  const reason = 'the capability hr-screen does not include gmail_create_draft'
  const refused = validate({ allowed: false, reason })

  assert.equal(refused.ok, false)
  assert.equal(refused.refusal, reason)
  const shaped = run('Shape result', {}, { 'Validate call': refused })

  assert.equal(shaped.outcome, 'refused')
  assert.equal(shaped.detail, reason)
  assert.equal(JSON.parse(shaped.result).status, 'refused')

  // No usable answer (the request failed, was empty or malformed) refuses too: it fails closed.
  for (const gate of [{ error: { message: 'timeout' } }, {}, { allowed: 'yes' }, { allowed: null }, undefined]) {
    const out = validate(gate)

    assert.equal(out.ok, false, JSON.stringify(gate))
    assert.match(out.refusal, /capability check did not answer/)
  }

  // A bad call is still refused for its own reason first, whatever the gate says.
  const badTool = run('Validate call', { allowed: true }, { 'Agent tool call': { ...input, tool: 'gmail_send' } })

  assert.equal(badTool.refusal, 'unknown tool')
  const badIds = run('Validate call', { allowed: true }, { 'Agent tool call': { ...input, assignmentId: 'x' } })

  assert.match(badIds.refusal, /assignmentId/)
})
