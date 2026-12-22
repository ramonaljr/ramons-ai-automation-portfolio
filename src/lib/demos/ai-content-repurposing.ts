import layout from '@/content/demos/ai-content-repurposing.layout.json'
import { at, clock, dayFrom, stamp, workday } from '@/lib/demos/sample'
import type { DemoBundle, DemoLayout, DemoOutcome, DemoScenario } from '@/lib/demos/types'

/**
 * Blog posts for Larkmoor HR, the fictional company the build was made for.
 *
 * The build has two schedules on one canvas: the top one turns a link into
 * four drafts, the bottom one takes approved drafts to Gmail and Buffer. The
 * article and all four drafts are from the build's own test run.
 */

const CHANNEL = 'operations'
const APP = 'Automation Bot'
const FILE = 'Larkmoor HR - Content Calendar'
const LINK = 'https://larkmoorhr.example/blog/first-week-plan'
const OLD_LINK = 'https://larkmoorhr.example/blog/first-hire-mistakes'
const TITLE = "Planning a new starter's first week"

const CONTENT_COLUMNS = ['Date added', 'Link', 'Text (optional)', 'Status', 'Title', 'What happened', 'Finished at']

const DRAFT_COLUMNS = [
  'Draft ID',
  'Written at',
  'Title',
  'Link',
  'Channel',
  'Email subject',
  'Draft',
  'Status',
  'Post on',
  'What happened',
  'Finished at'
]

const ARTICLE = `How to plan a new starter's first week

A good first week starts before the person walks in. When nothing is ready, a new starter spends the day waiting, and starts to wonder if they made the right choice. The good news is that a simple plan fixes most of it, and it takes about an hour to write.

The day before
Have the laptop, logins and keys ready. Tell the team who is starting and what they will be doing. Send the new starter a short message with the start time, where to go and who to ask for.

Day one
Keep it light. Plan the day hour by hour so nobody is left sitting alone. Start with a short tour, then a chat about what the job looks like in a normal week. Give them one small task they can finish before they go home.`

const LINKEDIN = `A new starter’s first week begins before day one.

When equipment, logins or a clear plan are missing, a new person can spend the day waiting. A little preparation can make their first week easier for everyone.

Before they arrive, get their laptop, logins and keys ready. Let the team know who is starting and what they will be doing. Send the new starter the start time, where to go and who to ask for.

On day one, plan the hours so they are not left sitting alone. Include a short tour, a chat about a normal week in the role and one small task they can finish. Choose a go-to person for everyday questions, and make time for a 15-minute chat at the end of each day.

On Friday, ask what went well and what could change, then agree on three things to work on in week two. What could you prepare today for your next new starter?`

const FACEBOOK = `A good first week starts before a new starter arrives. Get their laptop, logins and keys ready, let the team know they are joining, and send them the key details for day one.

Plan a light first day, choose a go-to person for everyday questions, and check in for 15 minutes at the end of each day. On Friday, ask what went well and what could change. If someone is starting soon, write their day-one plan today.`

const THREAD = [
  '1/ A new starter’s first week begins before day one. Get their laptop, logins and keys ready, tell the team who is starting, and send the new person the start time, where to go and who to ask for.',
  '2/ Keep day one light and plan it hour by hour, so nobody is left sitting alone. Include a short tour, a chat about a normal week in the job, and one small task they can finish.',
  '3/ Choose a go-to person for everyday questions, such as where things are kept or how the phones work. It need not be the owner; people may feel more comfortable asking someone else.',
  '4/ Book a 15-minute chat at the end of each day in week one. Ask what was clear and what was confusing. Note anything that comes up twice to help the next new starter.',
  '5/ On Friday, take half an hour to ask what went well and what could change. Then agree on three things to work on in week two. A single page is enough to plan day one.'
]

const SUBJECT = 'Plan a smoother first week for a new starter'

const NEWSLETTER = `A new starter’s first week can feel much easier when the basics are ready before they arrive. A simple plan can take about an hour to write, and it helps the new person know what to expect.

The day before, get their laptop, logins and keys ready. Tell the team who is joining and what they will be doing. Send the new starter the start time, where to go and who to ask for.

For day one, plan the hours so they are not left sitting alone. Keep it light: include a short tour, a chat about what a normal week looks like, and one small task they can finish before going home. Choose a go-to person for everyday questions, then book a 15-minute chat at the end of each day in week one. Ask what was clear and what was confusing, and note anything that comes up twice.

On Friday, set aside half an hour to ask what went well and what could change. Agree on three things to work on in week two.

If someone is starting soon, write their day-one plan today. A single page is enough.

The Larkmoor HR team`

