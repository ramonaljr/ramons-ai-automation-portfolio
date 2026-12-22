import layout from '@/content/demos/weekly-business-report.layout.json'
import { at, clock, dayFrom, shift, stamp } from '@/lib/demos/sample'
import type { DemoBundle, DemoLayout, DemoScenario } from '@/lib/demos/types'

/**
 * The Monday report for Wrenfield Home Services, a fictional repair company.
 *
 * The 25 deals, 30 jobs and 32 ad rows are the build's own sample data, and
 * the numbers and the AI's words are what it returned for them in a test run.
 * Every date moves by whole weeks so the report is always about last week.
 */

const COMPANY = 'Wrenfield Home Services'
const FILE = 'Wrenfield Home Services - Weekly Numbers'
const CHANNEL = 'operations'
const APP = 'Automation Bot'

/** The Monday the sample data was written for. */
const WRITTEN_FOR = '2026-12-14'

const LOG_COLUMNS = ['Report ID', 'Week', 'Status', 'Made at', 'Report', 'Check first', 'Finished at', 'What happened']

/** Name, amount, stage, made on, closed on. */
const DEALS: [string, number, string, string, string?][] = [
  ['Whole-house heating system - Amberly Court', 9200, 'contractsent', '2026-11-25'],
  ['Bathroom and kitchen pipework - Dana Whitlow', 6800, 'contractsent', '2026-11-30'],
  ['Full house rewiring - Marcus Teal', 5400, 'contractsent', '2026-12-03'],
  ['Boiler replacement - Arthur Penhale', 3100, 'closedwon', '2026-12-02', '2026-12-08'],
  ['Fuse box check - Lorna Tibbs', 220, 'closedwon', '2026-12-04', '2026-12-07'],
  ['Water heater - Caleb Winslet', 1450, 'closedwon', '2026-12-07', '2026-12-09'],
  ['Outdoor lights - Simone Beck', 560, 'closedwon', '2026-12-08', '2026-12-10'],
  ['Radiator move - Kit Sorrell', 480, 'closedlost', '2026-12-08', '2026-12-11'],
  ['Bathroom pipework - Jonah Pike', 2350, 'closedwon', '2026-12-09', '2026-12-14'],
  ['Fuse box replacement - Clara Mott', 980, 'closedwon', '2026-12-10', '2026-12-15'],
  ['Kitchen pipework - Isla Renshaw', 1240, 'closedwon', '2026-12-10', '2026-12-16'],
  ['Garden tap - Yusuf Lane', 190, 'closedlost', '2026-12-11', '2026-12-12'],
  ['Car charger - Bridget Moss', 1150, 'closedlost', '2026-12-12', '2026-12-17'],
  ['Water heater - Mina Osgood', 1520, 'closedwon', '2026-12-14', '2026-12-14'],
  ['Burst pipe - Greta Lomax', 680, 'closedwon', '2026-12-14', '2026-12-14'],
  ['Water heater - Bea Hollis', 1490, 'closedwon', '2026-12-15', '2026-12-17'],
  ['New radiator - Ned Farrow', 760, 'closedwon', '2026-12-15', '2026-12-17'],
  ['Boiler replacement - Corin Ashe', 3400, 'contractsent', '2026-12-16'],
  ['Bathroom refit pipework - Leona Garth', 4200, 'contractsent', '2026-12-16'],
  ['Security lights - Abel Finch', 620, 'closedlost', '2026-12-16', '2026-12-19'],
  ['Heating check - Rosa Kimber', 180, 'appointmentscheduled', '2026-12-17'],
  ['Loft wiring - Stefan Holt', 1300, 'qualifiedtobuy', '2026-12-18'],
  ['Drain survey - Inez Marlow', 350, 'appointmentscheduled', '2026-12-18'],
  ['Emergency leak - Opal Trent', 540, 'closedwon', '2026-12-20', '2026-12-20'],
  ['Boiler service - Silas Crowe', 180, 'appointmentscheduled', '2026-12-21']
]

