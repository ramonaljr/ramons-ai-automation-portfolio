import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadTs(relativePath) {
  const fileUrl = new URL(relativePath, import.meta.url)
  const source = readFileSync(fileUrl, 'utf8')
  const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const moduleExports = {}

  const localRequire = specifier => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      return loadTs(new URL(specifier + '.ts', fileUrl).href)
    }

    return require(specifier)
  }

  new Function('require', 'exports', javascript)(localRequire, moduleExports)

  return moduleExports
}

const { agentHeadcount, computeAgentOsSummary, formatCompactNumber, formatCountdown, relativeTimeShort } = loadTs(
  '../src/lib/mission-control/agentos-metrics.ts'
)

test('formatCompactNumber formats small, K, M, and B values', () => {
  assert.equal(formatCompactNumber(0), '0')
  assert.equal(formatCompactNumber(842), '842')
  assert.equal(formatCompactNumber(2290), '2.29K')
  assert.equal(formatCompactNumber(2_930_000), '2.93M')
  assert.equal(formatCompactNumber(1_500_000_000), '1.5B')
  assert.equal(formatCompactNumber(Number.NaN), '0')
})

test('formatCountdown formats future targets and due-now states', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)

  assert.equal(formatCountdown(new Date(now + 45_000).toISOString(), now), 'in 45s')
  assert.equal(formatCountdown(new Date(now + 12 * 60_000).toISOString(), now), 'in 12m')
  assert.equal(formatCountdown(new Date(now + 3 * 3_600_000).toISOString(), now), 'in 3h')
  assert.equal(formatCountdown(new Date(now + 2 * 86_400_000).toISOString(), now), 'in 2d')
  assert.equal(formatCountdown(new Date(now - 5_000).toISOString(), now), 'due now')
  assert.equal(formatCountdown(null, now), '—')
  assert.equal(formatCountdown('not-a-date', now), '—')
})

test('relativeTimeShort formats elapsed seconds, minutes, hours, and days', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)

  assert.equal(relativeTimeShort(new Date(now - 37_000).toISOString(), now), '37s ago')
  assert.equal(relativeTimeShort(new Date(now - 14 * 60_000).toISOString(), now), '14m ago')
  assert.equal(relativeTimeShort(new Date(now - 2 * 3_600_000).toISOString(), now), '2h ago')
  assert.equal(relativeTimeShort(new Date(now - 86_400_000).toISOString(), now), '1d ago')
  assert.equal(relativeTimeShort(new Date(now + 10_000).toISOString(), now), '0s ago')
  assert.equal(relativeTimeShort(undefined, now), '—')
})

test('computeAgentOsSummary handles empty inputs gracefully', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0) // Sun
  const summary = computeAgentOsSummary({ now })

  assert.equal(summary.activeAgents, 0)
  assert.equal(summary.idleAgents, 0)
  assert.equal(summary.dormantAgents, 10)
  assert.equal(summary.integrityPct, 100)
  assert.equal(summary.totalRuns, 0)
  assert.equal(summary.totalEvents, 0)
  assert.equal(summary.tokensIn, 0)
  assert.equal(summary.cacheHits, 0)
  assert.equal(summary.queueCount, 0)
  assert.equal(summary.activeRunsCount, 0)
  assert.equal(summary.errorCount, 0)
  assert.equal(summary.todayCount, 0)
  assert.equal(summary.uptimeLabel, 'standby')
  assert.deepEqual(summary.throughput.dayLabels, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  assert.deepEqual(summary.throughput.counts, [0, 0, 0, 0, 0, 0, 0])
  assert.equal(summary.throughput.mostActiveDay, 'Sun')
  assert.equal(summary.throughput.mostActiveCount, 0)
  assert.equal(summary.collectives.length, 10)
  assert.deepEqual(summary.distribution, [])
  assert.deepEqual(summary.recentActivity, [])
})

