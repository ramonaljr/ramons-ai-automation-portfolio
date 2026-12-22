import layout from '@/content/demos/ai-proposal-builder.layout.json'
import { clock, dayFrom, stamp } from '@/lib/demos/sample'
import type { DemoBundle, DemoLayout, DemoOutcome, DemoScenario } from '@/lib/demos/types'

/**
 * Garden proposals for Fallowmere, the fictional company the build was made
 * for. The notes, the AI's choices and every total are what the build returned
 * for these clients in its own test runs; prices come from its price list tab.
 */

const CHANNEL = 'operations'
const APP = 'Automation Bot'
const FILE = 'Fallowmere - Price List and Proposal Log'
const TIERS = ['Essential', 'Recommended', 'Complete']

const LOG_COLUMNS = [
  'Proposal ID',
  'Made at',
  'Client',
  'Client email',
  'Project',
  'Budget',
  'Status',
  'Essential',
  'Recommended',
  'Complete',
  'Check first',
  'Document',
  'Finished at',
  'What happened'
]

/** Code, item, unit, price, good to know: the build's own price list. */
const PRICES: [string, string, string, number, string][] = [
  ['DES-01', 'Garden design and plan', 'project', 950, 'Always include once'],
  ['SIT-01', 'Clear and level the ground', 'sq ft', 3, 'Only the area we build or plant on'],
  ['SIT-02', 'Remove old paving or concrete', 'sq ft', 4, ''],
  ['SIT-03', 'Take away waste', 'load', 380, '1 load covers up to 200 sq ft of old paving'],
  ['PAT-01', 'Concrete paver patio', 'sq ft', 22, 'Good value'],
  ['PAT-02', 'Natural stone patio', 'sq ft', 38, 'Use instead of PAT-01, never both'],
  ['PAT-03', 'Gravel area', 'sq ft', 9, ''],
  ['PTH-01', 'Stepping stone path', 'ft', 28, ''],
  ['WAL-01', 'Low garden wall, up to 2 ft high', 'ft', 95, ''],
  ['FEN-01', 'Wood fence, 6 ft high', 'ft', 48, ''],
  ['LAW-01', 'New lawn', 'sq ft', 3.5, ''],
  ['PLA-01', 'Planting bed with soil and mulch', 'sq ft', 14, 'Plants are extra'],
  ['PLA-02', 'Low-care shrub', 'each', 45, 'About 1 for every 10 sq ft of bed'],
  ['PLA-03', 'Tree, 6 to 8 ft tall', 'each', 320, ''],
  ['RAI-01', 'Raised wood planter', 'each', 290, ''],
  ['PER-01', 'Wood pergola, 10 x 12 ft', 'each', 4200, ''],
  ['LIG-01', 'Garden lights, set of 6', 'set', 680, 'Needs outdoor power nearby'],
  ['WAT-01', 'Drip watering for one area', 'area', 540, ''],
  ['FIR-01', 'Stone fire pit', 'each', 1850, 'Wood burning'],
  ['BEN-01', 'Built-in bench', 'ft', 130, ''],
  ['CAR-01', 'Garden care visit', 'visit', 160, '']
]

type Project = {
  id: string
  client: string
  firstName: string
  email: string
  project: string
  budget: number
  notes: string
  summary: string

  /** Code, then the amount in each of the three options. */
  items: [string, number, number, number][]
  options: [string, string, string]
  checkFirst: string[]
  body: string
}