/** Date finished, job, service, customer, amount, callback, review score. */
const JOBS: [string, string, string, string, number, 'Yes' | 'No', number | ''][] = [
  ['2026-12-04', 'Boiler service', 'Heating', 'Marta Quill', 180, 'No', 5],
  ['2026-12-05', 'Socket repair', 'Electrical', 'Owen Prandle', 140, 'No', ''],
  ['2026-12-07', 'Boiler service', 'Heating', 'Tess Harrowby', 180, 'No', 5],
  ['2026-12-07', 'Leaking tap', 'Plumbing', 'Ivo Castleden', 160, 'No', ''],
  ['2026-12-08', 'New radiator', 'Heating', 'Priya Lund', 720, 'No', 5],
  ['2026-12-08', 'Light fittings', 'Electrical', 'Gordon Eames', 390, 'No', 4],
  ['2026-12-09', 'Blocked drain', 'Plumbing', 'Halina Frost', 240, 'No', 5],
  ['2026-12-09', 'Boiler repair', 'Heating', 'Denny Orchard', 640, 'Yes', 3],
  ['2026-12-10', 'Fuse box check', 'Electrical', 'Lorna Tibbs', 220, 'No', 5],
  ['2026-12-10', 'Water heater', 'Plumbing', 'Caleb Winslet', 1450, 'No', 5],
  ['2026-12-11', 'Thermostat fitted', 'Heating', 'Nadia Croft', 350, 'No', ''],
  ['2026-12-11', 'Toilet repair', 'Plumbing', 'Rufus Allard', 210, 'No', 4],
  ['2026-12-12', 'Outdoor lights', 'Electrical', 'Simone Beck', 560, 'No', 5],
  ['2026-12-12', 'Boiler replaced', 'Heating', 'Arthur Penhale', 3100, 'No', 5],
  ['2026-12-14', 'Burst pipe', 'Plumbing', 'Greta Lomax', 680, 'No', 5],
  ['2026-12-14', 'Boiler service', 'Heating', 'Hugh Tarrant', 180, 'No', 5],
  ['2026-12-14', 'Water heater', 'Plumbing', 'Mina Osgood', 1520, 'No', 5],
  ['2026-12-15', 'Blocked drain', 'Plumbing', 'Felix Garrow', 260, 'No', 4],
  ['2026-12-15', 'Socket repair', 'Electrical', 'Ruth Denholm', 150, 'Yes', 3],
  ['2026-12-16', 'Bathroom pipework', 'Plumbing', 'Jonah Pike', 2350, 'No', 5],
  ['2026-12-16', 'Radiator repair', 'Heating', 'Elsie Varley', 290, 'No', ''],
  ['2026-12-17', 'Leaking tap', 'Plumbing', 'Tomas Reeve', 170, 'No', 5],
  ['2026-12-17', 'Fuse box replaced', 'Electrical', 'Clara Mott', 980, 'Yes', 4],
  ['2026-12-18', 'Water heater', 'Plumbing', 'Bea Hollis', 1490, 'No', 5],
  ['2026-12-18', 'New radiator', 'Heating', 'Ned Farrow', 760, 'No', 5],
  ['2026-12-18', 'Kitchen pipework', 'Plumbing', 'Isla Renshaw', 1240, 'No', 5],
  ['2026-12-19', 'Thermostat fitted', 'Heating', 'Pavel Dunn', 350, 'Yes', 4],
  ['2026-12-19', 'Toilet repair', 'Plumbing', 'Wren Aldous', 230, 'No', 5],
  ['2026-12-20', 'Emergency leak', 'Plumbing', 'Opal Trent', 540, 'No', 5],
  ['2026-12-21', 'Boiler service', 'Heating', 'Silas Crowe', 180, 'No', '']
]