test('computeAgentOsSummary aggregates missions, runtime telemetry, and overview metrics', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0) // Sun
  const dayAgo = new Date(now - 86_400_000).toISOString() // Sat
  const twoDaysAgo = new Date(now - 2 * 86_400_000).toISOString() // Fri
  const todayIso = new Date(now - 37_000).toISOString() // Sun

  const missionsData = {
    engagements: [],
    missions: [
      {
        id: 'm1',
        engagementId: null,
        template: 'client_kickoff',
        title: 'Kickoff Alpha',
        objective: 'Launch client',
        definitionOfDone: 'Signed off',
        sourceContext: null,
        priority: 'high',
        status: 'in_progress',
        lifecycle: 'active',
        version: 1,
        dueAt: null,
        createdAt: twoDaysAgo,
        updatedAt: todayIso,
        assignments: [
          {
            id: 'a1',
            key: 'k1',
            department: 'Chief of Staff',
            assignee: 'nash',
            title: 'Coordinate kickoff',
            instructions: 'Run brief',
            executionMode: 'worker',
            status: 'in_progress',
            version: 1,
            dependsOn: [],
            dueAt: null,
            artifact: null,
            handoffTo: ['qa']
          },
          {
            id: 'a2',
            key: 'k2',
            department: 'Quality Assurance',
            assignee: 'qa',
            title: 'Verify checklist',
            instructions: 'Check items',
            executionMode: 'worker',
            status: 'accepted',
            version: 1,
            dependsOn: [],
            dueAt: null,
            artifact: null,
            handoffTo: []
          },
          {
            id: 'a3',
            key: 'k3',
            department: 'Quality Assurance',
            assignee: 'qa',
            title: 'Audit handoff',
            instructions: 'Check logs',
            executionMode: 'worker',
            status: 'blocked',
            version: 1,
            dependsOn: [],
            dueAt: null,
            artifact: null,
            handoffTo: []
          },
          {
            id: 'a4',
            key: 'k4',
            department: 'Marketing',
            assignee: 'marketing',
            title: 'Draft announcement',
            instructions: 'Write post',
            executionMode: 'worker',
            status: 'ready',
            version: 1,
            dependsOn: [],
            dueAt: null,
            artifact: null,
            handoffTo: []
          }
        ],
        audit: [
          { id: 'e1', assignmentId: 'a2', action: 'accept', actor: 'qa', note: 'Passed', artifact: null, createdAt: twoDaysAgo },
          { id: 'e2', assignmentId: 'a2', action: 'submit', actor: 'qa', note: 'Ready', artifact: null, createdAt: twoDaysAgo },
          { id: 'e3', assignmentId: 'a1', action: 'start', actor: 'nash', note: 'Started', artifact: null, createdAt: dayAgo },
          { id: 'e4', assignmentId: 'a1', action: 'note', actor: 'nash', note: 'Synced', artifact: null, createdAt: todayIso }
        ]
      }
    ]
  }

  const runtime = {
    status: 'current',
    lastPollAt: todayIso,
    maxConcurrent: 4,
    profiles: [
      {
        profile: 'nash',
        lastCheck: 'tools_enabled',
        active: [
          {
            missionId: 'm1',
            assignmentId: 'a1',
            purpose: 'assignment',
            startedAt: todayIso,
            leaseUntil: new Date(now + 600_000).toISOString(),
            runId: 'run-1',
            modelServed: 'claude-3-7-sonnet',
            usage: { input_tokens: 1500, cache_read_tokens: 400 },
            status: 'running'
          }
        ],
        latest: {
          missionId: 'm1',
          assignmentId: 'a1',
          purpose: 'assignment',
          startedAt: todayIso,
          leaseUntil: new Date(now + 600_000).toISOString(),
          runId: 'run-1',
          modelServed: 'claude-3-7-sonnet',
          usage: { input_tokens: 1500, cache_read_tokens: 400 },
          status: 'running'
        }
      },
      {
        profile: 'qa',
        lastCheck: 'ready',
        active: [],
        latest: {
          missionId: 'm1',
          assignmentId: 'a3',
          purpose: 'review',
          startedAt: dayAgo,
          leaseUntil: dayAgo,
          runId: 'run-2',
          modelServed: 'gpt-4o-mini',
          usage: { input_tokens: 790, cache_read_tokens: 100 },
          errorCode: 'ERR_TIMEOUT',
          status: 'blocked'
        }
      }
    ]
  }

  const overview = {
    status: 'connected',
    source: 'hermes',
    board: { slug: 'ops', name: 'Ops' },
    fetchedAt: todayIso,
    stale: false,
    tasks: [
      {
        id: 't1',
        title: 'Monitor queue',
        status: 'todo',
        assignee: 'operations',
        parents: [],
        children: [],
        blockers: [],
        reviewRequested: false
      }
    ],
    events: [{ id: 'oe1', taskId: 't1', kind: 'queued', at: todayIso, summary: 'Task queued' }]
  }

  const summary = computeAgentOsSummary({ missionsData, runtime, overview, now })

  assert.equal(summary.activeAgents, 1) // nash
  assert.equal(summary.idleAgents, 3) // qa, marketing, operations
  assert.equal(summary.dormantAgents, 6)
  assert.equal(summary.totalRuns, 3) // nash(1) + qa(2); unstarted ready/todo steps excluded
  assert.equal(summary.totalEvents, 5) // 4 audit + 1 overview event
  assert.equal(summary.tokensIn, 2290) // deduped run-1 (1500) + run-2 (790)
  assert.equal(summary.cacheHits, 500) // 400 + 100
  assert.equal(summary.queueCount, 2) // a4 ready + t1 todo
  assert.equal(summary.activeRunsCount, 1) // runtime run-1
  assert.equal(summary.errorCount, 1) // a3 blocked deduped with run-2 (same assignmentId)
  assert.equal(summary.integrityPct, 67) // (3 - 1) / 3 = 67%
  assert.equal(summary.todayCount, 2) // e4 + oe1
  assert.equal(summary.uptimeLabel, 'live · 37s ago')

  assert.deepEqual(summary.throughput.counts, [0, 0, 0, 0, 2, 1, 2])
  assert.equal(summary.throughput.mostActiveDay, 'Sun')
  assert.equal(summary.throughput.mostActiveCount, 2)

  const nash = summary.collectives.find(c => c.id === 'nash')

  assert.equal(nash.status, 'active')
  assert.equal(nash.modelServed, 'claude-3-7-sonnet')
  assert.equal(nash.latestAction, 'note: Synced')
  assert.deepEqual(nash.daily7, [0, 0, 0, 0, 0, 1, 1])

  const qa = summary.collectives.find(c => c.id === 'qa')

  assert.equal(qa.status, 'idle')
  assert.equal(qa.totalRuns, 2)
  assert.equal(qa.successPct, 50)
  assert.equal(qa.modelServed, 'gpt-4o-mini')

  assert.equal(summary.distribution[0].id, 'qa')
  assert.equal(summary.distribution[0].count, 2)
  assert.equal(summary.distribution[0].pct, 67)

  assert.equal(summary.recentActivity.length, 5)
  assert.equal(summary.recentActivity[0].at, todayIso)
})

