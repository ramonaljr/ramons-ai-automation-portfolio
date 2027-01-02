import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)

const source = await readFile(new URL('../src/lib/mission-control/views.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const moduleExports = {}

new Function('exports', javascript)(moduleExports)
const { VIEWS, VIEW_TABS, PIPELINE_SUB_TABS, parseRoute, makeRoute, formatRoute, tabFor } = moduleExports

const missionsSource = await readFile(new URL('../src/lib/mission-control/missions.ts', import.meta.url), 'utf8')
const missionsJs = ts.transpileModule(missionsSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const missionsExports = {}

new Function('require', 'exports', missionsJs)(require, missionsExports)

const agentBoardSource = await readFile(
  new URL('../src/app/(dashboard)/dashboards/mission-control/agent-board.tsx', import.meta.url),
  'utf8'
)

const agentBoardJs = ts.transpileModule(agentBoardSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    jsx: ts.JsxEmit.ReactJSX,
    target: ts.ScriptTarget.ES2022
  }
}).outputText

const agentBoardExports = {}

new Function('require', 'exports', agentBoardJs)(() => () => null, agentBoardExports)

const boardSource = await readFile(new URL('../src/lib/mission-control/board.ts', import.meta.url), 'utf8')
const boardJs = ts.transpileModule(boardSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const boardExports = {}

new Function('require', 'exports', boardJs)(require, boardExports)

const sampleSource = await readFile(new URL('../src/lib/mission-control/sample.ts', import.meta.url), 'utf8')
const sampleJs = ts.transpileModule(sampleSource, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
const sampleExports = {}

new Function('require', 'exports', sampleJs)(require, sampleExports)

async function loadPureTsxExports(relativePath) {
  const tsxSource = await readFile(new URL(relativePath, import.meta.url), 'utf8')

  const js = ts.transpileModule(tsxSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText

  const exportsObj = {}

  const stub = new Proxy(() => null, {
    get: (_target, prop) => {
      if (prop === 'missionAssignees') return missionsExports.missionAssignees
      if (prop === 'missionTemplates') return missionsExports.missionTemplates

      return () => null
    }
  })

  new Function('require', 'exports', js)(
    specifier => {
      if (specifier === '@/lib/mission-control/missions') return missionsExports
      if (specifier === '../agent-board') return agentBoardExports
      if (specifier === '@/lib/mission-control/board') return boardExports

      return stub
    },
    exportsObj
  )

  return exportsObj
}

test('lists the 12 Mission Control pages in sidebar order', () => {
  assert.deepEqual(
    [...VIEWS],
    [
      'home',
      'inbox',
      'pipeline',
      'tasks',
      'agents',
      'hermes',
      'workflows',
      'knowledge',
      'connections',
      'schedules',
      'analytics',
      'settings'
    ]
  )
  assert.deepEqual([...PIPELINE_SUB_TABS], ['leads', 'outreach', 'pipeline', 'clients', 'scorecard', 'upwork'])
})

test('every tab has one address of its own that opens it again', () => {
  const seen = new Set()

  for (const view of VIEWS) {
    for (const tab of VIEW_TABS[view].length ? VIEW_TABS[view] : [null]) {
      const address = formatRoute(makeRoute(view, { tab }))

      assert.equal(seen.has(address), false, `#${address} is used twice`)
      seen.add(address)
      assert.deepEqual(parseRoute('#' + address), { view, tab, missionId: null, dept: null }, `#${address}`)
    }
  }

  assert.equal(formatRoute(makeRoute('inbox', { tab: 'approvals' })), 'inbox/approvals')
  assert.equal(formatRoute(makeRoute('inbox')), 'inbox')
})

test('a page opened without a tab shows its first tab', () => {
  assert.equal(makeRoute('pipeline').tab, 'leads')
  assert.equal(makeRoute('inbox').tab, 'alerts')
  assert.equal(parseRoute('#agents/nope').tab, 'roster')
  assert.equal(parseRoute('#pipeline/nope').tab, 'leads')
  assert.equal(tabFor('settings', 'approvals'), 'appearance')
})

test('workflow addresses carry a mission or a department', () => {
  const at = value => {
    const { view, missionId, dept } = parseRoute(value)

    return [view, missionId, dept]
  }

  assert.deepEqual(at('#workflow:mission-42'), ['workflows', 'mission-42', null])
  assert.deepEqual(at('#workflow:m%2F1'), ['workflows', 'm/1', null])
  assert.deepEqual(at('#workflow:'), ['workflows', null, null])
  assert.deepEqual(at('#workflow:%E0%A4%A'), ['workflows', '%E0%A4%A', null])
  assert.deepEqual(at('#workflows:Sales%20%26%20Revenue'), ['workflows', null, 'Sales & Revenue'])
  assert.deepEqual(at('#workflows:'), ['workflows', null, null])

  assert.equal(formatRoute(makeRoute('workflows', { missionId: 'abc 123' })), 'workflow:abc%20123')
  assert.equal(formatRoute(makeRoute('workflows', { dept: 'Sales & Revenue' })), 'workflows:Sales%20%26%20Revenue')
  assert.equal(formatRoute(makeRoute('home', { missionId: 'abc' })), 'home')
})

test('links saved before the 12-page layout still open the same content', () => {
  const cases = {
    // The pages that moved
    conversations: 'hermes',
    notifications: 'inbox',
    prompts: 'knowledge/briefs',
    integrations: 'connections',
    automations: 'schedules',
    audit: 'analytics/audit',

    // Older colon addresses and names
    'pipeline:leads': 'pipeline/leads',
    'pipeline:upwork': 'pipeline/upwork',
    pipeline: 'pipeline',
    overview: 'home',
    today: 'home',
    brief: 'home',
    activity: 'home',
    leads: 'pipeline/leads',
    outreach: 'pipeline/outreach',
    clients: 'pipeline/clients',
    scorecard: 'pipeline/scorecard',
    upwork: 'pipeline/upwork',
    map: 'agents',
    roster: 'agents',
    inbox: 'inbox',
    outbox: 'inbox/outgoing',
    chat: 'hermes',
    approvals: 'inbox/approvals',
    flows: 'workflows',
    swarms: 'workflows',
    dag: 'workflows',
    canvas: 'workflows',
    missions: 'tasks/missions',
    timeline: 'tasks',
    board: 'tasks',
    content: 'knowledge',
    library: 'knowledge',
    memory: 'knowledge/memory',
    know: 'knowledge',
    links: 'connections',
    connectors: 'connections',
    schedule: 'schedules',
    rhythms: 'schedules',
    autos: 'schedules',
    numbers: 'analytics',
    performance: 'analytics',
    subscriptions: 'analytics/spend',
    subs: 'analytics/spend',
    spend: 'analytics/spend',
    notes: 'inbox',
    waiting: 'inbox',

    // Removed views fall back to home
    console: 'home',
    terminal: 'home',
    suite: 'home',
    products: 'home',
    launch: 'home'
  }

  for (const [old, next] of Object.entries(cases)) {
    assert.equal(formatRoute(parseRoute('#' + old)), next, `#${old} -> #${next}`)
  }

  for (const value of ['', '#', '#nope', '#__proto__', '#constructor', undefined, null]) {
    assert.equal(parseRoute(value).view, 'home')
  }
})

test('mission-approvals supports multi-action staging, Agent-staged badge, and canonical payload fields', async () => {
  const approvalsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/mission-approvals.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(approvalsSource.includes('Agent-staged'), true)
  assert.match(approvalsSource, /for \(const action of readyActions\)/)
  assert.match(approvalsSource, /cc:\s*cc\.trim\(\)/)
  assert.match(approvalsSource, /threadId:\s*threadId\.trim\(\)/)

  for (const key of [
    'recipient',
    'subject',
    'body',
    'cc',
    'threadId',
    'client',
    'amount',
    'description',
    'record',
    'stage',
    'folder',
    'docTitle',
    'content',
    'tab',
    'row',
    'channel',
    'message',
    'signerEmail',
    'sowTitle'
  ]) {
    assert.equal(approvalsSource.includes(key), true, `Missing canonical payload key ${key}`)
  }
})

test('schedules-view includes all 8 canonical scheduled workflows and AutomationFlowCards', async () => {
  const automationsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/schedules-view.tsx', import.meta.url),
    'utf8'
  )

  for (const wf of [
    'founder_brief',
    'weekly_review',
    'lead_review',
    'milestone_billing',
    'renewal_review',
    'outbound_prospecting',
    'content_campaign',
    'ops_audit'
  ]) {
    assert.equal(automationsSource.includes(`'${wf}'`), true, `Missing scheduled workflow ${wf}`)
  }

  assert.equal(automationsSource.includes('AutomationFlowCards'), true)
})

test('knowledge-view attributes Agent-published vs Owner SOP, supports 16k markdown, and mounts AgentMemoryRail', async () => {
  const knowledgeSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/knowledge-view.tsx', import.meta.url),
    'utf8'
  )

  assert.match(knowledgeSource, /16000/)
  assert.match(knowledgeSource, /<AgentMemoryRail/)

  const { getPublicationBadge } = await loadPureTsxExports(
    '../src/app/(dashboard)/dashboards/mission-control/views/knowledge-view.tsx'
  )

  assert.equal(
    getPublicationBadge(
      { id: '1', engagementId: null, departments: ['marketing'], currentVersion: 1, updatedAt: '', versions: [] },
      { version: 1, title: 'Campaign Brief', kind: 'artifact', content: 'x', createdAt: '' }
    ).label,
    'Agent-published'
  )

  assert.equal(
    getPublicationBadge(
      { id: '2', engagementId: null, departments: [], currentVersion: 1, updatedAt: '', versions: [] },
      { version: 1, title: 'Billing SOP', kind: 'sop', content: 'x', createdAt: '' }
    ).label,
    'Owner SOP'
  )

  assert.equal(
    getPublicationBadge(
      {
        id: '3',
        engagementId: null,
        departments: ['operations'],
        source: 'agent',
        currentVersion: 1,
        updatedAt: '',
        versions: []
      },
      { version: 1, title: 'Ops Runbook', kind: 'sop', content: 'x', createdAt: '' }
    ).label,
    'Agent-published'
  )
})

test('live-missions includes the 4 Agency OS templates and MissionApprovals', async () => {
  const liveMissionsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/live-missions.tsx', import.meta.url),
    'utf8'
  )

  for (const tpl of ['outbound_prospecting', 'pre_call_brief', 'post_call_proposal', 'support_triage']) {
    assert.equal(liveMissionsSource.includes(`'${tpl}'`), true, `live-missions missing ${tpl}`)
  }

  assert.equal(liveMissionsSource.includes("mission.template === 'client_kickoff' && <MissionApprovals"), false)
  assert.equal(liveMissionsSource.includes('<MissionApprovals missionId={mission.id} mission={mission} />'), true)
})

test('Kanban board defines 6 canonical lanes, normalizes mission/Hermes statuses, and expands sample tasks', async () => {
  const { KANBAN_LANES, normalizeKanbanStatus } = agentBoardExports

  assert.deepEqual(
    KANBAN_LANES.map(lane => lane.id),
    ['backlog', 'todo', 'in_progress', 'blocked', 'review', 'done']
  )

  const expectedMappings = {
    triage: 'backlog',
    waiting: 'backlog',
    todo: 'todo',
    ready: 'todo',
    running: 'in_progress',
    in_progress: 'in_progress',
    blocked: 'blocked',
    returned: 'blocked',
    review: 'review',
    submitted: 'review',
    done: 'done',
    accepted: 'done'
  }

  for (const [raw, canonical] of Object.entries(expectedMappings)) {
    assert.equal(normalizeKanbanStatus(raw), canonical, `Expected ${raw} -> ${canonical}`)
  }

  const { mapMissionsToBoardTasks } = await loadPureTsxExports(
    '../src/app/(dashboard)/dashboards/mission-control/views/tasks-view.tsx'
  )

  const mapped = mapMissionsToBoardTasks([
    {
      id: 'm-active',
      engagementId: null,
      template: 'client_kickoff',
      title: 'Acme Kickoff',
      objective: 'Onboard Acme',
      definitionOfDone: 'Signed',
      sourceContext: null,
      priority: 'high',
      status: 'in_progress',
      lifecycle: 'active',
      version: 1,
      dueAt: null,
      createdAt: '',
      updatedAt: '',
      audit: [],
      assignments: [
        {
          id: 'a-1',
          key: 'scope',
          department: 'Chief of Staff',
          assignee: 'nash',
          title: 'Confirm scope',
          instructions: 'Verify SOW',
          executionMode: 'worker',
          status: 'accepted',
          version: 1,
          dependsOn: [],
          dueAt: null,
          artifact: { kind: 'note', reference: 'ref-1', summary: 'Scope confirmed' },
          handoffTo: ['kickoff']
        },
        {
          id: 'a-2',
          key: 'kickoff',
          department: 'Delivery & Client Operations',
          assignee: 'delivery-client-ops',
          title: 'Send kickoff',
          instructions: 'Draft email',
          executionMode: 'worker',
          status: 'submitted',
          version: 1,
          dependsOn: ['scope'],
          dueAt: null,
          artifact: null,
          handoffTo: []
        }
      ]
    },
    {
      id: 'm-canceled',
      engagementId: null,
      template: 'custom_mission',
      title: 'Canceled Mission',
      objective: 'Ignore',
      definitionOfDone: 'Done',
      sourceContext: null,
      priority: 'low',
      status: 'canceled',
      lifecycle: 'canceled',
      version: 1,
      dueAt: null,
      createdAt: '',
      updatedAt: '',
      audit: [],
      assignments: [
        {
          id: 'a-3',
          key: 'skip',
          department: 'Operations',
          assignee: 'operations',
          title: 'Should not appear',
          instructions: 'Skip',
          executionMode: 'worker',
          status: 'ready',
          version: 1,
          dependsOn: [],
          dueAt: null,
          artifact: null,
          handoffTo: []
        }
      ]
    }
  ])

  assert.equal(mapped.length, 2)
  assert.equal(mapped[0].status, 'done')
  assert.equal(mapped[0].source, 'mission')
  assert.equal(mapped[0].missionTitle, 'Acme Kickoff')
  assert.deepEqual(mapped[0].children, ['Send kickoff'])
  assert.equal(mapped[1].status, 'review')
  assert.deepEqual(mapped[1].parents, ['Confirm scope'])

  const sampleLanes = new Set(
    sampleExports.missionControlSample.tasks.map(task => normalizeKanbanStatus(task.status))
  )

  for (const lane of KANBAN_LANES) {
    assert.equal(sampleLanes.has(lane.id), true, `Sample tasks missing lane ${lane.id}`)
  }
})

test('Tokari shell, Workflows n8n Canvas, Pipeline transfer, and Wallpaper presets stay wired', async () => {
  const dir = '../src/app/(dashboard)/dashboards/mission-control/'
  const shell = await readFile(new URL(`${dir}mission-control.tsx`, import.meta.url), 'utf8')
  const home = await readFile(new URL(`${dir}views/home-view.tsx`, import.meta.url), 'utf8')
  const workflows = await readFile(new URL(`${dir}views/workflows-view.tsx`, import.meta.url), 'utf8')
  const canvas = await readFile(new URL(`${dir}components/mc-n8n-canvas.tsx`, import.meta.url), 'utf8')
  const pipeline = await readFile(new URL(`${dir}views/pipeline-view.tsx`, import.meta.url), 'utf8')
  const appearance = await readFile(new URL(`${dir}appearance.css`, import.meta.url), 'utf8')
  const approvals = await readFile(new URL(`${dir}mission-approvals.tsx`, import.meta.url), 'utf8')
  const approvalItem = await readFile(new URL(`${dir}components/approval-item.tsx`, import.meta.url), 'utf8')
  const agents = await readFile(new URL(`${dir}views/agents-view.tsx`, import.meta.url), 'utf8')
  const runtime = await readFile(new URL(`${dir}runtime-limits.tsx`, import.meta.url), 'utf8')
  const traceWaterfall = await readFile(new URL(`${dir}components/mission-trace-waterfall.tsx`, import.meta.url), 'utf8')
  const ideasPage = await readFile(new URL('../src/app/(dashboard)/dashboards/ideas/page.tsx', import.meta.url), 'utf8')

  // Shell keeps all 14 Tokari views and drops removed modules
  assert.match(shell, /mc-v2/)
  assert.match(shell, /<AppearanceSettings/)
  assert.doesNotMatch(shell, /BotCity|TokenCapital|SuiteView|SubscriptionsView|ConsoleView/)
  assert.match(shell, /<TasksView[\s\S]*onOpenWorkflow=\{onOpenWorkflow\}/)

  // Home view wires quickApproveAction + WaitingOnYouPanel + Pipeline pulse
  assert.match(home, /quickApproveAction/)
  assert.match(home, /<WaitingOnYouPanel/)
  assert.match(home, /usePipelineSnapshot/)

  // Workflows two-level Swarm + n8n Canvas
  assert.match(workflows, /<McN8nCanvas/)
  assert.match(workflows, /<ConsultThread/)
  assert.match(canvas, /mc-n8n-edge is-consult/)
  assert.match(canvas, /<ProposedMemories/)
  assert.match(canvas, /<ConsultThread/)
  assert.match(canvas, /MissionTraceWaterfall/)

  // Pipeline transfer has all 6 sub-tabs + onOpenWorkflow
  for (const tab of ['leads', 'outreach', 'pipeline', 'clients', 'scorecard', 'upwork']) {
    assert.equal(pipeline.includes(`id: '${tab}'`), true, `pipeline-view missing tab ${tab}`)
  }

  assert.match(pipeline, /onOpenWorkflow/)

  // Wallpaper & Glass CSS preservation
  for (const preset of ['paper', 'blossom', 'tokyo', 'maple', 'obsidian']) {
    assert.match(appearance, new RegExp(`data-wallpaper='${preset}'`), `Missing wallpaper preset ${preset}`)
  }

  for (const token of ['--mc-frost', '--mc-gblur', '--mc-wall-dim']) {
    assert.equal(appearance.includes(token), true, `Missing appearance token ${token}`)
  }

  // Approvals & agents & runtime & trace waterfall integrity
  assert.match(approvals, /from ['"]@\/components\/ui\/alert-banner['"]/)
  assert.match(approvals, /from ['"]@\/components\/ui\/empty-state['"]/)
  assert.match(approvalItem, /disabled=\{disabled \|\| !confirmed\}/)
  assert.match(agents, /EvalScorecard/)
  assert.match(runtime, /Live Hermes Profiles/)
  assert.match(runtime, /Server-Enforced Connector Gates/)
  assert.equal(traceWaterfall.includes('attempt?.startedAt'), true)
  assert.match(ideasPage, /redirect\('\/dashboard#ideas'\)/)
})

test('Mission Control v2 has zero unstyled custom classes, zero undefined CSS vars, static /dashboard links, and single create-mission listener', async () => {
  const { readdirSync, readFileSync, existsSync, statSync } = await import('node:fs')
  const { resolve, dirname, join, relative } = await import('node:path')
  const { fileURLToPath } = await import('node:url')

  const root = resolve(fileURLToPath(new URL('../src/app/(dashboard)/dashboards/mission-control', import.meta.url)))

  function walk(dir) {
    const out = []

    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)

      if (entry.isDirectory()) out.push(...walk(full))
      else if (/\.(ts|tsx|css)$/.test(full)) out.push(full)
    }

    return out
  }

  const allFiles = walk(root)
  const visited = new Set()
  const queue = [join(root, 'page.tsx')]

  while (queue.length > 0) {
    const cur = queue.shift()

    if (visited.has(cur)) continue
    visited.add(cur)
    const text = readFileSync(cur, 'utf8')

    for (const match of text.matchAll(/(?:from\s+|import\s+)["'](\.[^"']+)["']/g)) {
      const base = resolve(dirname(cur), match[1])

      for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.css`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
        if (existsSync(cand) && statSync(cand).isFile()) {
          queue.push(cand)
          break
        }
      }
    }
  }

  const cssFiles = allFiles.filter(f => visited.has(f) && f.endsWith('.css'))
  const cssText = cssFiles.map(f => readFileSync(f, 'utf8')).join('\n')
  const definedClasses = new Set([...cssText.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map(m => m[1]))
  const definedVars = new Set([...cssText.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map(m => m[1]))

  const undefinedVars = []

  for (const file of cssFiles) {
    const text = readFileSync(file, 'utf8')

    for (const match of text.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)) {
      if (!definedVars.has(match[1]) && !match[1].startsWith('--font-')) {
        undefinedVars.push(`${relative(root, file)}:${match[1]}`)
      }
    }
  }

  assert.deepEqual([...new Set(undefinedVars)], [], 'Undefined CSS variables found')

  const unstyled = []
  const dashboardLinks = []
  const createListeners = []

  for (const file of allFiles.filter(f => visited.has(f) && f.endsWith('.tsx'))) {
    const rel = relative(root, file)
    const text = readFileSync(file, 'utf8')

    for (const match of text.matchAll(/className=(?:["']([^"']+)["']|\{[`"']([^`"']+)[`"']\})/g)) {
      for (const cls of (match[1] || match[2] || '').split(/\s+/).filter(Boolean)) {
        if (/^(mc|aos|agent|cdp|bfs)-/.test(cls) && !definedClasses.has(cls)) {
          unstyled.push(`${rel}:.${cls}`)
        }
      }
    }

    if (/<Link\b[^>]*href=['"]\/dashboard['"]/.test(text)) dashboardLinks.push(rel)
    if (text.includes("addEventListener('mc-open-create-mission'")) createListeners.push(rel)
  }

  assert.deepEqual([...new Set(unstyled)], [], 'Unstyled custom classes found')
  assert.deepEqual(dashboardLinks, [], 'Static /dashboard must use <a>, not <Link>')
  assert.equal(createListeners.length, 1, `Expected 1 mc-open-create-mission listener, got: ${createListeners.join(', ')}`)
})
