'use client'

import { RecordCard } from '@/components/landing/film/app-cards'
import { FilmStage } from '@/components/landing/film/film-stage'
import { LINES } from '@/components/landing/film/films/ai-meeting-notes-sops-lines'
import { LetterMark, filmOf } from '@/components/landing/film/films/two-worlds'
import { ToolMark } from '@/components/landing/scenes/tool-mark'

/**
 * Film 13, AI Meeting Notes & Process Guides, in two worlds: Samantha runs
 * Pennock Vale's client calls and explains; Jeson asks. One call's transcript
 * drives the tour. The marker lands on the date nobody agreed and on the
 * approval. Facts come only from the case study's .mdx and the map's lanes;
 * the call, its actions and dates are illustration.
 */
const FILM = filmOf({
  slug: 'ai-meeting-notes-sops',
  title: 'AI Meeting Notes & Process Guides',
  lines: LINES,
  guide: 'samantha',
  guest: 'jeson',
  desk: {
    clock: 'Tuesday · 5:10 PM',
    card: 'After the call',
    sub: 'Not written up',
    rows: [
      { title: 'Client call, 2 PM', note: 'Notes not started', at: '48 min' },
      { title: 'New dates', note: 'Who promised these?', at: 'No owner', wrong: true },
      { title: 'ClickUp tasks', note: 'Typed in by hand', at: 'Later' },
      { title: 'How we set up ads', note: 'Only in one head', at: 'Never' }
    ],
    label: 'PENNOCK VALE',
    folder: 'CALLS'
  },
  before: 'After every call, someone writes the notes and types the tasks by hand.',
  chips: ['Before', 'The transcript', 'Through the build', 'Guides and alerts', 'The result'],
  arrives: ['file'],
  build: [
    {
      say: 3,
      lane: 'New file in a folder',
      steps: ['New Transcript Or Process Notes', 'Used Before? Stop'],
      card: 'file',
      show: ['fresh']
    },
    {
      say: 4,
      lane: 'Write the draft',
      steps: ['Enough To Write Up?', 'Meeting: Notes And Actions'],
      card: 'draft',
      show: ['enough', 'draft']
    },
    { say: 5 },
    { say: 6, mark: { shape: 'under', on: 'not-set' } },
    { say: 7 },
    { say: 8, lane: 'Write the draft', steps: ['Too Short? Tell The Team'] },
    { say: 9, lane: 'A person approves', steps: ['Approval Page'], card: 'approval', show: ['asked'] },
    { say: 10 },
    { say: 11, show: ['edited'], mark: { shape: 'loop', on: 'approval-checks' } },
    { say: 12, lane: 'Save and share', steps: ['Save As A Google Doc'], card: 'shared', show: ['doc'] },
    { say: 13, show: ['slack'] },
    { say: 14, show: ['tasks'] }
  ],
  others: [
    { say: 15 },
    { say: 16, lane: 'Write the draft', steps: ['Process: Step-By-Step Guide'] },
    { say: 17, lane: 'If something breaks', steps: ['When A Zap Fails', 'Send Slack Alert'] }
  ],
  cards: on => (
    <>
      <RecordCard
        target='file'
        mark={<ToolMark tool='googledrive' size={18} />}
        title='Meetings folder'
        status={on('fresh') ? 'Picked up' : on('file') ? 'New file' : 'Empty'}
        fields={[
          { label: 'File', value: 'Client call, Tue', shown: on('file') },
          { label: 'Type', value: 'Transcript', shown: on('file') }
        ]}
        checksTitle='Before writing'
        checks={[
          { label: 'Not used before', state: on('fresh') ? 'ok' : 'wait' },
          { label: 'Enough to write up', state: on('enough') ? 'ok' : 'wait' }
        ]}
      />
      <RecordCard
        target='draft'
        mark={<ToolMark tool='zapier' size={18} />}
        title='Meeting notes'
        status={on('draft') ? 'Draft' : 'Waiting'}
        fields={[
          { label: 'Decision', value: 'Launch in May', shown: on('draft') },
          { label: 'Action', value: 'Send new dates', shown: on('draft') },
          { label: 'Owner', value: 'Jeson', shown: on('draft') },
          { label: 'Due', value: 'Not set', shown: on('draft'), target: 'not-set' }
        ]}
      />
      <RecordCard
        target='approval'
        mark={<ToolMark tool='zapier' size={18} />}
        title='Approval page'
        status={on('edited') ? 'Approved' : on('asked') ? 'Waiting' : 'Not sent'}
        tone={on('edited') ? 'ok' : 'neutral'}
        fields={[
          { label: 'Action', value: 'Send new dates', shown: on('asked') },
          { label: 'Due', value: on('edited') ? 'Friday' : 'Not set', shown: on('asked') }
        ]}
        checksTitle='Samantha'
        checks={[
          { label: 'Read and edited', state: on('edited') ? 'ok' : 'wait' },
          { label: 'Approved', state: on('edited') ? 'ok' : 'wait' }
        ]}
      />
      <RecordCard
        target='shared'
        mark={<LetterMark letter='C' color='#7B68EE' />}
        title='Saved and shared'
        status={on('tasks') ? 'Done' : on('doc') ? 'Saving' : 'Waiting'}
        tone={on('tasks') ? 'ok' : 'neutral'}
        fields={[
          { label: 'Google Doc', value: 'Meeting notes', shown: on('doc') },
          { label: 'Slack', value: 'Summary posted', shown: on('slack') },
          { label: 'ClickUp', value: 'Send new dates', shown: on('tasks') }
        ]}
      />
    </>
  ),
  cta: 'See how it works below'
})

export function MeetingNotesFilm() {
  return <FilmStage def={FILM} />
}
