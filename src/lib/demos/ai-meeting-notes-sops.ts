import layout from '@/content/demos/ai-meeting-notes-sops.layout.json'
import { clock, dayFrom, longDay, shift } from '@/lib/demos/sample'
import type { DemoBundle, DemoLayout, DemoOutcome, DemoScenario } from '@/lib/demos/types'

/**
 * Meeting notes for Pennock Vale, the fictional agency the build was made for.
 *
 * This is the first of its three Zaps (the others write step-by-step guides
 * and send failure alerts). The transcript and the AI's notes are from the
 * build's own test run; the meeting is moved to the latest Monday, and every
 * due date with it, so the days of the week still match what people say.
 */

const CHANNEL = 'operations'
const APP = 'Automation Bot'
const FILE = 'Pennock Vale - Notes and SOP Log'

const LOG_COLUMNS = ['Date added', 'File name', 'File ID', 'Type', 'Status', 'Tasks made', 'Finished document', 'Notes']

const STEP = {
  trigger: '1. New transcript in the Meetings folder',
  used: '2. Check if this file was used before',
  isNew: '3. Only continue if the file is new',
  read: '4. Read the transcript',
  enough: '5. Check there is enough to write up',
  log: '6. Add the file to the log',
  split: '7. Split into paths',
  pathShort: '8. Path conditions',
  tellShort: '9. Tell the team the file was too short',
  pathEnough: '10. Path conditions',
  write: '11. Write the meeting notes',
  approve: '12. Ask a person to approve the notes',
  splitAnswer: '13. Split into paths',
  pathApproved: '14. Path conditions',
  prepare: '15. Get the approved text ready',
  save: '16. Save the notes as a Google Doc',
  logDone: '17. Mark the file as done in the log',
  summary: '18. Post the summary in Slack',
  hasTasks: '19. Only continue if there are tasks',
  loop: '20. Go through the tasks one by one',
  task: '21. Create the ClickUp task',
  pathDeclined: '22. Path conditions',
  logDeclined: '23. Mark the file as declined in the log'
}

