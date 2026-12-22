'use client'

import { RecordCard, SlackCard } from '@/components/landing/film/app-cards'
import { FilmStage } from '@/components/landing/film/film-stage'
import { LINES } from '@/components/landing/film/films/weekly-business-report-lines'
import { filmOf } from '@/components/landing/film/films/two-worlds'
import { ToolMark } from '@/components/landing/scenes/tool-mark'

/**
 * Film 14, Weekly Business Report, in two worlds: Dennice runs the office at
 * Wrenfield and explains; Carlos owns it, and asks. One week's report drives
 * the tour. The marker lands on the number check and on the forgotten quote.
 * Facts come only from the case study's .mdx and the map's lanes; the numbers
 * are illustration.
 */
const FILM = filmOf({
  slug: 'weekly-business-report',
  title: 'Weekly Business Report',
  lines: LINES,
  guide: 'dennice',
  guest: 'carlos',
  desk: {
    clock: 'Monday · 9:30 AM',
    card: 'Last week',
    sub: '4 places',
    rows: [
      { title: 'Sales', note: 'In HubSpot', at: 'Copying' },
      { title: 'Finished jobs', note: 'In a spreadsheet', at: 'Not yet' },
      { title: 'Two kinds of ads', note: 'In two more places', at: 'Not yet' },
      { title: 'Big quote', note: 'Nobody called back', at: '16 days', wrong: true }
    ],
    label: 'WRENFIELD',
    folder: 'REPORTS'
  },
  before: 'Last week is spread over four places, and nobody has put it together.',
  chips: ['Before', 'Monday 8 AM', 'Through the build', 'If nobody answers', 'The result'],
  arrives: ['start'],
  build: [
    {
      say: 3,
      lane: 'Collect the week',
      steps: ['Every Monday At 8 AM', 'Week Already Done?'],
      card: 'numbers',
      show: ['fresh']
    },
    { say: 4, lane: 'Collect the week', steps: ['Get Deals From HubSpot'], card: 'numbers', show: ['sales'] },
    { say: 5, show: ['jobs'] },
    { say: 6 },
    { say: 7, lane: 'Write the report', steps: ['Do The Math With Rules'] },
    {
      say: 8,
      lane: 'Write the report',
      steps: ['Write Wins And Problems', 'Suggest 3 Next Steps'],
      card: 'report',
      show: ['written']
    },
    { say: 9, show: ['checked'], mark: { shape: 'loop', on: 'report-checks' } },
    { say: 10 },
    { say: 11, mark: { shape: 'under', on: 'quote' } },
    { say: 12, lane: 'The owner approves', steps: ['Ask The Owner In Slack'], card: 'slack', show: ['asked'] },
    { say: 13 },
    { say: 14, show: ['approved'] },
    {
      say: 15,
      lane: 'Share and save',
      steps: ['Share With The Team', 'Email The Team', 'Update The Report Log'],
      card: 'sent',
      show: ['sent']
    }
  ],
  others: [
    { say: 16 },
    { say: 17, lane: 'The owner approves', steps: ['Approve Or Decline'] },
    { say: 18, lane: 'If something breaks', steps: ['When A Step Fails', 'Send Slack Alert'] }
  ],
  cards: on => (
    <>
      <RecordCard
        target='numbers'
        mark={<ToolMark tool='hubspot' size={18} />}
        title='Last week'
        status={on('jobs') ? 'Collected' : on('start') ? 'Collecting' : 'Waiting'}
        fields={[
          { label: 'Enquiries', value: '14', shown: on('sales') },
          { label: 'Jobs won', value: '6', shown: on('sales') },
          { label: 'Jobs finished', value: '11', shown: on('jobs') },
          { label: 'Leads from ads', value: '9', shown: on('jobs') }
        ]}
        checksTitle='Report log'
        checks={[{ label: 'Week not done yet', state: on('fresh') ? 'ok' : 'wait' }]}
      />
      <RecordCard
        target='report'
        mark={<ToolMark tool='openai' size={18} />}
        title='The report'
        status={on('checked') ? 'Checked' : on('written') ? 'Written' : 'Waiting'}
        fields={[
          { label: 'Win', value: '6 jobs won, up 2', shown: on('written') },
          { label: 'Problem', value: 'Fewer ad leads', shown: on('written') },
          { label: 'Next step', value: 'Call the big quote', shown: on('written'), target: 'quote' }
        ]}
        checksTitle='Numbers'
        checks={[
          { label: 'Added up by rules', state: on('written') ? 'ok' : 'wait' },
          { label: 'Match the data', state: on('checked') ? 'ok' : 'wait' }
        ]}
      />
      <SlackCard
        channel='Carlos'
        posts={[
          {
            who: 'Weekly report',
            text: 'Last week is ready. Open it to edit, approve or decline.',
            shown: on('asked'),
            buttons: [{ label: 'Open the report', tone: 'go', pressed: on('approved') }],
            reply: 'Edited and approved',
            replied: on('approved')
          }
        ]}
      />
      <RecordCard
        target='sent'
        mark={<ToolMark tool='gmail' size={18} />}
        title='To the team'
        status={on('sent') ? 'Shared' : 'Waiting'}
        tone={on('sent') ? 'ok' : 'neutral'}
        fields={[
          { label: 'Slack', value: 'Posted', shown: on('sent') },
          { label: 'Email', value: 'Sent', shown: on('sent') },
          { label: 'Report log', value: 'Saved', shown: on('sent') }
        ]}
      />
    </>
  ),
  cta: 'See how it works below'
})

export function WeeklyReportFilm() {
  return <FilmStage def={FILM} />
}