test('computeAgentOsSummary builds the agent list from the registry roster', () => {
  const now = Date.UTC(2026, 11, 7, 12, 0, 0)
  const uuid = n => `00000000-0000-4000-8000-00000000000${n}`

  const roster = [
    { id: uuid(1), slug: 'nash', kind: 'worker', displayName: 'Nash', department: 'Chief of Staff', hermesProfile: 'mc-nash', toolPolicy: 'inference_only', allowApiFallback: false, status: 'active' },
    { id: uuid(2), slug: 'legal-review', kind: 'specialist', displayName: 'Legal Review', department: 'Legal', hermesProfile: 'mc-legal-review', toolPolicy: 'inference_only', allowApiFallback: false, status: 'paused' },
    { id: uuid(3), slug: 'qa', kind: 'specialist', displayName: 'QA', department: 'Quality Assurance', hermesProfile: 'mc-qa', toolPolicy: 'inference_only', allowApiFallback: false, status: 'retired' }
  ]

  const summary = computeAgentOsSummary({ roster, now })

  assert.deepEqual(summary.collectives.map(c => c.id), ['nash', 'legal-review'])
  assert.equal(summary.collectives[1].name, 'Legal Review')
  assert.equal(summary.collectives[1].department, 'Legal')
  assert.equal(summary.collectives[1].rosterStatus, 'paused')

  // No roster (registry not applied yet) keeps the built-in ten.
  assert.equal(computeAgentOsSummary({ now }).collectives.length, 10)
  assert.equal(computeAgentOsSummary({ roster: [], now }).collectives.length, 10)
})

test('Heartbeat follows the worker check-in; the board view going missing does not make it offline', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)
  const runtime = { status: 'current', lastPollAt: new Date(now - 4_000).toISOString(), maxConcurrent: 2, profiles: [] }

  assert.equal(computeAgentOsSummary({ runtime, overview: { status: 'error' }, now }).uptimeLabel, 'live · 4s ago')
  assert.equal(computeAgentOsSummary({ runtime, overview: { status: 'disconnected' }, now }).uptimeLabel, 'live · 4s ago')
  assert.equal(computeAgentOsSummary({ runtime, now }).uptimeLabel, 'live · 4s ago')

  const stale = { ...runtime, status: 'stale' }

  assert.equal(computeAgentOsSummary({ runtime: stale, overview: { status: 'error' }, now }).uptimeLabel, 'offline')
  assert.equal(
    computeAgentOsSummary({ runtime: stale, overview: { status: 'connected', stale: true, tasks: [], events: [] }, now }).uptimeLabel,
    'stale'
  )
})