function scenarios(now: Date): DemoScenario[] {
  const today = dayFrom(now)
  const monday = shift(today, -((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7))
  const due = (days: number) => shift(monday, days)
  const time = clock(now)
  const later = clock(new Date(now.getTime() + 7 * 60_000))

  /** "4 Jan 2027 9:15 AM": how the build writes when a file was added. */
  const added = `${new Date(`${today}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC'
  })} ${time}`

  /** Trigger to log: what every file goes through. */
  function opening(name: string, id: string, text: string, words: number, enough: boolean) {
    const note = enough ? '' : `Only ${words} words were found, so no notes were written.`
    const status = enough ? 'Waiting for approval' : 'Too short'

    return {
      [STEP.trigger]: {
        id,
        title: name,
        mimeType: 'application/vnd.google-apps.document',
        alternateLink: `https://docs.google.com/document/d/${id}/edit`
      },
      [STEP.used]: { _zap_search_was_found_status: false },
      [STEP.isNew]: { passed: true, 'File was found in the log': false },
      [STEP.read]: { title: name, textContent: text },
      [STEP.enough]: { word_count: words, enough: enough ? 'yes' : 'no', status, note, date_added: added },
      [STEP.log]: {
        'Date added': added,
        'File name': name,
        'File ID': id,
        Type: 'Meeting notes',
        Status: status,
        Notes: note
      },
      [STEP.split]: { path: enough ? 'Path B: Enough to write up' : 'Path A: Too short to write up' }
    }
  }

  const logSheet = (node: string, row: (string | number)[]): DemoOutcome => ({
    kind: 'sheets',
    node,
    file: FILE,
    table: 'Log',
    columns: LOG_COLUMNS,
    rows: [row],
    highlight: 0
  })

  // ── The kickoff meeting ──────────────────────────────────────────────────

  const fileId = '1Hk7RpWv2cTn9LxQe4Jd'
  const fileName = `${monday} Harlow Bakery website kickoff`
  const meeting = 'Harlow Bakery website kickoff'
  const docTitle = `${monday} ${meeting} - Meeting notes`
  const docLink = 'https://docs.google.com/document/d/1Pv5YbKs8uQm3ZrNf6Ga/edit'
  const launch = due(56)

  const transcript = `Meeting: ${meeting}
Date: ${longDay(monday)}
People: Tessa Lund (account manager, Pennock Vale), Marcus Bell (designer, Pennock Vale), Priya Nair (copywriter, Pennock Vale), Owen Harlow (owner, Harlow Bakery)

Tessa: Thanks for joining, everyone. Owen, the goal today is to agree what goes on the new site and who does what.
Owen: The main thing for me is that people can order celebration cakes online.
Tessa: So online cake orders are the priority. Do you also want delivery at launch?
Owen: No, let's keep it to pickup only for launch.
Marcus: I'd suggest five pages. Home, Cakes, Order, About and Contact.
Owen: Five is fine.
Marcus: I'll have the first homepage design ready by Friday.
Tessa: We also need someone to check which online payment service works with your till.
Owen: Good point. I'm not sure who should do that.
Tessa: Let's leave that open for now…`

  const summary = `The site will focus on online celebration cake orders for pickup at launch. The planned site has five pages, and the team aims to launch on ${launch}. The team assigned design, copy, photo, and timeline tasks. The payment service check and extra photo budget still need follow-up.`

  const decisions = [
    'Launch will be pickup only; delivery can be considered later in the year.',
    'The site will have five pages: Home, Cakes, Order, About, and Contact.',
    `The team aims to launch on ${launch}.`
  ]

  const tasks: [string, string, string][] = [
    ['Create the first homepage design', 'Marcus Bell', due(4)],
    ['Write the text for the Home and Cakes pages', 'Priya Nair', due(9)],
    ['Send about twenty cake photos', 'Owen Harlow', due(3)],
    ['Send the project timeline', 'Tessa Lund', due(1)],
    ["Check which online payment service works with the bakery's till", 'Not set', 'Not set'],
    ["Review Owen's cake photos and decide whether extra photos are needed", 'Not set', 'Not set']
  ]

  const question = "What budget, if any, will be needed for extra photos if Owen's photos are not suitable?"
  const taskLines = tasks.map(([name, owner, day]) => `${name} | ${owner} | ${day}`)
  const said = tasks.map(([name, owner, day]) => `• ${name} (Owner: ${owner}, Due: ${day})`)

  const notes = {
    meeting_title: meeting,
    meeting_date: monday,
    summary,
    decisions: decisions.map(line => `- ${line}`).join('\n'),
    action_items: taskLines.join('\n'),
    open_questions: `- ${question}`
  }

  const kickoff = {
    ...opening(fileName, fileId, transcript, 304, true),
    [STEP.pathEnough]: { passed: true, enough: 'yes' },
    [STEP.write]: notes
  }

  const waits = { [STEP.approve]: 'Waiting for a person to read the notes and approve' }

  const reviewCard = (submit: string): DemoOutcome => ({
    kind: 'form',
    node: STEP.approve,
    app: 'Zapier approval page',
    title: `Meeting notes to check: ${fileName}`,
    submit,
    fields: [
      { label: 'Meeting title', value: meeting },
      { label: 'Meeting date', value: monday },
      { label: 'Summary', value: summary },
      { label: 'Decisions', value: notes.decisions },
      { label: 'Action items', value: notes.action_items },
      { label: 'Open questions', value: notes.open_questions }
    ]
  })

  const summaryText = [
    `*${docTitle}*`,
    summary,
    '',
    '*Decisions*',
    ...decisions.map(line => `• ${line}`),
    '',
    '*Action items*',
    ...said,
    '',
    'Open the full notes'
  ]

  const approved: DemoScenario = {
    id: 'approved',
    label: 'Kickoff meeting · approved',
    hint: 'A transcript becomes tidy notes, a Slack summary and 6 ClickUp tasks, once a person approves.',
    branch: { [STEP.split]: 1, [STEP.splitAnswer]: 0 },
    waits,
    output: {
      ...kickoff,
      [STEP.approve]: { decision: 'approved', status: 'completed', edited_content: notes },
      [STEP.splitAnswer]: { path: 'Path A: Approved' },
      [STEP.pathApproved]: { passed: true, decision: 'approved' },
      [STEP.prepare]: {
        doc_title: docTitle,
        task_count: tasks.length,
        has_tasks: 'yes',
        task_name: tasks.map(task => task[0]),
        task_owner: tasks.map(task => task[1]),
        task_due_text: tasks.map(task => task[2])
      },
      [STEP.save]: { id: '1Pv5YbKs8uQm3ZrNf6Ga', title: docTitle, alternateLink: docLink },
      [STEP.logDone]: { Status: 'Done', 'Tasks made': tasks.length, 'Finished document': docLink },
      [STEP.summary]: { ok: true, channel: CHANNEL },
      [STEP.hasTasks]: { passed: true, has_tasks: 'yes' },
      [STEP.loop]: tasks.map(([name, owner, day], index) => ({
        loop_iteration: index + 1,
        name,
        owner,
        due_text: day,
        due: day === 'Not set' ? '' : day
      })),
      [STEP.task]: tasks.map(([name, owner, day], index) => ({
        id: `86c4p${index + 1}`,
        name,
        due_date: day === 'Not set' ? null : day,
        description: `Owner: ${owner}\nDue: ${day}\nFrom: ${docTitle}`
      }))
    },
    outcomes: [
      reviewCard('Approve'),
      {
        kind: 'slack',
        node: STEP.summary,
        channel: CHANNEL,
        app: APP,
        time: later,
        text: summaryText
      },
      {
        kind: 'record',
        node: STEP.task,
        app: 'ClickUp',
        title: 'Pennock Vale - Client Tasks',
        badge: '6 new tasks',
        fields: tasks.map(([name, owner, day]) => ({ label: `Owner: ${owner} · Due: ${day}`, value: name }))
      },
      {
        kind: 'record',
        node: STEP.save,
        app: 'Google Docs',
        title: docTitle,
        fields: [
          { label: 'Summary', value: summary },
          { label: 'Decisions', value: decisions.map(line => `• ${line}`).join('\n') },
          {
            label: 'Action items',
            value: tasks.map(([name, owner, day]) => `• ${name} - Owner: ${owner} - Due: ${day}`).join('\n')
          },
          { label: 'Open questions', value: `• ${question}` }
        ]
      },
      logSheet(STEP.logDone, [added, fileName, fileId, 'Meeting notes', 'Done', tasks.length, docLink, ''])
    ]
  }

  // ── The same notes, declined ─────────────────────────────────────────────

  const declinedNote = 'A person declined these notes. Nothing was created or posted.'

  const declined: DemoScenario = {
    id: 'declined',
    label: 'Notes declined',
    hint: 'The person says no. No document, no Slack post and no tasks; the log says why.',
    branch: { [STEP.split]: 1, [STEP.splitAnswer]: 1 },
    waits,
    output: {
      ...kickoff,
      [STEP.approve]: { decision: 'declined', status: 'completed' },
      [STEP.splitAnswer]: { path: 'Path B: Declined' },
      [STEP.pathDeclined]: { passed: true, decision: 'declined' },
      [STEP.logDeclined]: { Status: 'Declined', 'Tasks made': 0, Notes: declinedNote }
    },
    outcomes: [
      reviewCard('Decline'),
      logSheet(STEP.logDeclined, [added, fileName, fileId, 'Meeting notes', 'Declined', 0, '', declinedNote])
    ]
  }

  // ── A recording that caught almost nothing ───────────────────────────────

  const shortId = '1Wq3NdXa7sBe5VoKi2Mh'
  const shortName = `${monday} Quick catch-up`
  const shortNote = 'Only 7 words were found, so no notes were written.'

  const short: DemoScenario = {
    id: 'short',
    label: 'Almost empty file',
    hint: 'Only 7 words were recorded. No AI is used, and Slack says why nothing was made.',
    branch: { [STEP.split]: 0 },
    output: {
      ...opening(shortName, shortId, 'Hello? Can you hear me? One second.', 7, false),
      [STEP.pathShort]: { passed: true, enough: 'no' },
      [STEP.tellShort]: { ok: true, channel: CHANNEL }
    },
    outcomes: [
      {
        kind: 'slack',
        node: STEP.tellShort,
        channel: CHANNEL,
        app: APP,
        time,
        text: [
          `*This file was too short to write up: ${shortName}*`,
          shortNote,
          'No notes or tasks were made.',
          'Open the file'
        ]
      },
      logSheet(STEP.log, [added, shortName, shortId, 'Meeting notes', 'Too short', '', '', shortNote])
    ]
  }

  return [approved, declined, short]
}

export const aiMeetingNotesSops: DemoBundle = { layout: layout as DemoLayout, scenarios }
