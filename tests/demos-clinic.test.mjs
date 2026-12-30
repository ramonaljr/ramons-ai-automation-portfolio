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

const RUN_DIR = 'src/content/clinic-runs'
const ROLE_DIR = 'integrations/hermes/clinic/roles'
const CLINIC_DATA_FILE = 'src/components/agent-dashboard/clinic-data.ts'

const N8N_DIRS = [
  'integrations/n8n/clinic-intake',
  'integrations/n8n/clinic-scheduling',
  'integrations/n8n/clinic-billing',
  'integrations/n8n/clinic-postcare',
  'integrations/n8n/clinic-inventory'
]

const FORBIDDEN_DOMAIN_TERMS = [
  /\bBrightfold\b/i,
  /\bBayside\b/i,
  /\bSolar\b/i,
  /\bAlder\s*&\s*Finch\b/i,
  /\bAlder\b/i,
  /\bHarbourline\b/i,
  /\bBIR\b/,
  /\bPFRS\b/
]

const readRun = file => JSON.parse(readFileSync(`${RUN_DIR}/${file}`, 'utf8'))

const stripDraft = raw => {
  const cleaned = JSON.parse(JSON.stringify(raw).replaceAll('Placeholder: ', ''))

  delete cleaned.draft

  return cleaned
}

const runFiles = readdirSync(RUN_DIR).filter(file => file.endsWith('.json'))
const runs = runFiles.map(readRun)

test('CLINIC_RUNS lists all 5 clinic run JSON files', () => {
  const { CLINIC_RUNS } = load(`${RUN_DIR}/index.ts`, path => readRun(path.replace('./', '')))

  assert.equal(runFiles.length, 5)
  assert.deepEqual(
    CLINIC_RUNS.map(item => `${item.slug}.json`).sort(),
    [...runFiles].sort()
  )
})

test('all 5 clinic runs pass runProblems() when draft is stripped', () => {
  for (const file of runFiles) {
    const raw = readRun(file)

    assert.deepEqual(runProblems(stripDraft(raw)), [], file)
  }
})

test('every place and department icon in clinic runs is valid', () => {
  for (const item of runs) {
    assert.ok(ICON_NAMES.includes(item.icon), `${item.slug} dept icon ${item.icon}`)

    for (const place of item.places) {
      assert.ok(ICON_NAMES.includes(place.icon), `${item.slug}.${place.id} icon ${place.icon}`)
    }
  }
})

test('clinic runs contain exactly 10 AI agents and 10 automations (20 roles)', () => {
  const intake = readRun('intake.json')
  const scheduling = readRun('scheduling.json')
  const billing = readRun('billing-hmo.json')
  const postCare = readRun('post-care.json')
  const inventory = readRun('inventory.json')

  assert.deepEqual(countRoles([intake]), { ai: 4, automation: 1 })
  assert.deepEqual(countRoles([scheduling]), { ai: 1, automation: 2 })
  assert.deepEqual(countRoles([billing]), { ai: 1, automation: 3 })
  assert.deepEqual(countRoles([postCare]), { ai: 2, automation: 2 })
  assert.deepEqual(countRoles([inventory]), { ai: 2, automation: 2 })
  assert.deepEqual(countRoles([intake, scheduling, billing, postCare, inventory]), { ai: 10, automation: 10 })
})

test('Patient Intake & Triage run requires a send-back loop', () => {
  assert.equal(readRun('intake.json').mustSendBack, true)
})

test('zero httpRequest nodes and active: false across all 5 clinic n8n workflows', () => {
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

      const agentNodes = wf.nodes.filter(node => node.type === 'n8n-nodes-base.executeWorkflow')

      for (const node of agentNodes) {
        const agent = node.parameters?.workflowInputs?.value?.agent

        assert.match(agent ?? '', /^clinic-[a-z-]+$/, `${dir}/${file} node "${node.name}" agent must start with clinic-`)
      }

      workflowCount += 1
    }
  }

  assert.equal(workflowCount, 5)
})

test('zero em dashes across clinic runs, Hermes role files, and clinic-data.ts', () => {
  for (const file of readdirSync(RUN_DIR)) {
    const content = readFileSync(`${RUN_DIR}/${file}`, 'utf8')

    assert.ok(!content.includes('\u2014'), `Found em dash in ${RUN_DIR}/${file}`)
  }

  for (const file of readdirSync(ROLE_DIR)) {
    const content = readFileSync(`${ROLE_DIR}/${file}`, 'utf8')

    assert.ok(!content.includes('\u2014'), `Found em dash in ${ROLE_DIR}/${file}`)
  }

  const dataFile = readFileSync(CLINIC_DATA_FILE, 'utf8')

  assert.ok(!dataFile.includes('\u2014'), 'Found em dash in clinic-data.ts')
})

test('zero "20 AI agents" phrasing and 3-way domain purity across clinic files', () => {
  const dataFile = readFileSync(CLINIC_DATA_FILE, 'utf8')

  assert.ok(!/20\s+AI\s+agents/i.test(dataFile), 'Must say "20 roles", never "20 AI agents"')

  const filesToCheck = [
    CLINIC_DATA_FILE,
    'src/components/agent-dashboard/clinic-brain.ts',
    ...readdirSync(RUN_DIR).map(file => `${RUN_DIR}/${file}`),
    ...readdirSync(ROLE_DIR).map(file => `${ROLE_DIR}/${file}`),
    ...N8N_DIRS.flatMap(dir =>
      readdirSync(dir)
        .filter(file => !file.endsWith('.test.mjs'))
        .map(file => `${dir}/${file}`)
    )
  ]

  for (const filePath of filesToCheck) {
    const content = readFileSync(filePath, 'utf8')

    assert.ok(!content.includes('\u2014'), `Found em dash in ${filePath}`)
    assert.ok(!/20\s+AI\s+agents/i.test(content), `Found "20 AI agents" in ${filePath}`)

    for (const pattern of FORBIDDEN_DOMAIN_TERMS) {
      assert.ok(!pattern.test(content), `Domain leak ${pattern} found in ${filePath}`)
    }
  }
})
