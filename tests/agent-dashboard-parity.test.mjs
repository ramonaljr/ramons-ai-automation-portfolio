import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

import ts from 'typescript'

function load(path, customRequire) {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  })

  const mod = { exports: {} }

  new Function('exports', 'require', 'module', outputText)(mod.exports, customRequire, mod)

  return mod.exports
}

const agentRunMod = load('src/lib/agent-run.ts')
const { runProblems, countRoles, ICON_NAMES } = agentRunMod

function loadJsonRuns(dir) {
  const files = readdirSync(dir)
    .filter(file => file.endsWith('.json'))
    .sort()

  const map = Object.fromEntries(files.map(file => [file, JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'))]))

  return { files, map, list: files.map(file => map[file]) }
}

const brightfoldRuns = loadJsonRuns('src/content/agent-runs')
const accountingRuns = loadJsonRuns('src/content/accounting-runs')
const clinicRuns = loadJsonRuns('src/content/clinic-runs')

const brightfoldIndex = load('src/content/agent-runs/index.ts', path => brightfoldRuns.map[path.replace('./', '')])
const accountingIndex = load('src/content/accounting-runs/index.ts', path => accountingRuns.map[path.replace('./', '')])
const clinicIndex = load('src/content/clinic-runs/index.ts', path => clinicRuns.map[path.replace('./', '')])

const cache = new Map()

function loadTS(path) {
  if (cache.has(path)) return cache.get(path)

  const mod = load(path, specifier => {
    if (specifier === '@/lib/agent-run') return { countRoles, runProblems, ICON_NAMES }
    if (specifier === '@/content/agent-runs') return brightfoldIndex
    if (specifier === '@/content/accounting-runs') return accountingIndex
    if (specifier === '@/content/clinic-runs') return clinicIndex

    if (specifier.startsWith('./')) {
      const dir = path.slice(0, path.lastIndexOf('/'))

      return loadTS(`${dir}/${specifier.slice(2)}.ts`)
    }

    throw new Error(`Unexpected import "${specifier}" in ${path}`)
  })

  cache.set(path, mod)

  return mod
}

const { BRIGHTFOLD_DATASET } = loadTS('src/components/agent-dashboard/brightfold-dataset.ts')
const { ACCOUNTING_DATASET } = loadTS('src/components/agent-dashboard/accounting-data.ts')
const { CLINIC_DATASET } = loadTS('src/components/agent-dashboard/clinic-data.ts')
const { NAV_ENTRIES } = load('src/lib/nav-menu.ts')
const { matchBrainQuery } = loadTS('src/components/agent-dashboard/brain-match.ts')

const uiSource = readFileSync('src/components/agent-dashboard/ui.tsx', 'utf8')
const uiIconBlock = uiSource.match(/const UI_ICON_MAP: Record<string, LucideIcon> = \{([\s\S]*?)\n\}/)

assert.ok(uiIconBlock, 'Could not locate UI_ICON_MAP in src/components/agent-dashboard/ui.tsx')

const UI_ICON_KEYS = new Set(
  uiIconBlock[1]
    .split('\n')
    .map(line => line.trim().replace(/,$/, ''))
    .filter(line => /^[A-Z][A-Za-z0-9]*$/.test(line))
)

const ALL_DATASETS = [
  { key: 'brightfold', dataset: BRIGHTFOLD_DATASET, runFiles: brightfoldRuns.list, runDir: 'src/content/agent-runs' },
  { key: 'accounting', dataset: ACCOUNTING_DATASET, runFiles: accountingRuns.list, runDir: 'src/content/accounting-runs' },
  { key: 'clinic', dataset: CLINIC_DATASET, runFiles: clinicRuns.list, runDir: 'src/content/clinic-runs' }
]

test('all 16 JSON runs across the 3 demos pass raw runProblems() with draft unset', () => {
  const totalRuns = brightfoldRuns.list.length + accountingRuns.list.length + clinicRuns.list.length

  assert.equal(totalRuns, 16)

  for (const { key, runFiles } of ALL_DATASETS) {
    for (const run of runFiles) {
      assert.equal(Boolean(run.draft), false, `${key}/${run.slug} must not have draft set`)
      assert.deepEqual(runProblems(run), [], `${key}/${run.slug} failed runProblems()`)
    }
  }
})

for (const { key, dataset } of ALL_DATASETS) {
  test(`${key}: navGroups, Brain badge, and all icons exist in UI_ICON_MAP`, () => {
    const navItems = dataset.navGroups.flatMap(group => group.items)
    const brainItem = navItems.find(item => item.id === 'brain')

    assert.ok(brainItem, `${key}: missing "brain" item in navGroups`)
    assert.equal(brainItem.showProposedBadge, true, `${key}: "brain" nav item must have showProposedBadge: true`)

    assert.ok(UI_ICON_KEYS.has(dataset.brandIcon), `${key}: unknown brandIcon "${dataset.brandIcon}"`)

    for (const item of navItems) {
      assert.ok(UI_ICON_KEYS.has(item.icon), `${key}: nav item "${item.id}" uses unknown icon "${item.icon}"`)
    }

    for (const [slug, iconName] of Object.entries(dataset.copy.notes.deptIcons ?? {})) {
      assert.ok(UI_ICON_KEYS.has(iconName), `${key}: deptIcons["${slug}"] uses unknown icon "${iconName}"`)
    }
  })

  test(`${key}: approvals, initialApprovedIds, and notifications stay in sync`, () => {
    const notifApprovalIds = new Set(
      dataset.initialNotifications.filter(note => note.kind === 'you').map(note => note.approvalId)
    )

    for (const taskId of dataset.approvalTaskIds) {
      assert.ok(
        notifApprovalIds.has(taskId),
        `${key}: approvalTaskId "${taskId}" has no matching kind === "you" notification in initialNotifications`
      )
    }

    const approvedSet = new Set(dataset.initialApprovedIds)

    for (const task of dataset.taskRuns) {
      if (task.status === 'approved') {
        assert.ok(
          approvedSet.has(task.id),
          `${key}: task "${task.id}" has status === "approved" but is missing from initialApprovedIds`
        )
      }
    }
  })

  test(`${key}: brain askPresets, schedules, evalMetrics, and alreadyReported cross-references are valid`, () => {
    const taskIds = new Set(dataset.taskRuns.map(task => task.id))
    const deptSlugs = new Set(dataset.runs.map(run => run.slug))
    const deptNames = new Set(dataset.runs.map(run => run.department))
    const roleNames = new Set(dataset.roles.map(role => role.name))

    for (const preset of dataset.brain.askPresets) {
      assert.ok(
        preset.relatedTaskId && taskIds.has(preset.relatedTaskId),
        `${key}: askPreset "${preset.id}" has invalid relatedTaskId "${preset.relatedTaskId}"`
      )
    }

    for (const schedule of dataset.brain.schedules) {
      assert.ok(
        deptSlugs.has(schedule.deptSlug),
        `${key}: schedule "${schedule.id}" has invalid deptSlug "${schedule.deptSlug}"`
      )
    }

    for (const metric of dataset.brain.evalMetrics) {
      assert.ok(
        deptNames.has(metric.deptName),
        `${key}: evalMetric "${metric.id}" has invalid deptName "${metric.deptName}"`
      )
    }

    for (const report of dataset.brain.alreadyReported) {
      assert.ok(
        roleNames.has(report.reportedBy),
        `${key}: alreadyReported "${report.id}" has invalid reportedBy role "${report.reportedBy}"`
      )
    }
  })

  test(`${key}: has unlocked ownerRule, optional integration, backHref, and consistent weekly totals`, () => {
    assert.ok(
      dataset.brain.ownerRules.some(rule => !rule.locked),
      `${key}: must have at least 1 unlocked ownerRule`
    )
    assert.ok(
      dataset.integrations.some(item => !item.defaultConnected),
      `${key}: must have at least 1 optional integration (defaultConnected: false)`
    )
    assert.equal(dataset.backHref, '/#work-agents', `${key}: backHref must be "/#work-agents"`)

    const perDaySum = dataset.perDay.reduce((a, b) => a + b, 0)

    assert.equal(perDaySum, dataset.weekTotal, `${key}: perDay sum (${perDaySum}) !== weekTotal (${dataset.weekTotal})`)

    for (let i = 0; i < dataset.perDay.length; i += 1) {
      const deptSum = Object.values(dataset.weekByDept).reduce((sum, series) => sum + (series[i] ?? 0), 0)

      assert.equal(
        deptSum,
        dataset.perDay[i],
        `${key}: weekByDept sum on day ${i} (${deptSum}) !== perDay[${i}] (${dataset.perDay[i]})`
      )
    }
  })
}

test('NAV_ENTRIES owns includes /agent-demo, /accounting-demo, and /clinic-demo', () => {
  const portfolio = NAV_ENTRIES.find(entry => entry.label === 'Portfolio')

  assert.ok(portfolio, 'Missing Portfolio entry in NAV_ENTRIES')
  for (const route of ['/agent-demo', '/accounting-demo', '/clinic-demo']) {
    assert.ok(portfolio.owns?.includes(route), `Portfolio owns must include "${route}"`)
  }
})

test('matchBrainQuery disambiguates key queries across all 3 demos', () => {
  const clinicResult = matchBrainQuery({
    rawQuery: 'What is required for Maxicare?',
    askPresets: CLINIC_DATASET.brain.askPresets,
    ownerRules: CLINIC_DATASET.brain.ownerRules,
    learnedMemories: CLINIC_DATASET.brain.learnedMemories,
    clientIndex: CLINIC_DATASET.brain.clientIndex,
    alreadyReported: CLINIC_DATASET.brain.alreadyReported
  })

  assert.match(clinicResult.answer, /Maxicare/i, `Expected Maxicare answer, got: ${clinicResult.answer}`)
  assert.doesNotMatch(clinicResult.question, /sterilization|chair/i)
  assert.doesNotMatch(clinicResult.answer, /sterilization|chair/i)

  const brightfoldResult = matchBrainQuery({
    rawQuery: 'What is the battery price?',
    askPresets: BRIGHTFOLD_DATASET.brain.askPresets,
    ownerRules: BRIGHTFOLD_DATASET.brain.ownerRules,
    learnedMemories: BRIGHTFOLD_DATASET.brain.learnedMemories,
    clientIndex: BRIGHTFOLD_DATASET.brain.clientIndex,
    alreadyReported: BRIGHTFOLD_DATASET.brain.alreadyReported
  })

  assert.equal(brightfoldResult.id, 'bf-ask-1', `Expected Dana battery price preset bf-ask-1, got ${brightfoldResult.id}`)
  assert.match(brightfoldResult.answer, /\$8,200/)
  assert.match(brightfoldResult.answer, /\$9,800/)

  const accountingResult = matchBrainQuery({
    rawQuery: 'Should we file 2550Q for Harbourline?',
    askPresets: ACCOUNTING_DATASET.brain.askPresets,
    ownerRules: ACCOUNTING_DATASET.brain.ownerRules,
    learnedMemories: ACCOUNTING_DATASET.brain.learnedMemories,
    clientIndex: ACCOUNTING_DATASET.brain.clientIndex,
    alreadyReported: ACCOUNTING_DATASET.brain.alreadyReported
  })

  assert.notEqual(accountingResult.id, 'af-ask-1', '2550Q Harbourline query must not misfire to Manila Bean 8% flat-tax preset')
})

function readAllFiles(paths) {
  return paths.map(path => ({ path, text: readFileSync(path, 'utf8') }))
}

test('purity regressions: zero stale or leaked strings across all 3 demos', () => {
  const brightfoldFiles = readAllFiles([
    'src/components/agent-dashboard/brightfold-brain.ts',
    'src/components/agent-dashboard/data.ts',
    ...brightfoldRuns.files.map(file => `src/content/agent-runs/${file}`)
  ])

  for (const forbidden of ['Austin Energy', '9.6 kW', '13.5 kWh', 'Marcus Alvarez', 'Privacy check']) {
    for (const { path, text } of brightfoldFiles) {
      assert.ok(!text.includes(forbidden), `Forbidden Brightfold string "${forbidden}" found in ${path}`)
    }
  }

  const accountingFiles = readAllFiles([
    'src/components/agent-dashboard/accounting-data.ts',
    'src/components/agent-dashboard/accounting-brain.ts',
    ...accountingRuns.files.map(file => `src/content/accounting-runs/${file}`)
  ])

  for (const forbidden of ['5 accounting departments', '5 departments', '10 fixed', 'Manila Bean Trading']) {
    for (const { path, text } of accountingFiles) {
      assert.ok(!text.includes(forbidden), `Forbidden Accounting string "${forbidden}" found in ${path}`)
    }
  }

  // Recipient email marco@example.com is valid for client drafts (e.g. "Saved to marco@example.com"),
  // but Alder & Finch must never sign an email with the client's address.
  for (const { path, text } of accountingFiles) {
    assert.ok(
      !/Alder\s*&\s*Finch[^"'`]*marco@example\.com/i.test(text),
      `Email signature signed with marco@example.com in ${path}`
    )
    assert.ok(
      !/Best regards[^"'`]*marco@example\.com/i.test(text),
      `Best regards signature contains marco@example.com in ${path}`
    )
  }

  const periodCloseJson = readFileSync('src/content/accounting-runs/period-close.json', 'utf8')

  assert.ok(!periodCloseJson.includes('marco@example.com'), 'period-close.json must not sign with marco@example.com')

  const clinicFiles = readAllFiles([
    'src/components/agent-dashboard/clinic-data.ts',
    'src/components/agent-dashboard/clinic-brain.ts',
    ...clinicRuns.files.map(file => `src/content/clinic-runs/${file}`)
  ])

  for (const forbidden of ['Miguel Tan', 'bill-tricia', 'chat-tricia', 'inv-andrea', 'Chair 3']) {
    for (const { path, text } of clinicFiles) {
      assert.ok(!text.includes(forbidden), `Forbidden Clinic string "${forbidden}" found in ${path}`)
    }
  }
})
