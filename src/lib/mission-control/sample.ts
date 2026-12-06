import type { MissionControlOverview } from './types'

export const missionControlSample: MissionControlOverview = {
  status: 'sample',
  source: 'sample',
  board: { slug: 'ramon-ai-automation', name: 'Ramon AI Automation' },
  fetchedAt: null,
  stale: false,
  telemetry: {
    board: 'sample',
    taskHistory: 'sample',
    runStream: 'unavailable',
    agents: [],
    detailCoverage: { requested: 0, received: 0 }
  },
  message: 'Sample replay. This is illustrative data, not a live Hermes board.',
  tasks: [
    {
      id: 'sample-backlog-01',
      title: 'Qualify inbound agency retainer lead',
      body: 'Score fit, budget band, and technical stack from the intake form before booking discovery.',
      status: 'triage',
      assignee: 'Sales & Revenue Ops',
      priority: 2,
      createdAt: '2026-12-04T07:30:00.000Z',
      updatedAt: '2026-12-04T07:45:00.000Z',
      parents: [],
      children: ['sample-kickoff-01'],
      blockers: [],
      reviewRequested: false
    },
    {
      id: 'sample-todo-01',
      title: 'Configure n8n webhook alerts for Q2 sprint',
      body: 'Bind executive Slack alert channel and verify HMAC signature delivery.',
      status: 'todo',
      assignee: 'Engineering & Data',
      priority: 2,
      createdAt: '2026-12-04T07:45:00.000Z',
      updatedAt: '2026-12-04T08:10:00.000Z',
      parents: ['sample-kickoff-01'],
      children: [],
      blockers: [],
      reviewRequested: false
    },
    {
      id: 'sample-progress-01',
      title: 'Build weekly client ROI digest draft',
      body: 'Compile automation hours saved, workflow runs, and highlights for the founder brief.',
      status: 'running',
      assignee: 'Marketing',
      priority: 1,
      createdAt: '2026-12-04T08:05:00.000Z',
      updatedAt: '2026-12-04T09:00:00.000Z',
      parents: [],
      children: [],
      blockers: [],
      reviewRequested: false
    },
    {
      id: 'sample-progress-02',
      title: 'Reconcile April milestone invoice line items',
      body: 'Verify phase-one deliverables against approved SOW before staging QuickBooks invoice.',
      status: 'running',
      assignee: 'Finance & Back Office',
      priority: 2,
      createdAt: '2026-12-04T08:15:00.000Z',
      updatedAt: '2026-12-04T09:05:00.000Z',
      parents: ['sample-kickoff-01'],
      children: [],
      blockers: [],
      reviewRequested: false
    },
    {
      id: 'sample-blocked-01',
      title: 'Provision client Slack connect channel',
      body: 'Create shared delivery channel and invite client engineering leads.',
      status: 'blocked',
      assignee: 'Operations',
      priority: 1,
      createdAt: '2026-12-04T08:20:00.000Z',
      updatedAt: '2026-12-04T08:50:00.000Z',
      parents: ['sample-kickoff-01'],
      children: [],
      blockers: ['Awaiting client workspace admin approval'],
      reviewRequested: false
    },
    {
      id: 'sample-kickoff-02',
      title: 'Prepare kickoff checklist',
      body: 'Draft the checklist from the approved sample scope and flag missing inputs.',
      status: 'review',
      assignee: 'Delivery & Client Operations',
      priority: 1,
      createdAt: '2026-12-04T08:25:00.000Z',
      updatedAt: '2026-12-04T09:10:00.000Z',
      parents: ['sample-kickoff-01'],
      children: [],
      blockers: [],
      reviewRequested: true
    },
    {
      id: 'sample-kickoff-01',
      title: 'Review sample deal scope',
      body: 'Confirm deliverables and unresolved commitments before kickoff.',
      status: 'done',
      assignee: 'Nash',
      priority: 2,
      createdAt: '2026-12-04T08:00:00.000Z',
      updatedAt: '2026-12-04T08:25:00.000Z',
      parents: [],
      children: ['sample-kickoff-02', 'sample-todo-01', 'sample-progress-02', 'sample-blocked-01'],
      blockers: [],
      reviewRequested: false
    }
  ],
  events: [
    {
      id: 'sample-event-01',
      taskId: 'sample-kickoff-01',
      kind: 'completed',
      at: '2026-12-04T08:25:00.000Z',
      summary: 'Scope review complete; one client input remains open.'
    },
    {
      id: 'sample-event-02',
      taskId: 'sample-kickoff-02',
      kind: 'review_requested',
      at: '2026-12-04T09:10:00.000Z',
      summary: 'Checklist draft is ready for owner review.'
    },
    {
      id: 'sample-event-03',
      taskId: 'sample-blocked-01',
      kind: 'blocked',
      at: '2026-12-04T08:50:00.000Z',
      summary: 'Waiting on client workspace admin approval for Slack Connect.'
    },
    {
      id: 'sample-event-04',
      taskId: 'sample-progress-01',
      kind: 'started',
      at: '2026-12-04T09:00:00.000Z',
      summary: 'Marketing drafting weekly client ROI digest.'
    }
  ]
}
