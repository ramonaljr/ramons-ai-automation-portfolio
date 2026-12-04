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
      id: 'sample-kickoff-01',
      title: 'Review sample deal scope',
      body: 'Confirm deliverables and unresolved commitments before kickoff.',
      status: 'done',
      assignee: 'Nash',
      priority: 2,
      createdAt: '2026-12-04T08:00:00.000Z',
      updatedAt: '2026-12-04T08:25:00.000Z',
      parents: [],
      children: ['sample-kickoff-02'],
      blockers: [],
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
    }
  ]
}
