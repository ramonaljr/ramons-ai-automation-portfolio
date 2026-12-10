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
const { parseView, VIEWS } = moduleExports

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

test('lists the views in nav order', () => {
  assert.deepEqual([...VIEWS], ['overview', 'agents', 'tasks', 'schedule', 'content', 'console', 'subscriptions', 'suite'])
})

test('reads new view names from the hash', () => {
  for (const view of VIEWS) assert.equal(parseView('#' + view), view)
  assert.equal(parseView('tasks'), 'tasks')
})

test('maps old view names', () => {
  const cases = {
    today: 'overview',
    brief: 'overview',
    activity: 'overview',
    missions: 'tasks',
    timeline: 'tasks',
    approvals: 'tasks',
    board: 'tasks',
    map: 'agents',
    settings: 'schedule',
    rhythms: 'schedule',
    library: 'content',
    terminal: 'console',
    swarms: 'console',
    subs: 'subscriptions',
    spend: 'subscriptions',
    products: 'suite',
    launch: 'suite'
  }

  for (const [old, next] of Object.entries(cases)) assert.equal(parseView('#' + old), next)
})

test('falls back to overview', () => {
  for (const value of ['', '#', '#nope', '#__proto__', '#constructor', undefined, null]) {
    assert.equal(parseView(value), 'overview')
  }
})

