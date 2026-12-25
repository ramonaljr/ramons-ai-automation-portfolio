import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

function load(path, require) {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }
  })

  const mod = { exports: {} }

  new Function('exports', 'require', 'module', outputText)(mod.exports, require, mod)

  return mod.exports
}

const { runProblems, countRoles, ICON_NAMES } = load('src/lib/agent-run.ts')

const RUN_DIR = 'src/content/accounting-runs'
const ROLE_DIR = 'integrations/hermes/accounting/roles'

const N8N_DIRS = [
  'integrations/n8n/accounting-onboarding',
  'integrations/n8n/accounting-bookkeeping',
  'integrations/n8n/accounting-fs',
  'integrations/n8n/accounting-taxation',
  'integrations/n8n/accounting-advisory'
]

const readRun = file => JSON.parse(readFileSync(`${RUN_DIR}/${file}`, 'utf8'))

const stripDraft = raw => {
  const cleaned = JSON.parse(JSON.stringify(raw).replaceAll('Placeholder: ', ''))

  delete cleaned.draft

  return cleaned
}

const runFiles = readdirSync(RUN_DIR).filter(file => file.endsWith('.json'))
const runs = runFiles.map(readRun)

test('ACCOUNTING_RUNS lists all 5 accounting run JSON files', () => {
  const { ACCOUNTING_RUNS } = load(`${RUN_DIR}/index.ts`, path => readRun(path.replace('./', '')))

  assert.equal(runFiles.length, 5)
  assert.deepEqual(
    ACCOUNTING_RUNS.map(item => `${item.slug}.json`).sort(),
    [...runFiles].sort()
  )
})

test('all 5 accounting runs pass runProblems() when draft is stripped', () => {
  for (const file of runFiles) {
    const raw = readRun(file)

    assert.deepEqual(runProblems(stripDraft(raw)), [], file)
  }
})

test('every place and department icon in accounting runs is valid', () => {
  for (const item of runs) {
    assert.ok(ICON_NAMES.includes(item.icon), `${item.slug} dept icon ${item.icon}`)

    for (const place of item.places) {
      assert.ok(ICON_NAMES.includes(place.icon), `${item.slug}.${place.id} icon ${place.icon}`)
    }
  }
})

test('accounting runs contain exactly 10 AI agents and 10 automations (20 roles)', () => {
  const onboarding = readRun('onboarding.json')
  const bookkeeping = readRun('bookkeeping.json')
  const fsRun = readRun('financial-statements.json')
  const taxation = readRun('taxation.json')
  const advisory = readRun('advisory.json')

  assert.deepEqual(countRoles([onboarding]), { ai: 2, automation: 2 })
  assert.deepEqual(countRoles([bookkeeping]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([fsRun]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([taxation]), { ai: 4, automation: 1 })
  assert.deepEqual(countRoles([advisory]), { ai: 2, automation: 1 })
  assert.deepEqual(countRoles([onboarding, bookkeeping, fsRun, taxation, advisory]), { ai: 10, automation: 10 })
})

test('Taxation & BIR run requires a send-back loop', () => {
  assert.equal(readRun('taxation.json').mustSendBack, true)
})

test('zero httpRequest nodes across all 5 accounting n8n workflows', () => {
  let workflowCount = 0

  for (const dir of N8N_DIRS) {
    assert.ok(existsSync(dir), `Missing directory: ${dir}`)
    const files = readdirSync(dir).filter(file => file.endsWith('.json') && file !== 'sample-data.json')

    assert.ok(files.length > 0, `No workflow JSON found in ${dir}`)

    for (const file of files) {
      const wf = JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'))

      assert.ok(Array.isArray(wf.nodes), `${dir}/${file} missing nodes array`)
      assert.equal(wf.active, false, `${dir}/${file} must stay inactive`)

      const httpNodes = wf.nodes.filter(node => /httpRequest/i.test(node.type ?? ''))

      assert.equal(httpNodes.length, 0, `${dir}/${file} has forbidden httpRequest node(s)`)
      workflowCount += 1
    }
  }

  assert.equal(workflowCount, 5)
})

test('zero em dashes across accounting runs and Hermes role files', () => {
  for (const file of readdirSync(RUN_DIR)) {
    const content = readFileSync(`${RUN_DIR}/${file}`, 'utf8')

    assert.ok(!content.includes('\u2014'), `Found em dash in ${RUN_DIR}/${file}`)
  }

  for (const file of readdirSync(ROLE_DIR)) {
    const content = readFileSync(`${ROLE_DIR}/${file}`, 'utf8')

    assert.ok(!content.includes('\u2014'), `Found em dash in ${ROLE_DIR}/${file}`)
  }
})

test('zero "20 AI agents" phrasing and zero em dashes in accounting-data.ts', () => {
  const dataFile = readFileSync('src/components/agent-dashboard/accounting-data.ts', 'utf8')

  assert.ok(!dataFile.includes('\u2014'), 'Found em dash in accounting-data.ts')
  assert.ok(!/20\s+AI\s+agents/i.test(dataFile), 'Must say "20 roles", never "20 AI agents"')
})