const MAYA: Project = {
  id: 'FM-1616',
  client: 'Maya Lindgren',
  firstName: 'Maya',
  email: 'maya@lindgren.example',
  project: 'Back garden makeover',
  budget: 25000,
  notes: `Met Maya at the house Tuesday. Back garden about 40 x 30 ft, mostly tired lawn. Old concrete slab by the back door, 16 x 12 ft, she hates it, wants it gone.
Wants a patio big enough for a table for 8. We paced it out at 20 x 16 ft. Loves natural stone but worried about the cost.
2 kids and a dog, so keep some grass. Around 500 sq ft of new lawn.
Planting bed along the back fence, 30 x 4 ft. Low care please, she travels for work.
Lights for the evening would be nice. Would love a fire pit "one day".
Side gate is 4 ft wide, fine for a small digger. Power socket on the back wall.
Wants it done before her daughter's party on June 12.
Budget around 25k, could stretch a little for the right thing.`,
  summary:
    'You want a fresh back garden with a generous patio, some lawn for the kids and dog, and an easy-care planting bed. You would love natural stone and evening lights, with a fire pit as a possible later addition.',
  items: [
    ['DES-01', 1, 1, 1],
    ['SIT-01', 940, 940, 940],
    ['SIT-02', 192, 192, 192],
    ['SIT-03', 1, 1, 1],
    ['PAT-01', 320, 0, 0],
    ['PAT-02', 0, 320, 320],
    ['LAW-01', 500, 500, 500],
    ['PLA-01', 120, 120, 120],
    ['PLA-02', 12, 12, 12],
    ['LIG-01', 0, 1, 1],
    ['FIR-01', 0, 0, 1]
  ],
  options: [
    'A practical makeover with a concrete paver patio, new lawn and low-care planting.',
    'Natural stone and evening garden lights make this the best fit for your wishes.',
    'Includes everything in Recommended, with a stone fire pit for relaxed evenings.'
  ],
  checkFirst: [
    "The client gave a date: Before your daughter's party on June 12. Check that you can make it.",
    'The AI worked out these amounts. They are not written in the notes: Clear and level the ground (940 sq ft).'
  ],
  body: 'This plan keeps a good stretch of lawn for the kids and dog while making room for a patio where everyone can gather. We have included natural stone and evening lights in the recommended option, with a fire pit as an extra choice.'
}

const ADAEZE: Project = {
  id: 'FM-1588',
  client: 'Adaeze Whitcombe',
  firstName: 'Adaeze',
  email: 'adaeze@whitcombe.example',
  project: 'Patio and pergola',
  budget: 4000,
  notes: `Adaeze wants a patio 18 x 15 ft and a wood pergola over the seating end. New lawn on the rest, about 300 sq ft.
Nothing to remove, it is bare soil. Flat.
Budget is 4000. I told her that is tight but we would show her what it costs.`,
  summary:
    'You want an 18 by 15 ft patio with a wood pergola over the seating end, plus a new lawn of about 300 sq ft. The options show a straightforward concrete patio or a natural stone upgrade, with the pergola included in the two fuller options.',
  items: [
    ['DES-01', 1, 1, 1],
    ['PAT-01', 270, 270, 0],
    ['PAT-02', 0, 0, 270],
    ['LAW-01', 300, 300, 300],
    ['PER-01', 0, 1, 1]
  ],
  options: [
    'A concrete paver patio and new lawn, with a design plan.',
    'Adds the wood pergola over the seating end.',
    'Includes the pergola and upgrades the patio to natural stone.'
  ],
  checkFirst: ['Over the client’s budget of $4,000: Essential by $3,940, Recommended by $8,140, Complete by $12,460.'],
  body: 'The proposal focuses on creating a comfortable seating end with the pergola you described. It also shows a natural stone patio option alongside the concrete paver option.'
}

const money = (amount: number) => `$${amount.toLocaleString('en-US')}`
const priceOf = (code: string) => PRICES.find(price => price[0] === code)!

const units = (amount: number, unit: string) => {
  const shown = amount.toLocaleString('en-US')

  if (unit === 'each') return shown

  return `${shown} ${amount === 1 || unit === 'ft' || unit === 'sq ft' ? unit : `${unit}s`}`
}

const totalsOf = (project: Project) =>
  [0, 1, 2].map(tier =>
    money(project.items.reduce((sum, item) => sum + (item[tier + 1] as number) * priceOf(item[0])[3], 0))
  )