test('console-view wires AI Console endpoint, slash commands, 4 new templates, swarmConfig, and DAG preview', async () => {
  const consoleSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/console-view.tsx', import.meta.url),
    'utf8'
  )

  assert.match(consoleSource, /fetch\(['"]\/api\/mission-control\/console['"]/)
  assert.match(consoleSource, /getSupabase\(\)\?\.auth\.getSession\(\)/)
  assert.match(consoleSource, /Authorization:\s*`Bearer \$\{token\}`/)

  for (const cmd of ['/status', '/blockers', '/approvals', '/outbound', '/precall', '/proposal', '/support']) {
    assert.equal(consoleSource.includes(`'${cmd}'`), true, `Missing slash command ${cmd}`)
  }

  for (const tpl of ['outbound_prospecting', 'pre_call_brief', 'post_call_proposal', 'support_triage']) {
    assert.equal(consoleSource.includes(`'${tpl}'`), true, `Missing SWARM_TEMPLATES entry ${tpl}`)
  }

  assert.match(consoleSource, /swarmConfig:\s*\{\s*topology,\s*team,\s*capabilities\s*\}/)

  const { buildSwarmDagPreview } = await loadPureTsxExports(
    '../src/app/(dashboard)/dashboards/mission-control/views/console-view.tsx'
  )

  const pipeline = buildSwarmDagPreview('pipeline', ['marketing', 'sales-revenue-ops'], 'Outbound')

  assert.equal(pipeline.length, 3)
  assert.deepEqual(pipeline[0].dependsOn, [])
  assert.deepEqual(pipeline[1].dependsOn, [pipeline[0].id])
  assert.equal(pipeline[2].assignee, 'miku')
  assert.deepEqual(pipeline[2].dependsOn, [pipeline[1].id])

  const star = buildSwarmDagPreview('star', ['sales-revenue-ops', 'marketing'], 'Brief')

  assert.equal(star.length, 3)
  assert.deepEqual(star[0].dependsOn, [])
  assert.deepEqual(star[1].dependsOn, [])
  assert.equal(star[2].assignee, 'miku')
  assert.deepEqual(star[2].dependsOn, [star[0].id, star[1].id])

  const hierarchical = buildSwarmDagPreview('hierarchical', ['nash', 'delivery-client-ops', 'finance-back-office'], 'SOW')

  assert.equal(hierarchical.length, 4)
  assert.equal(hierarchical[0].assignee, 'nash')
  assert.deepEqual(hierarchical[0].dependsOn, [])
  assert.deepEqual(hierarchical[1].dependsOn, [hierarchical[0].id])
  assert.deepEqual(hierarchical[2].dependsOn, [hierarchical[0].id])
  assert.equal(hierarchical[3].assignee, 'miku')
  assert.deepEqual(hierarchical[3].dependsOn, [hierarchical[1].id, hierarchical[2].id])

  const mesh = buildSwarmDagPreview('mesh', ['client-success', 'engineering-data'], 'Support')

  assert.equal(mesh.length, 4)
  assert.deepEqual(mesh[0].dependsOn, [])
  assert.deepEqual(mesh[1].dependsOn, [])
  assert.equal(mesh[2].assignee, 'qa')
  assert.deepEqual(mesh[2].dependsOn, [mesh[0].id, mesh[1].id])
  assert.equal(mesh[3].assignee, 'nash')
  assert.deepEqual(mesh[3].dependsOn, [mesh[2].id])
})

test('mission-approvals supports multi-action staging, Agent-staged badge, and canonical payload fields', async () => {
  const approvalsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/mission-approvals.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(approvalsSource.includes('Agent-staged'), true)
  assert.equal(approvalsSource.includes('Approve all staged'), true)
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

test('schedule-view includes all 8 canonical scheduled workflows', async () => {
  const scheduleSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/schedule-view.tsx', import.meta.url),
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
    assert.equal(scheduleSource.includes(`'${wf}'`), true, `Missing scheduled workflow ${wf}`)
  }
})

test('content-view attributes Agent-published vs Owner SOP and supports 16k markdown', async () => {
  const contentSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/content-view.tsx', import.meta.url),
    'utf8'
  )

  assert.match(contentSource, /16000/)

  const { getPublicationBadge } = await loadPureTsxExports(
    '../src/app/(dashboard)/dashboards/mission-control/views/content-view.tsx'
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

test('live-missions and command-drawer include the 4 new Agency OS templates', async () => {
  const liveMissionsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/live-missions.tsx', import.meta.url),
    'utf8'
  )

  const drawerSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/command-drawer.tsx', import.meta.url),
    'utf8'
  )

  for (const tpl of ['outbound_prospecting', 'pre_call_brief', 'post_call_proposal', 'support_triage']) {
    assert.equal(liveMissionsSource.includes(`'${tpl}'`), true, `live-missions missing ${tpl}`)
    assert.equal(drawerSource.includes(`'${tpl}'`), true, `command-drawer missing ${tpl}`)
  }

  for (const cmd of ['/outbound', '/precall', '/proposal', '/support']) {
    assert.equal(drawerSource.includes(`'${cmd}'`), true, `command-drawer missing ${cmd}`)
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

test('Mission Control and Ideas Tab wire installed UI Stacks primitives and workflow canvases', async () => {
  const approvalsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/mission-approvals.tsx', import.meta.url),
    'utf8'
  )

  assert.match(approvalsSource, /from ['"]@\/components\/ui\/approval-request['"]/)
  assert.match(approvalsSource, /from ['"]@\/components\/ui\/alert-banner['"]/)
  assert.match(approvalsSource, /from ['"]@\/components\/ui\/empty-state['"]/)
  assert.equal(approvalsSource.includes('allowAlways={false}'), true)
  assert.equal(approvalsSource.includes("'invoice_draft'"), true)
  assert.equal(approvalsSource.includes("'contract_send'"), true)

  const overviewSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/overview-view.tsx', import.meta.url),
    'utf8'
  )

  assert.match(overviewSource, /from ['"]@\/components\/ui\/ring-stats['"]/)
  assert.match(overviewSource, /from ['"]@\/components\/ui\/compare-bars['"]/)
  assert.match(overviewSource, /from ['"]@\/components\/ui\/alert-banner['"]/)

  const agentsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/agents-view.tsx', import.meta.url),
    'utf8'
  )

  assert.match(agentsSource, /from ['"]@\/components\/ui\/filter-chips['"]/)
  assert.match(agentsSource, /from ['"]@\/components\/ui\/progress['"]/)
  assert.match(agentsSource, /from ['"]@\/components\/ui\/donut-chart['"]/)
  assert.match(agentsSource, /from ['"]@\/components\/ui\/empty-state['"]/)

  const liveMissionsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/live-missions.tsx', import.meta.url),
    'utf8'
  )

  assert.match(liveMissionsSource, /from ['"]@\/components\/ui\/progress['"]/)
  assert.match(liveMissionsSource, /from ['"]@\/components\/ui\/alert-banner['"]/)
  assert.equal(liveMissionsSource.includes('MissionWorkflowCanvas'), true)

  const ideasWorkspaceSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/ideas/ideas-workspace.tsx', import.meta.url),
    'utf8'
  )

  assert.match(ideasWorkspaceSource, /from ['"]@\/components\/ui\/filter-chips['"]/)
  assert.match(ideasWorkspaceSource, /from ['"]@\/components\/ui\/progress['"]/)
  assert.match(ideasWorkspaceSource, /from ['"]@\/components\/ui\/alert-banner['"]/)
  assert.match(ideasWorkspaceSource, /from ['"]@\/components\/ui\/empty-state['"]/)

  const stageBarSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/ideas/components/stage-bar.tsx', import.meta.url),
    'utf8'
  )

  assert.match(stageBarSource, /from ['"]@\/components\/ui\/progress['"]/)

  const businessOutputSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/ideas/components/business-output.tsx', import.meta.url),
    'utf8'
  )

  assert.match(businessOutputSource, /from ['"]@\/components\/ui\/stat-card['"]/)
  assert.match(businessOutputSource, /from ['"]@\/components\/ui\/ring-stats['"]/)

  const automationOutputSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/ideas/components/automation-output.tsx', import.meta.url),
    'utf8'
  )

  assert.match(automationOutputSource, /from ['"]@\/components\/ui\/stat-card['"]/)
  assert.match(automationOutputSource, /from ['"]@\/components\/ui\/ring-stats['"]/)
  assert.equal(automationOutputSource.includes('ideas-workflow-canvas'), true)
})

test('Mission Control and Ideas Tab wire real backend-backed agentic UI patterns', async () => {
  const overviewSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/overview-view.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(overviewSource.includes('quickApproveAction'), true)
  assert.equal(overviewSource.includes('mc-live-filter-pills'), true)
  assert.equal(overviewSource.includes('MissionGoalRunCard'), true)
  assert.equal(overviewSource.includes('mc-overview-spotlight'), true)

  const agentsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/agents-view.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(agentsSource.includes('AgentAvatar'), true)
  assert.equal(agentsSource.includes('AgentMapGraph'), true)
  assert.equal(agentsSource.includes('EvalScorecard'), true)

  const liveMissionsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/live-missions.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(liveMissionsSource.includes('MissionTraceWaterfall'), true)
  assert.equal(liveMissionsSource.includes('MissionGoalRunCard'), true)
  assert.match(liveMissionsSource, /useState<'all' \| 'canvas' \| 'trace' \| 'goal'>\('all'\)/)
  assert.equal(liveMissionsSource.includes('mc-viz-stack'), true)

  const traceWaterfallSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/mission-trace-waterfall.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(traceWaterfallSource.includes('mission.audit'), true)
  assert.equal(traceWaterfallSource.includes('attempt?.startedAt'), true)
  assert.equal(traceWaterfallSource.includes('attempt?.finishedAt'), true)

  const approvalsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/mission-approvals.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(approvalsSource.includes('mc-preflight-confirm-box'), true)

  const scheduleSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/schedule-view.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(scheduleSource.includes('mc-sched-bars-14'), true)
  assert.equal(scheduleSource.includes('AutomationFlowCards'), true)

  const contentSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/content-view.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(contentSource.includes('Agent Memory'), true)
  assert.equal(contentSource.includes('Pause memory'), false)
  assert.equal(contentSource.includes('mc-content-split'), true)
  assert.equal(contentSource.includes('mc-memory-sidebar-group'), true)
  assert.equal(contentSource.includes('viewMode'), false)

  const connectorsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/connectors-modal.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(connectorsSource.includes('AutomationFlowCards'), true)

  const flowCardsSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/components/automation-flow-cards.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(flowCardsSource.includes('mc-flow-card'), true)

  const runtimeSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/runtime-limits.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(runtimeSource.includes('useMissionControl'), true)
  assert.equal(runtimeSource.includes('Live Hermes Profiles'), true)
  assert.equal(runtimeSource.includes('Server-Enforced Connector Gates'), true)
  assert.equal(runtimeSource.includes('TrustAndModels'), false)

  const consoleSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/mission-control/views/console-view.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(consoleSource.includes('Prompt Studio'), false)
  assert.equal(consoleSource.includes('mc-plan-card'), true)
  assert.equal(consoleSource.includes('mc-thread-trace'), true)
  assert.equal(consoleSource.includes('mc-deploy-split'), true)
  assert.equal(consoleSource.includes('mc-deploy-sticky'), true)

  const runChatSource = await readFile(
    new URL('../src/app/(dashboard)/dashboards/ideas/components/run-chat.tsx', import.meta.url),
    'utf8'
  )

  assert.equal(runChatSource.includes('ideas-thread-trace'), true)
})
