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
  'integrations/n8n/accounting-period-close',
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

test('ACCOUNTING_RUNS lists all 6 accounting run JSON files', () => {
  const { ACCOUNTING_RUNS } = load(`${RUN_DIR}/index.ts`, path => readRun(path.replace('./', '')))

  assert.equal(runFiles.length, 6)
  assert.deepEqual(
    ACCOUNTING_RUNS.map(item => `${item.slug}.json`).sort(),
    [...runFiles].sort()
  )
})

test('all 6 accounting runs pass runProblems() when draft is stripped', () => {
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

test('accounting runs contain exactly 10 AI agents and 15 automations (25 roles)', () => {
  const onboarding = readRun('onboarding.json')
  const bookkeeping = readRun('bookkeeping.json')
  const fsRun = readRun('financial-statements.json')
  const taxation = readRun('taxation.json')
  const periodClose = readRun('period-close.json')
  const advisory = readRun('advisory.json')

  assert.deepEqual(countRoles([onboarding]), { ai: 2, automation: 2 })
  assert.deepEqual(countRoles([bookkeeping]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([fsRun]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([taxation]), { ai: 4, automation: 1 })
  assert.deepEqual(countRoles([periodClose]), { ai: 0, automation: 5 })
  assert.deepEqual(countRoles([advisory]), { ai: 2, automation: 1 })
  assert.deepEqual(countRoles([onboarding, bookkeeping, fsRun, taxation, periodClose, advisory]), { ai: 10, automation: 15 })
})

test('Taxation & BIR run requires a send-back loop', () => {
  assert.equal(readRun('taxation.json').mustSendBack, true)
})

test('zero httpRequest nodes across all 6 accounting n8n workflows', () => {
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

  assert.equal(workflowCount, 6)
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
  assert.ok(!/20\s+AI\s+agents|25\s+AI\s+agents/i.test(dataFile), 'Must say "25 roles", never "AI agents" for total roles')
})

test('standalone period-end-close n8n workflow is valid, inactive, has zero httpRequest nodes, and zero em dashes', () => {
  const wfPath = 'integrations/n8n/accounting-period-close/period-end-close.json'
  const raw = readFileSync(wfPath, 'utf8')
  const wf = JSON.parse(raw)

  assert.ok(!raw.includes('\u2014'), `Found em dash in ${wfPath}`)
  assert.ok(Array.isArray(wf.nodes) && wf.nodes.length >= 10, 'Expected period-end-close workflow nodes')
  assert.equal(wf.active, false, 'period-end-close.json must stay inactive')

  const httpNodes = wf.nodes.filter(node => /httpRequest/i.test(node.type ?? ''))

  assert.equal(httpNodes.length, 0, 'period-end-close.json must have zero httpRequest nodes')

  const expectedTabs = [
    'Clients_Registry',
    'ATC_Rates',
    'Sales_Ledger',
    'Purchases_Expenses',
    'Payroll_Comp',
    'Final_WT_Ledger',
    'Opening_TB_Adjustments',
    'Period_Status'
  ]

  for (const tab of expectedTabs) {
    assert.ok(raw.includes(tab), `period-end-close.json must reference template tab "${tab}"`)
  }

  const nodeNames = new Set(wf.nodes.map(node => node.name))
  const parents = new Map([...nodeNames].map(name => [name, new Set()]))

  for (const [src, outs] of Object.entries(wf.connections ?? {})) {
    assert.ok(nodeNames.has(src), `Unknown connection source "${src}" in period-end-close.json`)

    for (const branch of outs.main ?? []) {
      for (const item of branch) {
        assert.ok(nodeNames.has(item.node), `Unknown connection target "${item.node}" in period-end-close.json`)
        parents.get(item.node).add(src)
      }
    }
  }

  const getAncestors = name => {
    const seen = new Set()
    const stack = [...(parents.get(name) ?? [])]

    while (stack.length > 0) {
      const cur = stack.pop()

      if (!seen.has(cur)) {
        seen.add(cur)
        stack.push(...(parents.get(cur) ?? []))
      }
    }

    return seen
  }

  for (const node of wf.nodes) {
    const params = JSON.stringify(node.parameters ?? {})
    const ancestors = getAncestors(node.name)

    for (const match of params.matchAll(/\$\('([^']+)'\)/g)) {
      const target = match[1]

      assert.ok(nodeNames.has(target), `Node "${node.name}" references unknown node "${target}"`)
      assert.ok(ancestors.has(target), `Node "${node.name}" references "${target}" which is not upstream`)
    }
  }

  const rulesRaw = readFileSync('integrations/n8n/accounting-period-close/period-close-rules.mjs', 'utf8')

  for (const leaked of ['VAO', 'Brightfold', 'Kalinaw']) {
    assert.ok(!rulesRaw.includes(leaked), `Unexpected cross-project mention "${leaked}" in period-close-rules.mjs`)
  }
})

test('ACCOUNTING_DATASET role references match the 5 runs and secondary task runs pass runProblems()', () => {
  const dataFile = readFileSync('src/components/agent-dashboard/accounting-data.ts', 'utf8')

  const validRoleNames = new Set(
    runs.flatMap(run => run.places.filter(p => p.kind === 'ai' || p.kind === 'automation').map(p => p.name))
  )

  for (const stale of ['PFRS FS pack builder', 'FS executive commentary', 'Advisory reply drafter']) {
    assert.ok(!dataFile.includes(stale), `Stale role name "${stale}" still present in accounting-data.ts`)
  }

  for (const expected of [
    'PFRS FS & Notes builder',
    'FS, Notes & Audit drafter',
    'AI Tax Consultant',
    'Period completeness gate',
    'Withholding Tax (WTax) engine',
    'VAT & % Tax (2550Q / 2551Q) engine',
    'Income Tax Return (ITR) engine',
    'Cross-form BIR-to-FS tie-out'
  ]) {
    assert.ok(validRoleNames.has(expected), `Expected role "${expected}" missing from accounting runs`)
    assert.ok(dataFile.includes(expected), `Expected role "${expected}" missing from accounting-data.ts`)
  }

  const accountingRunsMap = Object.fromEntries(runFiles.map(file => [file, readRun(file)]))

  const loadModule = path => {
    if (path === '@/content/accounting-runs') {
      return {
        ACCOUNTING_RUNS: [
          accountingRunsMap['onboarding.json'],
          accountingRunsMap['bookkeeping.json'],
          accountingRunsMap['financial-statements.json'],
          accountingRunsMap['taxation.json'],
          accountingRunsMap['period-close.json'],
          accountingRunsMap['advisory.json']
        ]
      }
    }

    if (path === './accounting-brain') {
      return load('src/components/agent-dashboard/accounting-brain.ts', loadModule)
    }

    if (path === '@/lib/agent-run') {
      return { countRoles, runProblems, ICON_NAMES }
    }

    throw new Error(`Unexpected import in accounting-data.ts: ${path}`)
  }

  const { ACCOUNTING_DATASET } = load('src/components/agent-dashboard/accounting-data.ts', loadModule)

  assert.ok(ACCOUNTING_DATASET.brain.ownerRules.length >= 3, 'Expected Brain owner rules')
  assert.ok(ACCOUNTING_DATASET.brain.clientIndex.length >= 3, 'Expected Brain client index')
  assert.ok(ACCOUNTING_DATASET.brain.alreadyReported.length >= 3, 'Expected Brain already reported log')
  assert.ok(ACCOUNTING_DATASET.brain.learnedMemories.length >= 3, 'Expected Brain learned memories')
  assert.ok(ACCOUNTING_DATASET.brain.proposedMemories.length >= 2, 'Expected Brain proposed memories')
  assert.ok(ACCOUNTING_DATASET.brain.schedules.length >= 4, 'Expected Always-On schedules')
  assert.ok(ACCOUNTING_DATASET.brain.governanceSwitches.length >= 4, 'Expected governance switches')
  assert.ok(ACCOUNTING_DATASET.brain.evalMetrics.length >= 5, 'Expected rule eval scorecard metrics')
  assert.ok(ACCOUNTING_DATASET.brain.askPresets.length >= 3, 'Expected Ask AI Team presets')

  const brainFile = readFileSync('src/components/agent-dashboard/accounting-brain.ts', 'utf8')

  assert.ok(!brainFile.includes('\u2014'), 'Found em dash in accounting-brain.ts')

  for (const leaked of ['Brightfold', 'Kalinaw', 'VAO']) {
    assert.ok(!brainFile.includes(leaked), `Domain leak "${leaked}" found in accounting-brain.ts`)
  }

  for (const task of ACCOUNTING_DATASET.taskRuns) {
    assert.deepEqual(runProblems(stripDraft(task.run)), [], `taskRun "${task.id}" failed runProblems()`)
  }

  for (const prompt of ACCOUNTING_DATASET.prompts) {
    assert.ok(validRoleNames.has(prompt.roleName), `Prompt role "${prompt.roleName}" is invalid`)
  }

  for (const strip of ACCOUNTING_DATASET.busyStrips) {
    assert.ok(validRoleNames.has(strip.roleName), `Busy strip role "${strip.roleName}" is invalid`)
  }

  for (const item of ACCOUNTING_DATASET.initialKanbanTasks) {
    assert.ok(validRoleNames.has(item.roleName), `Kanban task role "${item.roleName}" is invalid`)
  }

  for (const roleName of Object.keys(ACCOUNTING_DATASET.automationMeta)) {
    assert.ok(validRoleNames.has(roleName), `Automation meta role "${roleName}" is invalid`)
  }
})