/** Channel, email subject, text: the four drafts, in the order the build saves them. */
const DRAFTS: [string, string, string][] = [
  ['LinkedIn', '', LINKEDIN],
  ['Facebook', '', FACEBOOK],
  ['X thread', '', THREAD.join('\n\n')],
  ['Newsletter', SUBJECT, NEWSLETTER]
]

function scenarios(now: Date): DemoScenario[] {
  const today = dayFrom(now)
  const done = stamp(new Date(now.getTime() + 60_000))
  const time = clock(now)
  const batch = `${stamp(now).slice(5, 16).replace(/[-:]/g, '').replace(' ', '-')}-R3`
  const draftId = (index: number) => `LH-${batch}-${index + 1}`

  const oldRow = [
    dayFrom(now, -7),
    OLD_LINK,
    '5 mistakes small businesses make with their first hire…',
    'Drafts ready',
    'Five common mistakes with a first hire',
    '4 drafts saved in the Drafts tab.',
    `${dayFrom(now, -7)} 09:01`
  ]

  const slack = (node: string, text: string[]): DemoOutcome => ({
    kind: 'slack',
    node,
    channel: CHANNEL,
    app: APP,
    time,
    text
  })

  // ── A new blog post becomes four drafts ──────────────────────────────────

  const waiting = DRAFTS.map(([channel, subject, text], index) => ({
    'Draft ID': draftId(index),
    'Written at': stamp(now),
    Title: TITLE,
    Link: LINK,
    Channel: channel,
    'Email subject': subject,
    Draft: text,
    Status: 'Waiting for approval',
    'What happened': ''
  }))

  const ready = {
    row_number: 3,
    Status: 'Drafts ready',
    Title: TITLE,
    'What happened': '4 drafts saved in the Drafts tab.',
    'Finished at': done
  }

  const readyText = [
    '*Larkmoor HR: content update*',
    '',
    ':memo: *Ready to check*',
    `• ${TITLE} (4 drafts)`,
    'Read them, edit if needed, then set each one to Approved or Rejected. Nothing goes out until you approve it.'
  ]

  const row = { row_number: 3, link: LINK, pasted: '', kind: 'page' }
  const source = { row_number: 3, link: LINK, kind: 'page', sourceText: ARTICLE, enough: true, problem: '' }

  const post: DemoScenario = {
    id: 'post',
    label: 'New blog post · 4 drafts',
    hint: 'One article becomes a LinkedIn post, a Facebook post, an X thread and a newsletter. All wait for a person.',
    start: ['Check For New Content'],
    branch: {
      'One Link At A Time': [1, 0],
      'What Kind Of Content?': 3,
      'Enough To Write From?': 0
    },
    output: {
      'Check For New Content': { timestamp: now.toISOString() },
      'Find New Content': { row_number: 3, 'Date added': today, Link: LINK, 'Text (optional)': '', Status: 'New' },
      'Load Saved Drafts': DRAFTS.map(([channel], index) => ({
        'Draft ID': `LH-OLD-R2-${index + 1}`,
        Link: OLD_LINK,
        Channel: channel
      })),
      'Check Each Link': row,
      'One Link At A Time': row,
      'What Kind Of Content?': row,
      'Open The Blog Post': { data: `<!doctype html><title>How to plan a new starter's first week</title>…` },
      'Get The Text Ready': source,
      'Enough To Write From?': source,
      'AI Model': { model: 'gpt-6-luna' },
      'Write The 4 Drafts': {
        output: {
          title: TITLE,
          linkedin: LINKEDIN,
          facebook: FACEBOOK,
          xThread: THREAD,
          newsletterSubject: SUBJECT,
          newsletterBody: NEWSLETTER
        }
      },
      'Check The Drafts': waiting,
      'Save Drafts For Approval': waiting,
      'Result: Drafts Ready': ready,
      'Update Content Row': ready,
      'Build Content Summary': { text: readyText.join('\n') },
      'Slack: Content Update': { ok: true, channel: CHANNEL }
    },
    outcomes: [
      {
        kind: 'sheets',
        node: 'Save Drafts For Approval',
        file: FILE,
        table: 'Drafts',
        columns: DRAFT_COLUMNS,
        rows: waiting.map(draft => [
          draft['Draft ID'],
          draft['Written at'],
          draft.Title,
          draft.Link,
          draft.Channel,
          draft['Email subject'],
          draft.Draft,
          draft.Status,
          '',
          '',
          ''
        ]),
        highlight: [0, 1, 2, 3]
      },
      {
        kind: 'record',
        node: 'Save Drafts For Approval',
        app: 'Google Sheets',
        title: 'LinkedIn',
        badge: 'Waiting for approval',
        fields: [{ label: 'Draft', value: LINKEDIN }]
      },
      slack('Slack: Content Update', readyText),
      {
        kind: 'record',
        node: 'Save Drafts For Approval',
        app: 'Google Sheets',
        title: 'X thread',
        badge: 'Waiting for approval',
        fields: [{ label: 'Draft', value: THREAD.join('\n\n') }]
      },
      {
        kind: 'sheets',
        node: 'Update Content Row',
        file: FILE,
        table: 'New content',
        columns: CONTENT_COLUMNS,
        rows: [oldRow, [today, LINK, '', 'Drafts ready', TITLE, ready['What happened'], done]],
        highlight: 1
      }
    ]
  }

  // ── A used link, and words that are not a link ───────────────────────────

  const usedLink = `http://www.larkmoorhr.example/blog/first-hire-mistakes/?utm_source=newsletter`
  const notLink = 'our holiday post'
  const skippedNote = 'This link was already used, so nothing new was written.'
  const badNote = 'This is not a public web link.'

  const rows = [
    { row_number: 3, link: usedLink, pasted: '', kind: 'used' },
    { row_number: 4, link: notLink, pasted: '', kind: 'bad' }
  ]

  const skipped = {
    row_number: 3,
    Status: 'Skipped',
    Title: '',
    'What happened': skippedNote,
    'Finished at': done
  }

  const stuck = {
    row_number: 4,
    Status: 'Needs attention',
    Title: '',
    'What happened': badNote,
    'Finished at': done
  }

  const stuckText = [
    '*Larkmoor HR: content update*',
    '',
    ':warning: *Needs attention*',
    `• ${notLink}`,
    `   ${badNote}`,
    '',
    ':fast_forward: *Skipped, already used*',
    `• ${usedLink}`
  ]

  const repeats: DemoScenario = {
    id: 'repeats',
    label: 'Used link and a typo',
    hint: 'One link was used before, one is not a link. Neither costs any AI, and both rows say what happened.',
    start: ['Check For New Content'],
    branch: { 'One Link At A Time': [1, 0], 'What Kind Of Content?': [0, 4] },
    output: {
      'Check For New Content': { timestamp: now.toISOString() },
      'Find New Content': rows.map(item => ({
        row_number: item.row_number,
        'Date added': today,
        Link: item.link,
        'Text (optional)': '',
        Status: 'New'
      })),
      'Load Saved Drafts': DRAFTS.map(([channel], index) => ({
        'Draft ID': `LH-OLD-R2-${index + 1}`,
        Link: OLD_LINK,
        Channel: channel
      })),
      'Check Each Link': rows,
      'One Link At A Time': rows,
      'What Kind Of Content?': rows,
      'Result: Skipped': skipped,
      'Result: Needs Attention': stuck,
      'Update Content Row': [skipped, stuck],
      'Build Content Summary': { text: stuckText.join('\n') },
      'Slack: Content Update': { ok: true, channel: CHANNEL }
    },
    outcomes: [
      slack('Slack: Content Update', stuckText),
      {
        kind: 'sheets',
        node: 'Update Content Row',
        file: FILE,
        table: 'New content',
        columns: CONTENT_COLUMNS,
        rows: [
          oldRow,
          [today, usedLink, '', 'Skipped', '', skippedNote, done],
          [today, notLink, '', 'Needs attention', '', badNote, done]
        ],
        highlight: [1, 2]
      }
    ]
  }

  // ── Approved drafts leave for Gmail and Buffer ───────────────────────────

  const postDay = workday(now, 2)
  const postOn = `${postDay} 09:00`
  const missing = 'Add a date and time in Post on, like 2027-01-15 09:00.'

  const checked = [
    {
      draftId: draftId(0),
      title: TITLE,
      channel: 'LinkedIn',
      subject: '',
      text: LINKEDIN,
      isNewsletter: false,
      when: postOn,
      draftsOnly: true,
      ready: true,
      problem: ''
    },
    {
      draftId: draftId(1),
      title: TITLE,
      channel: 'Facebook',
      subject: '',
      text: FACEBOOK,
      isNewsletter: false,
      when: '',
      draftsOnly: true,
      ready: false,
      problem: missing
    },
    {
      draftId: draftId(3),
      title: TITLE,
      channel: 'Newsletter',
      subject: SUBJECT,
      text: NEWSLETTER,
      isNewsletter: true,
      when: '',
      draftsOnly: true,
      ready: true,
      problem: ''
    }
  ]

  const notes = [
    `Saved in Buffer as a draft for ${postOn}. It will not post by itself.`,
    `${missing} Then set Status back to Approved.`,
    'Saved as a Gmail draft with no address on it. Open it, add your list and send it.'
  ]

  const results = checked.map((draft, index) => ({
    'Draft ID': draft.draftId,
    Status: draft.ready ? 'Scheduled' : 'Needs attention',
    'What happened': notes[index],
    'Finished at': done
  }))

  const line = (index: number) => [`• *${checked[index].channel}*: ${TITLE}`, `   ${notes[index]}`]

  const approvedText = [
    '*Larkmoor HR: approved drafts*',
    '',
    ':white_check_mark: *Done*',
    ...line(0),
    ...line(2),
    '',
    ':warning: *Needs attention*',
    ...line(1)
  ]

  const good = checked.filter(draft => draft.ready)

  const approved: DemoScenario = {
    id: 'approved',
    label: 'Approved drafts',
    hint: 'The newsletter becomes a Gmail draft and the LinkedIn post a Buffer draft. One post has no date, so it waits.',
    start: ['Check For Approved Drafts'],
    branch: {
      'One Draft At A Time': [1, 0],
      'Ready To Go?': [0, 1],
      'Is It The Newsletter?': [0, 1]
    },
    output: {
      'Check For Approved Drafts': { timestamp: now.toISOString() },
      Settings: { testMode: 'on', timezone: 'America/Chicago' },
      'Find Approved Drafts': checked.map(draft => ({
        'Draft ID': draft.draftId,
        Channel: draft.channel,
        Status: 'Approved',
        'Post on': draft.when,
        Draft: draft.text
      })),
      'Find Buffer Account': { data: { account: { organizations: [{ id: 'org_larkmoor', name: 'Larkmoor HR' }] } } },
      'Find Buffer Channels': {
        data: {
          channels: [
            { id: 'ch_linkedin', name: 'Larkmoor HR', service: 'linkedin', isDisconnected: false, isLocked: false },
            { id: 'ch_facebook', name: 'Larkmoor HR', service: 'facebook', isDisconnected: false, isLocked: false },
            { id: 'ch_twitter', name: 'larkmoorhr', service: 'twitter', isDisconnected: false, isLocked: false }
          ]
        }
      },
      'Check Each Draft': checked,
      'One Draft At A Time': checked,
      'Ready To Go?': checked,
      'Lock The Row First': good.map(draft => ({ 'Draft ID': draft.draftId, Status: 'Working on it' })),
      'Is It The Newsletter?': good.map(draft => ({ 'Draft ID': draft.draftId, isNewsletter: draft.isNewsletter })),
      'Save Gmail Draft': { id: 'r-8820174465120937', message: { labelIds: ['DRAFT'] } },
      'Save In Buffer': {
        data: {
          createPost: {
            post: { id: 'post_7f3a91', status: 'draft', dueAt: new Date(at(postDay, '09:00')).toISOString() }
          }
        }
      },
      'Write Down The Result': results,
      'Update Draft Row': results,
      'Build Schedule Summary': { text: approvedText.join('\n') },
      'Slack: Approved Drafts': { ok: true, channel: CHANNEL }
    },
    outcomes: [
      {
        kind: 'email',
        node: 'Save Gmail Draft',
        from: 'Larkmoor HR',
        to: '(no address yet)',
        subject: SUBJECT,
        body: NEWSLETTER,
        time,
        draft: true
      },
      {
        kind: 'record',
        node: 'Save In Buffer',
        app: 'Buffer',
        title: 'LinkedIn · Larkmoor HR',
        badge: 'Draft',
        fields: [
          { label: 'Date and time', value: postOn },
          { label: 'Post', value: LINKEDIN }
        ]
      },
      slack('Slack: Approved Drafts', approvedText),
      {
        kind: 'sheets',
        node: 'Update Draft Row',
        file: FILE,
        table: 'Drafts',
        columns: DRAFT_COLUMNS,
        rows: checked.map((draft, index) => [
          draft.draftId,
          stamp(new Date(now.getTime() - 3 * 3_600_000)),
          TITLE,
          LINK,
          draft.channel,
          draft.subject,
          draft.text,
          results[index].Status,
          draft.when,
          notes[index],
          done
        ]),
        highlight: [0, 1, 2]
      }
    ]
  }

  return [post, approved, repeats]
}

export const aiContentRepurposing: DemoBundle = { layout: layout as DemoLayout, scenarios }
