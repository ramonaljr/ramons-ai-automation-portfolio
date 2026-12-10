import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

import ts from 'typescript'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/client-desk/pipeline.ts', import.meta.url), 'utf8')

const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
})

const exports = {}

new Function('exports', 'require', outputText)(exports, require)

const {
  clientDeskCommandSchema,
  leadIngestSchema,
  pipelineCounts,
  dueFollowUps,
  scorecardTotals,
  manilaToday,
  needsFollowUp,
  followUpPrompt
} = exports

test('lead intake needs a safe leadKey and a name', () => {
  assert.equal(leadIngestSchema.safeParse({ leadKey: 'tally:123', name: 'Ann' }).success, true)
  assert.equal(leadIngestSchema.safeParse({ leadKey: 'has space', name: 'Ann' }).success, false)
  assert.equal(leadIngestSchema.safeParse({ leadKey: 'x', name: '' }).success, false)
  assert.equal(leadIngestSchema.safeParse({ leadKey: 'x', name: 'Ann', extra: 1 }).success, false)
})

test('commands reject unknown actions and bad links', () => {
  assert.equal(clientDeskCommandSchema.safeParse({ action: 'drop_table' }).success, false)
  assert.equal(
    clientDeskCommandSchema.safeParse({ action: 'upwork_save', jobTitle: 'Build', jobUrl: 'http://x.com' }).success,
    false
  )
  assert.equal(
    clientDeskCommandSchema.safeParse({
      action: 'upwork_save',
      jobTitle: 'Build',
      jobUrl: 'https://www.upwork.com/jobs/1'
    }).success,
    true
  )
  assert.equal(
    clientDeskCommandSchema.safeParse({ action: 'scorecard_save', day: '2026-12-11', replies: -1 }).success,
    false
  )
})

test('pipeline counts follow stage order', () => {
  const counts = pipelineCounts([{ status: 'replied' }, { status: 'replied' }, { status: 'won' }, { status: 'lost' }])

  assert.deepEqual(
    counts.map(c => [c.stage, c.count]),
    [
      ['to_contact', 0],
      ['contacted', 0],
      ['replied', 2],
      ['call_booked', 0],
      ['proposal', 0],
      ['won', 1]
    ]
  )
})

test('due follow-ups skip closed rows and sort soonest first', () => {
  const rows = [
    { nextActionOn: '2026-12-12', status: 'contacted' },
    { nextActionOn: '2026-12-09', status: 'replied' },
    { nextActionOn: '2026-12-01', status: 'won' },
    { nextActionOn: null, status: 'to_contact' },
    { nextActionOn: '2026-12-11', status: 'to_contact' }
  ]

  assert.deepEqual(
    dueFollowUps(rows, '2026-12-11').map(r => r.nextActionOn),
    ['2026-12-09', '2026-12-11']
  )
})

test('scorecard totals add up and Manila date is used', () => {
  const totals = scorecardTotals([
    { day: 'a', outreachSent: 3, replies: 1, callsBooked: 0, proposalsSent: 1, upworkProposals: 2, note: null },
    { day: 'b', outreachSent: 2, replies: 0, callsBooked: 1, proposalsSent: 0, upworkProposals: 1, note: null }
  ])

  assert.deepEqual(totals, { outreachSent: 5, replies: 1, callsBooked: 1, proposalsSent: 1, upworkProposals: 3 })
  assert.equal(manilaToday(new Date('2026-12-10T20:00:00Z')), '2026-12-11')
})

test('follow-up is due four days after a contacted row went quiet', () => {
  assert.equal(needsFollowUp({ status: 'contacted', lastTouch: '2026-12-06' }, '2026-12-10'), true)
  assert.equal(needsFollowUp({ status: 'contacted', lastTouch: '2026-12-07' }, '2026-12-10'), false)
  assert.equal(needsFollowUp({ status: 'replied', lastTouch: '2026-12-01' }, '2026-12-10'), false)
  assert.equal(needsFollowUp({ status: 'contacted', lastTouch: null }, '2026-12-10'), false)
  assert.equal(needsFollowUp({ status: 'contacted', lastTouch: 'not a date' }, '2026-12-10'), false)
})

test('the follow-up prompt asks for a draft only and stays short', () => {
  const prompt = followUpPrompt({
    name: 'Ann   Lee',
    company: 'Acme',
    relationship: null,
    likelyProblem: 'x'.repeat(5000),
    channel: 'LinkedIn',
    lastTouch: '2026-12-01'
  })

  assert.match(prompt, /Do not send anything/)
  assert.match(prompt, /Ann Lee at Acme/)
  assert.ok(!prompt.includes('How we know each other'))
  assert.ok(prompt.length < 3000)
})

test('the desk summary counts what needs Ramon today', () => {
  const summary = exports.deskSummary(
    {
      ingestKeySet: true,
      leads: [{ status: 'new' }, { status: 'new' }, { status: 'contacted' }],
      outreach: [
        { status: 'contacted', nextActionOn: '2026-12-10', lastTouch: '2026-12-01' },
        { status: 'replied', nextActionOn: '2026-12-12', lastTouch: '2026-12-09' },
        { status: 'won', nextActionOn: '2026-12-01', lastTouch: '2026-11-01' }
      ],
      scorecard: [
        { day: '2026-12-10', outreachSent: 5, replies: 0, callsBooked: 0, proposalsSent: 0, upworkProposals: 0 },
        { day: '2026-12-04', outreachSent: 3, replies: 0, callsBooked: 0, proposalsSent: 0, upworkProposals: 0 },
        { day: '2026-12-03', outreachSent: 9, replies: 0, callsBooked: 0, proposalsSent: 0, upworkProposals: 0 }
      ],
      upwork: [{ status: 'sent' }, { status: 'interview' }, { status: 'declined' }]
    },
    '2026-12-10'
  )

  assert.deepEqual(summary, { newLeads: 2, dueToday: 1, needsNudge: 1, openProposals: 2, sentThisWeek: 8 })
})
