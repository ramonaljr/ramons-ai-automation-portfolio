'use client'

import { RecordCard } from '@/components/landing/film/app-cards'
import { FilmStage } from '@/components/landing/film/film-stage'
import { LINES } from '@/components/landing/film/films/ai-content-repurposing-lines'
import { LetterMark, filmOf } from '@/components/landing/film/films/two-worlds'
import { ToolMark } from '@/components/landing/scenes/tool-mark'

/**
 * Film 12, AI Content Repurposing, in two worlds: Isa writes for Larkmoor HR
 * and explains; Leo asks. One article's link drives the tour. The marker lands
 * on the facts-only check and on the approval. Facts come only from the case
 * study's .mdx and the map's lanes; the titles, posts and dates are
 * illustration.
 */
const FILM = filmOf({
  slug: 'ai-content-repurposing',
  title: 'AI Content Repurposing',
  lines: LINES,
  guide: 'isa',
  guest: 'leo',
  desk: {
    clock: 'Thursday · 4:20 PM',
    card: 'To share',
    sub: 'Not done',
    rows: [
      { title: 'LinkedIn post', note: 'Not written yet', at: 'Mon' },
      { title: 'Facebook post', note: 'Not written yet', at: 'Tue' },
      { title: 'X thread', note: 'Forgotten last time', at: 'Wed', wrong: true },
      { title: 'Newsletter', note: 'No time this week', at: 'Fri' }
    ],
    label: 'LARKMOOR HR',
    folder: 'ARTICLES'
  },
  before: 'A good article is shared once, and the other channels never get it.',
  chips: ['Before', 'The link', 'Through the build', 'If it breaks', 'The result'],
  arrives: ['link'],
  build: [
    { say: 3, lane: 'Find new content', steps: ['Every 15 Minutes', 'Find New Content'], card: 'content', show: ['found'] },
    { say: 4 },
    { say: 5, lane: 'Find new content', steps: ['Used Before? Skip It'], card: 'content', show: ['fresh'] },
    { say: 6, lane: 'Read it', steps: ['Open The Blog Post', 'Get The Text Ready'] },
    { say: 7, lane: 'Read it', steps: ['Enough To Write From?'], card: 'content', show: ['enough'] },
    {
      say: 8,
      lane: 'Write 4 drafts',
      steps: ['LinkedIn And Facebook Posts', 'X Thread And Newsletter'],
      card: 'drafts',
      show: ['drafts']
    },
    { say: 9 },
    { say: 10, show: ['facts'], mark: { shape: 'loop', on: 'drafts-checks' } },
    { say: 11, lane: 'Write 4 drafts', steps: ['Save For Approval'], card: 'approval', show: ['waiting'] },
    { say: 12 },
    { say: 13, show: ['approved'], mark: { shape: 'under', on: 'first-yes' } },
    {
      say: 14,
      lane: 'Approved by a person',
      steps: ['Find Approved Drafts', 'Lock The Row First', 'Save In Buffer'],
      card: 'out',
      show: ['buffer']
    },
    { say: 15, show: ['gmail'] }
  ],
  others: [
    { say: 16, lane: 'If something breaks', steps: ['When A Step Fails'] },
    { say: 17, lane: 'If something breaks', steps: ['Send Slack Alert'] },
    { say: 18, card: 'drafts' }
  ],
  cards: on => {
    const status = on('approved') ? 'Approved' : 'Waiting'

    return (
      <>
        <RecordCard
          target='content'
          mark={<ToolMark tool='googlesheets' size={18} />}
          title='New content'
          status={on('drafts') ? 'Done' : on('found') ? 'Working on it' : on('link') ? 'New' : 'Empty'}
          fields={[
            { label: 'Article', value: 'Hiring your first person', shown: on('link') },
            { label: 'Type', value: 'Blog post', shown: on('found') }
          ]}
          checksTitle='Before writing'
          checks={[
            { label: 'Not used before', state: on('fresh') ? 'ok' : 'wait' },
            { label: 'Enough to write from', state: on('enough') ? 'ok' : 'wait' }
          ]}
        />
        <RecordCard
          target='drafts'
          mark={<ToolMark tool='openai' size={18} />}
          title='Four drafts'
          status={on('drafts') ? 'Written' : 'Waiting'}
          fields={[
            { label: 'LinkedIn', value: '3 first-hire mistakes', shown: on('drafts') },
            { label: 'Facebook', value: 'Hiring soon? Read this', shown: on('drafts') },
            { label: 'X thread', value: '5 short posts', shown: on('drafts') },
            { label: 'Newsletter', value: 'This week: your first hire', shown: on('drafts') }
          ]}
          checksTitle='Only from the source'
          checks={[
            { label: 'Facts from the article', state: on('facts') ? 'ok' : 'wait' },
            { label: 'All four are there', state: on('facts') ? 'ok' : 'wait' }
          ]}
        />
        <RecordCard
          target='approval'
          mark={<ToolMark tool='googlesheets' size={18} />}
          title='Drafts to approve'
          status={on('approved') ? 'Approved' : on('waiting') ? 'Waiting' : 'Empty'}
          tone={on('approved') ? 'ok' : 'neutral'}
          fields={[
            { label: 'LinkedIn', value: status, shown: on('waiting'), target: 'first-yes' },
            { label: 'Facebook', value: status, shown: on('waiting') },
            { label: 'X thread', value: status, shown: on('waiting') },
            { label: 'Newsletter', value: status, shown: on('waiting') }
          ]}
        />
        <RecordCard
          target='out'
          mark={<LetterMark letter='B' color='#231F20' />}
          title='Ready to go'
          status={on('gmail') ? '4 saved' : on('buffer') ? '3 saved' : 'Waiting'}
          fields={[
            { label: 'LinkedIn', value: 'Buffer · Mon', shown: on('buffer') },
            { label: 'Facebook', value: 'Buffer · Tue', shown: on('buffer') },
            { label: 'X thread', value: 'Buffer · Wed', shown: on('buffer') },
            { label: 'Newsletter', value: 'Gmail draft', shown: on('gmail') }
          ]}
        />
      </>
    )
  },
  cta: 'See how it works below'
})

export function ContentRepurposingFilm() {
  return <FilmStage def={FILM} />
}