/** One day of ads from 6 December: Google impressions, clicks, cost, leads, then Facebook's. */
const ADS: [number, number, number, number, number, number, number, number][] = [
  [331, 18, 68, 2, 1697, 26, 40, 2],
  [324, 18, 70, 3, 1690, 26, 42, 2],
  [349, 19, 74, 3, 1892, 29, 44, 2],
  [392, 21, 76, 3, 1964, 30, 45, 2],
  [345, 18, 72, 2, 1776, 27, 43, 2],
  [406, 21, 78, 3, 1978, 30, 46, 3],
  [431, 22, 80, 2, 2115, 32, 48, 2],
  [366, 18, 70, 2, 1732, 26, 42, 1],
  [324, 18, 74, 3, 2340, 36, 58, 1],
  [367, 20, 76, 3, 2607, 40, 62, 1],
  [410, 22, 78, 4, 2809, 43, 66, 1],
  [363, 19, 77, 3, 2751, 42, 68, 1],
  [406, 21, 79, 3, 2953, 45, 70, 1],
  [431, 22, 81, 3, 3090, 47, 72, 1],
  [366, 18, 70, 2, 2837, 43, 69, 0],
  [392, 21, 75, 3, 3004, 46, 70, 1]
]

const SALES = 'Sales (HubSpot)'
const WORK = 'Jobs (Google Sheet)'
const ADVERTS = 'Ads (Google Sheet)'

/** What the sums come to: group, label, last week, the week before. */
const TABLE: [string, string, string, string][] = [
  [SALES, 'New enquiries', '11', '8'],
  [SALES, 'Jobs won', '8', '4'],
  [SALES, 'Value of jobs won', '$9,560', '$5,330'],
  [SALES, 'Jobs lost', '2', '2'],
  [SALES, 'Value of jobs lost', '$1,770', '$670'],
  [WORK, 'Jobs finished', '15', '12'],
  [WORK, 'Money received', '$11,190', '$8,220'],
  [WORK, 'Electrical jobs', '2', '3'],
  [WORK, 'Electrical money received', '$1,130', '$1,170'],
  [WORK, 'Heating jobs', '4', '5'],
  [WORK, 'Heating money received', '$1,580', '$4,990'],
  [WORK, 'Plumbing jobs', '9', '4'],
  [WORK, 'Plumbing money received', '$8,480', '$2,060'],
  [WORK, 'Callbacks (jobs we had to go back to)', '3', '1'],
  [WORK, 'Average review score out of 5', '4.6', '4.6'],
  [ADVERTS, 'Google Ads spend', '$535', '$520'],
  [ADVERTS, 'Google Ads clicks', '140', '137'],
  [ADVERTS, 'Google Ads leads', '21', '18'],
  [ADVERTS, 'Google Ads cost per lead', '$25.48', '$28.89'],
  [ADVERTS, 'Facebook Ads spend', '$465', '$310'],
  [ADVERTS, 'Facebook Ads clicks', '296', '200'],
  [ADVERTS, 'Facebook Ads leads', '6', '14'],
  [ADVERTS, 'Facebook Ads cost per lead', '$77.50', '$22.14']
]

const QUIET = [
  { name: 'Whole-house heating system - Amberly Court', amount: '$9,200', days: 25 },
  { name: 'Bathroom and kitchen pipework - Dana Whitlow', amount: '$6,800', days: 20 },
  { name: 'Full house rewiring - Marcus Teal', amount: '$5,400', days: 17 }
]

const WRITTEN = {
  summary:
    'Overall, the week improved: jobs won rose to 8 from 4, and money received rose to $11,190 from $8,220. The biggest concern is 3 open quotes worth $21,400 with no contact for more than 7 days.',
  wins: [
    'New enquiries rose to 11 from 8, and jobs won rose to 8 from 4.',
    'Jobs finished rose to 15 from 12. Plumbing money received rose to $8,480 from $2,060.',
    'Google Ads leads rose to 21 from 18, while cost per lead fell to $25.48 from $28.89.'
  ],
  problems: [
    '3 open quotes worth $21,400 have had no contact for more than 7 days; the longest has been quiet for 25 days.',
    'Jobs lost stayed at 2, but their value rose to $1,770 from $670.',
    'Facebook Ads spend rose to $465 from $310, while leads fell to 6 from 14 and cost per lead rose to $77.50 from $22.14.',
    'Callbacks rose to 3 from 1.'
  ],
  nextSteps: [
    'Contact the customers with the 3 open quotes and record their responses.',
    'Review the 2 lost jobs and 3 callbacks to find out what happened.',
    'Check Facebook Ads leads and spend to see what changed this week.'
  ]
}

