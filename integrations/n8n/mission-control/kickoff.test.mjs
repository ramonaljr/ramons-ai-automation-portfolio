import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const definition = JSON.parse(readFileSync(new URL('kickoff-v3.json', import.meta.url)))
const nodes = Object.fromEntries(definition.nodes.map(node => [node.name, node]))
const operationId = '22222222-2222-4222-8222-222222222222'

const action = {
  operationId,
  claimToken: operationId,
  mode: 'dispatch',
  title: 'Example signed scope',
  listId: '123',
  checklist: ['Confirm owner', 'Review milestones']
}

function run(name, input, context = {}) {
  const code = nodes[name].parameters.jsCode.replace("'CONFIGURE_CLICKUP_LIST_ID'", "'123'")
  const get = key => ({ first: () => ({ json: context[key] }), all: () => [{ json: context[key] }] })

  return new Function('$input', '$', '$runIndex', code)({ first: () => ({ json: input }) }, get, 0)[0].json
}

test('a complete 100-item page and a multi-page search both work', () => {
  const start = run('Validate action', { body: action })
  const hundred = Array.from({ length: 100 }, () => ({ description: '' }))
  const first = run('Inspect page', { tasks: hundred, last_page: false }, { 'Page cursor': start })

  assert.equal(first.more, true)

  const end = run(
    'Inspect page',
    { tasks: [{ id: 'A123', description: start.description }], last_page: true },
    { 'Page cursor': first }
  )

  assert.equal(end.more, false)
  assert.equal(end.found, 'A123')
  assert.equal(run('Inspect page', { tasks: hundred, last_page: true }, { 'Page cursor': start }).more, false)
  assert.throws(
    () => run('Inspect page', { tasks: [{ id: 'A456', description: start.description }] }, { 'Page cursor': end }),
    /Ambiguous/
  )
})
test('refuses incomplete reads, unauthorized writes, altered payload and mismatched task receipt', () => {
  const start = run('Validate action', { body: action })

  assert.throws(() => run('Inspect page', { tasks: [{}] }, { 'Page cursor': start }), /Incomplete/)
  assert.throws(() => run('Require claim', { allowed: false }), /denied/)
  assert.throws(() => run('Validate action', { body: { ...action, listId: '456' } }), /Invalid/)
  const context = { 'Validate action': start, 'Identify task': { id: 'A123' } }

  const task = {
    id: 'A123',
    list: { id: '123' },
    name: action.title,
    description: start.description,
    checklists: [{ name: 'Kickoff', items: action.checklist.map(name => ({ name })) }]
  }

  assert.equal(run('Verify receipt', { ...task, checklists: [] }, context).status, 'partial')
  assert.equal(run('Verify receipt', task, context).taskId, task.id)
  assert.throws(() => run('Verify receipt', { ...task, description: 'different checklist' }, context), /differ/)
  assert.throws(() => run('Check creation response', { statusCode: 502, body: {} }), /Uncertain/)
})
test('reconciliation cannot create, workflow is unconfigured and imported inactive', () => {
  const paths = definition.connections

  assert.equal(paths['Create requested?'].main[1][0].node, 'Absent receipt')
  assert.equal(paths['Require claim'].main[0][0].node, 'Create approved task')
  assert.equal(definition.active, false)
  assert.equal(definition.settings.saveDataErrorExecution, 'all')
  assert.equal(definition.settings.saveDataSuccessExecution, 'none')
  assert.equal(definition.settings.saveExecutionProgress, false)
  const responseBody = nodes['Return receipt'].parameters.responseBody
  assert.ok(responseBody.includes('executionId') && responseBody.includes('$execution.id'))
  const receipt = JSON.parse(
    new Function('$json', '$execution', 'return (' + responseBody.slice(3, -2) + ')')(
      { status: 'verified', operationId, listId: '123', taskId: 'A123' },
      { id: 'exec-99' }
    )
  )
  assert.equal(receipt.executionId, 'exec-99')
  assert.equal(receipt.status, 'verified')
  assert.ok(nodes['Validate action'].parameters.jsCode.includes('CONFIGURE_CLICKUP_LIST_ID'))
  for (const node of definition.nodes) assert.equal(node.credentials, undefined)
})

test('the exported graph dispatches independently, verifies native items, and reconciles without writing twice', async () => {
  const tasks = new Map()
  const consumed = new Set()
  const commands = []
  const uuidTwo = '33333333-3333-4333-8333-333333333333'

  async function execute(input, mode) {
    const state = {}

    const lookup = name => ({
      first: () => ({ json: state[name][0] }),
      all: () => state[name].map(json => ({ json }))
    })

    let current = 'Mission action'
    let values = [{ body: { ...input, mode } }]

    while (current) {
      const node = nodes[current]
      let branch = 0

      if (node.type.endsWith('.code')) {
        const code = node.parameters.jsCode.replace("'CONFIGURE_CLICKUP_LIST_ID'", "'123'")
        const items = values.map(json => ({ json }))

        values = new Function('$input', '$', '$runIndex', code)(
          { first: () => items[0], all: () => items },
          lookup,
          0
        ).map(x => x.json)
      } else if (node.type.endsWith('.if')) {
        const expr = node.parameters.conditions.conditions[0].leftValue.slice(3, -2)

        branch = new Function('$json', 'return (' + expr + ')')(values[0]) ? 0 : 1
      } else if (node.type.endsWith('.httpRequest')) {
        const a = state['Validate action'][0]

        switch (current) {
          case 'Read ClickUp page':
            values = [{ tasks: [...tasks.values()], last_page: true }]
            break
          case 'Consume approved payload':
          case 'Authorize recovered task':
            assert.equal(consumed.has(a.operationId), false)
            consumed.add(a.operationId)
            values = [{ allowed: true }]
            break

          case 'Create approved task': {
            assert.ok(consumed.has(a.operationId))
            const id = 'T' + (tasks.size + 1)

            tasks.set(id, { id, name: a.title, description: a.description, list: { id: a.listId }, checklists: [] })
            commands.push(current)
            values = [{ statusCode: 200, body: { id } }]
            break
          }

          case 'Create native checklist': {
            const task = tasks.get(values[0].id)
            const list = { id: task.id + '-check', name: 'Kickoff', items: [] }

            task.checklists.push(list)
            values = [{ checklist: list }]
            commands.push(current)
            break
          }

          case 'Create approved items':
            values = values.map(row => {
              const task = [...tasks.values()].find(t => t.checklists[0].id === row.id)

              task.checklists[0].items.push({ name: row.name })
              commands.push(current)

              return { created: true }
            })
            break
          case 'Read created task':
            values = [tasks.get(values[0].id)]
            break
          default:
            assert.fail('Unexpected HTTP operation ' + current)
        }
      }

      state[current] = values
      if (current === 'Return receipt') return values[0]
      current = definition.connections[current]?.main[branch]?.[0]?.node
    }

    assert.fail('Workflow ended without receipt')
  }

  const other = { ...action, operationId: uuidTwo, title: 'Separate deal', checklist: ['Separate milestone'] }
  const [first, second] = await Promise.all([execute(action, 'dispatch'), execute(other, 'dispatch')])

  assert.equal(first.status, 'verified')
  assert.notEqual(first.taskId, second.taskId)
  const writes = commands.length

  assert.deepEqual(await execute(action, 'reconcile'), first)
  assert.equal(writes, commands.length)
  tasks.get(first.taskId).checklists[0].items.pop()
  assert.equal((await execute(action, 'reconcile')).status, 'partial')
  assert.equal(writes, commands.length)
})