test('An agent with no finished runs reports zero resolved runs instead of a made-up success rate', () => {
  const nash = computeAgentOsSummary({ now: Date.UTC(2026, 11, 6) }).collectives.find(c => c.id === 'nash')

  assert.equal(nash.resolvedRuns, 0)
})

test('Steps in canceled missions do not count toward the live queue or errors', () => {
  const step = (id, status) => ({
    id, key: id, department: 'Engineering & Data', assignee: 'engineering-data', title: id, instructions: '',
    executionMode: 'worker', status, version: 1, dependsOn: [], dueAt: null, artifact: null, handoffTo: []
  })

  const mission = (id, lifecycle, status, assignments) => ({
    id, engagementId: null, template: 'automation_recovery', title: id, objective: '', definitionOfDone: '',
    sourceContext: null, priority: 'normal', status, lifecycle, version: 1, dueAt: null,
    createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), assignments, audit: []
  })

  const missionsData = {
    engagements: [],
    missions: [
      mission('open', 'active', 'blocked', [step('o1', 'blocked'), step('o2', 'waiting')]),
      mission('gone', 'canceled', 'canceled', [step('c1', 'blocked'), step('c2', 'waiting'), step('c3', 'submitted')])
    ]
  }

  const summary = computeAgentOsSummary({ missionsData, runtime: null, overview: null, now: Date.now() })

  assert.equal(summary.queueCount, 1)
  assert.equal(summary.errorCount, 1)
})

test('Owner and app events are labelled by who did them, not credited to Operations', () => {
  const missionsData = {
    engagements: [],
    missions: [{
      id: 'm', engagementId: null, template: 'automation_recovery', title: 'Recovery', objective: '', definitionOfDone: '',
      sourceContext: null, priority: 'normal', status: 'canceled', lifecycle: 'canceled', version: 1, dueAt: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), assignments: [],
      audit: [
        { id: 'e1', assignmentId: null, action: 'cancel', actor: 'owner', note: 'Test', createdAt: new Date().toISOString() },
        { id: 'e2', assignmentId: null, action: 'event_received', actor: 'incident', note: null, createdAt: new Date().toISOString() }
      ]
    }]
  }

  const summary = computeAgentOsSummary({ missionsData, runtime: null, overview: null, now: Date.now() })
  const labels = summary.recentActivity.map(item => item.agentLabel).sort()

  assert.deepEqual(labels, ['Incident', 'You'])
  assert.equal(summary.recentActivity.some(item => item.agentId === 'operations'), false)
})

test('Canceled and paused missions do not count toward runs, active status, or errors', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)
  const iso = new Date(now - 5_000).toISOString()

  const step = (id, assignee, status) => ({
    id, key: id, department: 'Chief of Staff', assignee, title: id, instructions: '',
    executionMode: 'worker', status, version: 1, dependsOn: [], dueAt: null, artifact: null, handoffTo: []
  })

  const mission = (id, lifecycle, status, assignments) => ({
    id, engagementId: null, template: 'custom_mission', title: id, objective: '', definitionOfDone: '',
    sourceContext: null, priority: 'normal', status, lifecycle, version: 1, dueAt: null,
    createdAt: iso, updatedAt: iso, assignments, audit: []
  })

  const missionsData = {
    engagements: [],
    missions: [
      mission('m-canceled', 'canceled', 'canceled', [step('a-c', 'nash', 'blocked')]),
      mission('m-paused', 'paused', 'paused', [step('a-p', 'qa', 'in_progress')])
    ]
  }

  const runtime = {
    status: 'current',
    lastPollAt: iso,
    maxConcurrent: 2,
    profiles: [
      {
        profile: 'nash',
        lastCheck: null,
        active: [],
        latest: { missionId: 'm-canceled', assignmentId: 'a-c', purpose: 'assignment', startedAt: iso, leaseUntil: iso, runId: 'r-c', status: 'blocked', errorCode: 'ERR' }
      }
    ]
  }

  const summary = computeAgentOsSummary({ missionsData, runtime, overview: null, now })

  assert.equal(summary.totalRuns, 0)
  assert.equal(summary.errorCount, 0)
  assert.equal(summary.integrityPct, 100)
  assert.equal(summary.collectives.find(c => c.id === 'nash').status, 'dormant')
  assert.equal(summary.collectives.find(c => c.id === 'qa').status, 'dormant')
})