const REPORT = [
  'SUMMARY',
  WRITTEN.summary,
  '',
  'WINS',
  ...WRITTEN.wins.map(line => `- ${line}`),
  '',
  'PROBLEMS',
  ...WRITTEN.problems.map(line => `- ${line}`),
  '',
  'NEXT STEPS',
  ...WRITTEN.nextSteps.map((line, index) => `${index + 1}. ${line}`)
].join('\n')

const SECTION: Record<string, string> = {
  SUMMARY: 'Summary',
  WINS: 'Wins',
  PROBLEMS: 'Problems',
  'NEXT STEPS': 'Next steps'
}

const daysBetween = (from: string, to: string) =>
  Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86_400_000)

/** "14 December", or with the year: how the report names its week. */
const named = (date: string, year = false) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
    ...(year && { year: 'numeric' })
  })

function scenarios(visit: Date): DemoScenario[] {
  const today = dayFrom(visit)
  const thisMonday = shift(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7))

  /** The schedule runs on Mondays at 8, whatever day the visitor comes. */
  const now = new Date(at(thisMonday, '08:00'))

  const start = shift(thisMonday, -7)
  const end = shift(start, 6)
  const moved = daysBetween(WRITTEN_FOR, start)
  const move = (date: string) => shift(date, moved)

  const week = `${start} to ${end}`
  const weekLabel = `${named(start)} to ${named(end, true)}`
  const reportId = `WR-${start}-1465`
  const title = `${COMPANY}: weekly report, ${weekLabel}`
  const made = stamp(now)
  const answered = new Date(now.getTime() + 6 * 60_000)
  const beforeWeek = `${shift(start, -7)} to ${shift(end, -7)}`

  const earlierRow = [
    `WR-${shift(start, -7)}-1391`,
    beforeWeek,
    'Sent',
    `${start} 08:00`,
    'SUMMARY A quieter week for new enquiries, with one large boiler job…',
    '',
    `${start} 08:22`,
    'The owner approved the report. Shared in Slack and by email.'
  ]

  /** From the start to the check for a report already made. */
  const opening = (trigger: string, logged: unknown[], alreadyDone: boolean, message: string) => ({
    [trigger]: { timestamp: now.toISOString() },
    Settings: {
      company: COMPANY,
      weekToReport: '',
      timezone: 'America/Chicago',
      currency: '$',
      quoteStage: 'contractsent',
      bigQuote: 3000,
      quietDays: 7,
      teamEmail: 'team@wrenfield.example'
    },
    'Work Out The Dates': {
      week,
      weekLabel,
      start,
      end,
      beforeStart: shift(start, -7),
      beforeEnd: shift(start, -1),
      reportId
    },
    'Load Report Log': logged,
    'Check The Log': { alreadyDone, message },
    'Already Done?': { alreadyDone, message }
  })

  const lastReport = { 'Report ID': earlierRow[0], Week: beforeWeek, Status: 'Sent' }

  const middle = {
    'Get Deals From HubSpot': DEALS.map(([dealname, amount, dealstage, made, closed], index) => ({
      id: String(384007511753 + index),
      properties: {
        dealname,
        amount: String(amount),
        dealstage,
        createdate: at(move(made), '10:00'),
        closedate: closed ? at(move(closed), '10:00') : null,
        hs_is_closed: String(dealstage.startsWith('closed')),
        hs_is_closed_won: String(dealstage === 'closedwon'),
        notes_last_contacted: null
      }
    })),
    'Get Finished Jobs': JOBS.map(([date, job, service, customer, amount, callback, score]) => ({
      'Date finished': move(date),
      Job: job,
      Service: service,
      Customer: customer,
      'Amount received': amount,
      'Callback needed': callback,
      'Review score': score
    })),
    'Get Ad Results': ADS.flatMap((day, index) =>
      (
        [
          ['Google Ads', 'Emergency repairs', 0],
          ['Facebook Ads', 'Winter check offer', 4]
        ] as const
      ).map(([Platform, Campaign, from]) => ({
        Day: move(shift('2026-12-06', index)),
        Platform,
        Campaign,
        Impressions: day[from],
        Clicks: day[from + 1],
        Cost: day[from + 2],
        Leads: day[from + 3]
      }))
    ),
    'Do The Maths': {
      table: TABLE.map(([group, label, last, before]) => ({ group, label, now: last, before })),
      quiet: QUIET,
      checkFirst: []
    },
    'AI Model': { model: 'gpt-6-luna' },
    'Write The Report': { output: WRITTEN },
    'Check The Report': {
      'Report ID': reportId,
      Week: week,
      Status: 'Waiting for approval',
      'Made at': made,
      Report: REPORT,
      'Check first': '',
      checkHtml: '<p>Every number in this report was found in the data.</p>'
    },
    'Save To Report Log': {
      'Report ID': reportId,
      Week: week,
      Status: 'Waiting for approval',
      'Made at': made,
      Report: REPORT,
      'Check first': '',
      'Finished at': '',
      'What happened': ''
    }
  }

  const ask = {
    kind: 'slack' as const,
    node: 'Ask The Owner',
    channel: CHANNEL,
    app: APP,
    time: clock(now),
    text: [
      `:clipboard: *Weekly report ready to check: ${weekLabel}*`,
      'Every number in the report was found in the data.',
      '',
      'Open it, change anything you like, then approve or decline. *Nothing goes to the team until you approve.*'
    ],
    buttons: ['Check the report']
  }

  const form = (decision: string) => ({
    kind: 'form' as const,
    node: 'Ask The Owner',
    title: `Wrenfield weekly report, ${weekLabel}`,
    fields: [
      { label: 'Report', value: REPORT },
      { label: 'Decision', value: decision }
    ]
  })

  const logSheet = (node: string, status: string, note: string) => ({
    kind: 'sheets' as const,
    node,
    file: FILE,
    table: 'Report log',
    columns: LOG_COLUMNS,
    rows: [earlierRow, [reportId, week, status, made, REPORT, '', stamp(answered), note]],
    highlight: 1
  })

  const waits = { 'Ask The Owner': 'Waiting for the owner to read and approve' }

  // ── Approved: Slack and email ────────────────────────────────────────────

  const sentNote = 'The owner approved the report. Shared in Slack and by email.'

  const words = REPORT.split('\n').map(line => (SECTION[line] ? `*${SECTION[line]}*` : line.replace(/^- /, '• ')))
  const group = (name: string) => TABLE.filter(row => row[0] === name)

  const numbers = [SALES, WORK, ADVERTS].flatMap(name => [
    '',
    name,
    ...group(name).map(([, label, last, before]) => `• ${label}: ${last} (week before: ${before})`)
  ])

  const slackText = [
    `:bar_chart: *${title}*`,
    '',
    ...words,
    '',
    '---',
    `*${SALES}*`,
    ...group(SALES).map(([, label, last, before]) => `• ${label}: *${last}* (week before: ${before})`),
    'Show more'
  ]

  const approved = { decision: 'Sent', note: sentNote, report: REPORT }

  const send: DemoScenario = {
    id: 'approve',
    label: 'Monday 8 AM · approved',
    hint: 'Sales, jobs and ads become one short report. The owner approves it, then the team gets it.',
    start: ['Every Monday At 8 AM'],
    branch: { 'Already Done?': 1, 'Approved?': 0 },
    waits,
    output: {
      ...opening('Every Monday At 8 AM', [lastReport], false, ''),
      ...middle,
      'Ask The Owner': { data: { Report: REPORT, Decision: 'Approve and send' } },
      'Read The Answer': approved,
      'Approved?': approved,
      'Lay Out The Messages': { subject: title, slack: slackText.slice(0, -1).join('\n') },
      'Slack: Share With The Team': { ok: true, channel: CHANNEL },
      'Email The Team': { id: '19b46c0fa27d31e8', threadId: '19b46c0fa27d31e8', labelIds: ['SENT'] },
      'Update Report Log': {
        'Report ID': reportId,
        Status: 'Sent',
        Report: REPORT,
        'Finished at': stamp(answered),
        'What happened': sentNote
      }
    },
    outcomes: [
      ask,
      form('Approve and send'),
      {
        kind: 'slack',
        node: 'Slack: Share With The Team',
        channel: CHANNEL,
        app: APP,
        time: clock(answered),
        text: slackText
      },
      {
        kind: 'email',
        node: 'Email The Team',
        from: COMPANY,
        to: 'team@wrenfield.example',
        subject: title,
        body: [
          ...REPORT.split('\n').map(line => SECTION[line] ?? line.replace(/^- /, '• ')),
          ...numbers,
          '',
          'Quotes to follow up',
          ...QUIET.map(quote => `• ${quote.name}: ${quote.amount}, no contact for ${quote.days} days`)
        ].join('\n'),
        time: clock(answered)
      },
      logSheet('Update Report Log', 'Sent', sentNote)
    ]
  }

  // ── Declined: nothing goes to the team ───────────────────────────────────

  const noNote = 'The owner declined the report. Nothing was sent.'
  const declined = { decision: 'Declined', note: noNote, report: REPORT }

  const decline: DemoScenario = {
    id: 'decline',
    label: 'The owner says no',
    hint: 'The same report, declined. Nothing goes to the team, and the log says why.',
    start: ['Run It Now'],
    branch: { 'Already Done?': 1, 'Approved?': 1 },
    waits,
    output: {
      ...opening('Run It Now', [lastReport], false, ''),
      ...middle,
      'Ask The Owner': { data: { Report: REPORT, Decision: 'Decline' } },
      'Read The Answer': declined,
      'Approved?': declined,
      'Slack: Not Sent': { ok: true, channel: CHANNEL },
      'Update Report Log': {
        'Report ID': reportId,
        Status: 'Declined',
        Report: REPORT,
        'Finished at': stamp(answered),
        'What happened': noNote
      }
    },
    outcomes: [
      form('Decline'),
      ask,
      {
        kind: 'slack',
        node: 'Slack: Not Sent',
        channel: CHANNEL,
        app: APP,
        time: clock(answered),
        text: [
          `:no_entry_sign: *Wrenfield weekly report not sent: ${weekLabel}*`,
          noNote,
          'To make a new one, run the workflow again.'
        ]
      },
      logSheet('Update Report Log', 'Declined', noNote)
    ]
  }

  // ── Run twice: it stops ──────────────────────────────────────────────────

  const twice = `The report for ${weekLabel} was already sent, so nothing new was made.`

  const again: DemoScenario = {
    id: 'again',
    label: 'Same week, run twice',
    hint: 'Last week’s report was already sent, so it stops early and says so.',
    start: ['Run It Now'],
    branch: { 'Already Done?': 0 },
    output: {
      ...opening('Run It Now', [lastReport, { 'Report ID': reportId, Week: week, Status: 'Sent' }], true, twice),
      'Run It Now': { timestamp: visit.toISOString() },
      'Slack: Already Done': { ok: true, channel: CHANNEL }
    },
    outcomes: [
      {
        kind: 'slack',
        node: 'Slack: Already Done',
        channel: CHANNEL,
        app: APP,
        time: clock(visit),
        text: [':fast_forward: *Wrenfield weekly report: nothing new to make*', twice]
      }
    ]
  }

  return [send, decline, again]
}

export const weeklyBusinessReport: DemoBundle = { layout: layout as DemoLayout, scenarios }