function scenarios(now: Date): DemoScenario[] {
  const made = stamp(now)
  const answered = new Date(now.getTime() + 11 * 60_000)

  const longDate = (days: number) =>
    new Date(`${dayFrom(now, days)}T12:00:00Z`).toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC'
    })

  /** The form, and the check for a proposal already open. */
  function intake(project: Project, id = project.id) {
    const row = {
      'Proposal ID': id,
      'Made at': made,
      Client: project.client,
      'Client email': project.email,
      Project: project.project,
      Budget: money(project.budget),
      Status: 'Writing'
    }

    return {
      'Proposal Form': {
        'Client name': project.client,
        'Client email': project.email,
        'Project name': project.project,
        'Budget in dollars': project.budget,
        Notes: project.notes,
        submittedAt: now.toISOString(),
        formMode: 'production'
      },
      Settings: {
        company: 'Fallowmere',
        about: 'Designs and builds gardens and patios',
        signOff: 'The Fallowmere team',
        numberStart: 'FM',
        daysValid: 30,
        timezone: 'America/Chicago'
      },
      'Tidy The Form': {
        proposalId: id,
        client: project.client,
        firstName: project.firstName,
        email: project.email,
        project: project.project,
        notes: project.notes,
        budget: project.budget,
        budgetText: money(project.budget),
        madeAt: made,
        dateText: longDate(0),
        validText: longDate(30)
      },
      'Add To Proposal Log': row
    }
  }

  const formCard = (project: Project): DemoOutcome => ({
    kind: 'form',
    node: 'Proposal Form',
    title: 'Fallowmere: make a proposal',
    fields: [
      { label: 'Client name', value: project.client },
      { label: 'Client email', value: project.email },
      { label: 'Project name', value: project.project },
      { label: 'Budget in dollars', value: String(project.budget) },
      { label: 'Notes', value: project.notes }
    ]
  })

  /** A proposal from the form to the owner's answer. */
  function run(project: Project, approve: boolean) {
    const totals = totalsOf(project)
    const title = `${project.project}, ${project.client}`
    const subject = `Your garden proposal: ${project.project}`
    const docName = `Proposal ${project.id} - ${project.client} - ${project.project}`
    const pdf = `Fallowmere Proposal - ${project.project}.pdf`
    const documentId = `1Fm${project.id.slice(3)}kQ7vXr2LwTnB9sYcE4`
    const link = `https://docs.google.com/document/d/${documentId}/edit`

    const email = [
      `Hi ${project.firstName},`,
      project.body,
      'The proposal is attached as a PDF. It has three options, so you can pick the one that fits best.',
      'Just reply with the option you like, or with any questions.',
      'The Fallowmere team'
    ].join('\n\n')

    const status = approve ? 'Approved' : 'Not sent'
    const finalStatus = approve ? 'Email draft ready' : 'Not sent'

    const note = approve
      ? 'The owner approved it.'
      : 'The owner chose not to send it. The document is still in Google Drive.'

    const rows = project.items.map(([code, ...amounts]) => {
      const [, item, unit, price] = priceOf(code)

      return {
        code,
        item,
        cells: amounts.map(amount => (amount ? `${units(amount, unit)}\n${money(amount * price)}` : '–'))
      }
    })

    const asked = [
      `:seedling: *Proposal ready to check: ${title}*`,
      ...TIERS.map((tier, index) => `${tier}: *${totals[index]}*`),
      `Budget: ${money(project.budget)}`,
      '',
      ':warning: *Check first*',
      ...project.checkFirst.map(line => `• ${line}`),
      '',
      'Open the proposal',
      'You can change it right in the document.',
      '',
      '*Nothing goes to the client. When you approve, a Gmail draft is made and you press Send.*'
    ]

    const told = approve
      ? [
          `:white_check_mark: *Email draft ready: ${title}*`,
          note,
          `To: ${project.email}`,
          'Open the proposal',
          'Open your Gmail drafts, check it once more and press Send.'
        ]
      : [`:no_entry_sign: *Proposal not sent: ${title}*`, note, 'Open the proposal']

    const answer = {
      data: { 'Email subject': subject, 'Cover email': email, Decision: approve ? 'Approve' : "Don't send" }
    }

    const read = { approved: approve, status, note, email, subject }
    const checked = { ok: true, problem: '', totals, note: '' }

    const doc = {
      documentId,
      title: docName,
      body: { content: `(${rows.length + 2} table rows, ${TIERS.length} options)` }
    }

    const math = {
      ok: true,
      problem: '',
      rows,
      totals,
      checkFirst: project.checkFirst,
      email,
      subject,
      docName
    }

    const output: Record<string, unknown> = {
      ...intake(project),
      'Read Proposal Log': [{ 'Proposal ID': project.id, Client: project.client, Status: 'Writing' }],
      'Already Working On It?': { isNew: true, earlierId: '', earlierStatus: '', earlierLink: '' },
      'New Proposal?': { isNew: true },
      'Get Price List': PRICES.map(([Code, Item, Unit, Price, hint]) => ({
        Code,
        Item,
        Unit,
        Price,
        'Good to know': hint
      })),
      'Read The Price List': {
        list: PRICES.map(([code, item, unit, price, hint]) => ({ code, item, unit, cents: price * 100, hint })),
        badRows: []
      },
      'AI Model': { model: 'gpt-6-luna' },
      'Read The Notes': {
        output: {
          summary: project.summary,
          items: project.items.map(([code, essential, recommended, complete]) => ({
            code,
            essential,
            recommended,
            complete,
            sizeMissing: false
          })),
          notOnPriceList: [],
          optionNotes: {
            essential: project.options[0],
            recommended: project.options[1],
            complete: project.options[2]
          },
          questions: [],
          email: project.body
        }
      },
      'Do The Math': math,
      'Can We Make It?': { ok: true },
      'Copy The Template': { id: documentId, name: docName, mimeType: 'application/vnd.google-apps.document' },
      'Read The New Copy': { ...doc, body: { content: '(the template, with blanks to fill in)' } },
      'Plan The Changes': { documentId, link },
      'Fill In The Proposal': { documentId, replies: '(every blank filled in)' },
      'Save The Draft': {
        'Proposal ID': project.id,
        Status: 'Waiting for approval',
        Essential: totals[0],
        Recommended: totals[1],
        Complete: totals[2],
        'Check first': project.checkFirst.join('\n'),
        Document: link
      },
      'Prepare The Message': { subject, email, askText: asked.join('\n') },
      'Ask The Owner': answer,
      'Answered?': answer,
      'Read The Answer': read,
      'Approved?': read,
      ...(approve && {
        'Read The Document Again': doc,
        'Check The Document': checked,
        'Does It Add Up?': checked,
        'Make The PDF': { fileName: pdf, mimeType: 'application/pdf', fileExtension: 'pdf' },
        'Make The Gmail Draft': { id: 'r-4471902836615520', message: { labelIds: ['DRAFT'] } }
      }),
      'Write Down The Result': {
        'Proposal ID': project.id,
        Status: finalStatus,
        Essential: totals[0],
        Recommended: totals[1],
        Complete: totals[2],
        'Finished at': stamp(answered),
        'What happened': note,
        slack: told.join('\n')
      },
      'Update Proposal Log': {
        'Proposal ID': project.id,
        Status: finalStatus,
        'Finished at': stamp(answered),
        'What happened': note
      },
      'Slack: Tell The Team': { ok: true, channel: CHANNEL }
    }

    const outcomes: DemoOutcome[] = [
      formCard(project),
      {
        kind: 'slack',
        node: 'Ask The Owner',
        channel: CHANNEL,
        app: APP,
        time: clock(now),
        text: asked,
        buttons: ['Check and approve']
      },
      {
        kind: 'slack',
        node: 'Slack: Tell The Team',
        channel: CHANNEL,
        app: APP,
        time: clock(answered),
        text: told
      },
      ...(approve
        ? [
            {
              kind: 'email' as const,
              node: 'Make The Gmail Draft',
              from: 'Fallowmere',
              to: project.email,
              subject,
              body: email,
              time: clock(answered),
              draft: true,
              attachment: pdf
            }
          ]
        : []),
      {
        kind: 'record',
        node: 'Fill In The Proposal',
        app: 'Google Docs',
        title: docName,
        fields: [
          { label: 'Summary', value: project.summary },
          ...TIERS.map((tier, index) => ({ label: `${tier} · ${totals[index]}`, value: project.options[index] }))
        ]
      },
      {
        kind: 'sheets',
        app: 'Google Docs',
        node: 'Fill In The Proposal',
        file: docName,
        table: 'Price table',
        columns: ['Item', ...TIERS],
        rows: [
          ...rows.map(row => [row.item, ...row.cells.map(cell => cell.replace('\n', ' · '))]),
          ['Total', ...totals]
        ],
        highlight: rows.length
      },
      {
        kind: 'sheets',
        node: 'Update Proposal Log',
        file: FILE,
        table: 'Proposal log',
        columns: LOG_COLUMNS,
        rows: [
          [
            project.id,
            made,
            project.client,
            project.email,
            project.project,
            money(project.budget),
            finalStatus,
            ...totals,
            project.checkFirst.join(' '),
            link,
            stamp(answered),
            note
          ]
        ],
        highlight: 0
      }
    ]

    return {
      output,
      outcomes,
      branch: {
        'New Proposal?': 0,
        'Can We Make It?': 0,
        'Answered?': 0,
        'Approved?': approve ? 0 : 1,
        'Does It Add Up?': 0
      },
      waits: { 'Ask The Owner': 'Waiting for the owner to check the proposal' }
    }
  }

  // ── The same client and project again ────────────────────────────────────

  const secondId = 'FM-1622'
  const totals = totalsOf(MAYA)
  const twice = `There is already an open proposal for this client and project: ${MAYA.id}.`
  const isDuplicate = { isNew: false, earlierId: MAYA.id, earlierStatus: 'Email draft ready' }

  const duplicateSlack = [
    `:fast_forward: *No new proposal made: ${MAYA.project}, ${MAYA.client}*`,
    `${twice} Its status is "Email draft ready".`,
    'Open it',
    'To start again, delete its row in the Proposal log.'
  ]

  const duplicate: DemoScenario = {
    id: 'duplicate',
    label: 'Same project sent twice',
    hint: 'Maya’s proposal is already open, so no second one is made. Slack links to the first.',
    branch: { 'New Proposal?': 1 },
    output: {
      ...intake(MAYA, secondId),
      'Read Proposal Log': [
        { 'Proposal ID': MAYA.id, Client: MAYA.client, Status: 'Email draft ready' },
        { 'Proposal ID': secondId, Client: MAYA.client, Status: 'Writing' }
      ],
      'Already Working On It?': isDuplicate,
      'New Proposal?': isDuplicate,
      'Write Down The Result': {
        'Proposal ID': secondId,
        Status: 'Duplicate',
        'Finished at': made,
        'What happened': twice,
        slack: duplicateSlack.join('\n')
      },
      'Update Proposal Log': {
        'Proposal ID': secondId,
        Status: 'Duplicate',
        'Finished at': made,
        'What happened': twice
      },
      'Slack: Tell The Team': { ok: true, channel: CHANNEL }
    },
    outcomes: [
      formCard(MAYA),
      {
        kind: 'slack',
        node: 'Slack: Tell The Team',
        channel: CHANNEL,
        app: APP,
        time: clock(now),
        text: duplicateSlack
      },
      {
        kind: 'sheets',
        node: 'Update Proposal Log',
        file: FILE,
        table: 'Proposal log',
        columns: LOG_COLUMNS,
        rows: [
          [
            MAYA.id,
            stamp(new Date(now.getTime() - 95 * 60_000)),
            MAYA.client,
            MAYA.email,
            MAYA.project,
            money(MAYA.budget),
            'Email draft ready',
            ...totals,
            MAYA.checkFirst.join(' '),
            'docs.google.com/document/d/1Fm1616…',
            stamp(new Date(now.getTime() - 84 * 60_000)),
            'The owner approved it.'
          ],
          [
            secondId,
            made,
            MAYA.client,
            MAYA.email,
            MAYA.project,
            money(MAYA.budget),
            'Duplicate',
            '',
            '',
            '',
            '',
            '',
            made,
            twice
          ]
        ],
        highlight: 1
      }
    ]
  }

  return [
    {
      id: 'maya',
      label: 'Garden makeover · approved',
      hint: 'Rough notes become three priced options. The owner approves, and a Gmail draft is ready to send.',
      ...run(MAYA, true)
    },
    {
      id: 'over',
      label: 'Over budget · not sent',
      hint: 'Every option costs more than the $4,000 budget. The owner is warned and decides not to send it.',
      ...run(ADAEZE, false)
    },
    duplicate
  ]
}

export const aiProposalBuilder: DemoBundle = { layout: layout as DemoLayout, scenarios }