test('Non-agent actors linked to an assignment are not misattributed to the assignee', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)
  const iso = new Date(now - 5_000).toISOString()

  const missionsData = {
    engagements: [],
    missions: [{
      id: 'm1', engagementId: null, template: 'client_kickoff', title: 'Kickoff', objective: '', definitionOfDone: '',
      sourceContext: null, priority: 'normal', status: 'in_progress', lifecycle: 'active', version: 1, dueAt: null,
      createdAt: iso, updatedAt: iso,
      assignments: [{
        id: 'a1', key: 'k1', department: 'Chief of Staff', assignee: 'nash', title: 'Step', instructions: '',
        executionMode: 'worker', status: 'in_progress', version: 1, dependsOn: [], dueAt: null, artifact: null, handoffTo: []
      }],
      audit: [
        { id: 'e1', assignmentId: 'a1', action: 'return', actor: 'owner', note: 'Revise', createdAt: iso },
        { id: 'e2', assignmentId: 'a1', action: 'sync', actor: 'crm', note: 'Updated', createdAt: iso }
      ]
    }]
  }

  const summary = computeAgentOsSummary({ missionsData, runtime: null, overview: null, now })
  const nash = summary.collectives.find(c => c.id === 'nash')

  assert.deepEqual(summary.recentActivity.map(item => item.agentLabel).sort(), ['CRM', 'You'])
  assert.deepEqual(nash.daily7, [0, 0, 0, 0, 0, 0, 0])
  assert.equal(nash.latestAction, null)
})

test('Open blocked assignment and blocked runtime attempt on the same assignment dedupes errorCount', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)
  const iso = new Date(now - 5_000).toISOString()

  const missionsData = {
    engagements: [],
    missions: [{
      id: 'm1', engagementId: null, template: 'client_kickoff', title: 'Kickoff', objective: '', definitionOfDone: '',
      sourceContext: null, priority: 'normal', status: 'blocked', lifecycle: 'active', version: 1, dueAt: null,
      createdAt: iso, updatedAt: iso,
      assignments: [
        { id: 'a1', key: 'k1', department: 'Chief of Staff', assignee: 'nash', title: 'Blocked step', instructions: '', executionMode: 'worker', status: 'blocked', version: 1, dependsOn: [], dueAt: null, artifact: null, handoffTo: [] },
        { id: 'a2', key: 'k2', department: 'Quality Assurance', assignee: 'qa', title: 'Running step', instructions: '', executionMode: 'worker', status: 'in_progress', version: 1, dependsOn: [], dueAt: null, artifact: null, handoffTo: [] }
      ],
      audit: []
    }]
  }

  const runtime = {
    status: 'current',
    lastPollAt: iso,
    maxConcurrent: 2,
    profiles: [
      { profile: 'nash', lastCheck: 'ready', active: [], latest: { missionId: 'm1', assignmentId: 'a1', purpose: 'assignment', startedAt: iso, leaseUntil: iso, runId: 'r1', status: 'blocked', errorCode: 'ERR' } },
      { profile: 'qa', lastCheck: 'ready', active: [], latest: { missionId: 'm1', assignmentId: 'a2', purpose: 'assignment', startedAt: iso, leaseUntil: iso, runId: 'r2', status: 'expired', errorCode: 'TIMEOUT' } }
    ]
  }

  const summary = computeAgentOsSummary({ missionsData, runtime, overview: null, now })

  assert.equal(summary.errorCount, 2) // a1 deduped with r1 (1) + r2 extra error on a2 (1)
})

test('agentHeadcount counts the registry once, whatever else the runtime reports', () => {
  const now = Date.UTC(2026, 11, 6, 12, 0, 0)

  const roster = [
    { slug: 'scout', displayName: 'Scout', department: 'Sales', status: 'active' },
    { slug: 'finance', displayName: 'Finance', department: 'Finance', status: 'paused' },
    { slug: 'old', displayName: 'Old', department: 'Sales', status: 'retired' }
  ]

  const runtime = {
    status: 'current',
    lastPollAt: null,
    profiles: ['scout', 'finance', 'nash', 'spare'].map(profile => ({
      profile,
      lastCheck: 'ready',
      active: [],
      latest: null
    }))
  }

  const summary = computeAgentOsSummary({ roster, runtime, now })

  // The runtime knows more profiles than the registry has agents; the headline must not add them up.
  assert.equal(summary.collectives.length, 4)
  assert.deepEqual(agentHeadcount(summary, roster), { total: 2, online: 1, busy: 0 })

  // Until the registry loads, the known agents are the best count there is.
  const early = computeAgentOsSummary({ roster: [], now })

  assert.deepEqual(agentHeadcount(early, []), { total: 10, online: 0, busy: 0 })
})
