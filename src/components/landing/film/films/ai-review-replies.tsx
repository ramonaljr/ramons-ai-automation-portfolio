'use client'

import { RecordCard, SlackCard } from '@/components/landing/film/app-cards'
import { FilmStage } from '@/components/landing/film/film-stage'
import { LINES } from '@/components/landing/film/films/ai-review-replies-lines'
import { filmOf } from '@/components/landing/film/films/two-worlds'
import { ToolMark } from '@/components/landing/scenes/tool-mark'

/**
 * Film 15, AI Review Replies, in two worlds: Myk owns Tarn & Thistle and
 * explains; Leo ate there, and asks. Leo's two-star review, in Spanish, drives
 * the tour. The marker lands on the promise taken out and on the owner's yes.
 * Facts come only from the case study's .mdx and the map's lanes; the review
 * and the reply are illustration.
 */
const FILM = filmOf({
  slug: 'ai-review-replies',
  title: 'AI Review Replies',
  lines: LINES,
  guide: 'myk',
  guest: 'leo',
  desk: {
    clock: 'Friday · 11:15 PM',
    card: 'Reviews',
    sub: 'No replies',
    rows: [
      { title: '5 stars', note: 'Loved the pie', at: '3 days' },
      { title: '4 stars', note: 'Lovely evening', at: '5 days' },
      { title: '2 stars', note: 'Cold soup, no answer', at: '7 days', wrong: true },
      { title: '5 stars', note: 'Best table in town', at: '9 days' }
    ],
    label: 'TARN & THISTLE',
    folder: 'REVIEWS'
  },
  before: 'Reviews are answered when someone remembers, and bad ones wait longest.',
  chips: ['Before', 'The review', 'Through the build', 'If nobody answers', 'The result'],
  arrives: ['review'],
  build: [
    { say: 3, lane: 'Find new reviews', steps: ['Every Hour', 'Get The Reviews'] },
    {
      say: 4,
      lane: 'Find new reviews',
      steps: ['Leave Out Finished Ones', 'Start One Reply Each'],
      card: 'review',
      show: ['fresh']
    },
    { say: 5, lane: 'Read and draft', steps: ['Note Tone And Topic'], card: 'review', show: ['read'] },
    { say: 6 },
    { say: 7, lane: 'Read and draft', steps: ['Draft In Their Language'], card: 'draft', show: ['draft'] },
    { say: 8 },
    { say: 9, show: ['clean'], mark: { shape: 'loop', on: 'draft-checks' } },
    { say: 10, lane: 'The owner decides', steps: ['Low Stars Or Serious?', 'Normal Or Urgent Message'] },
    { say: 11, card: 'slack', show: ['asked'] },
    { say: 12, show: ['approved'], mark: { shape: 'under', on: 'yes' } },
    { say: 13 },
    {
      say: 14,
      lane: 'Look again, then post',
      steps: ['Read The Review Again', 'Still OK To Post?'],
      card: 'posted',
      show: ['same']
    },
    { say: 15, show: ['posted'] }
  ],
  others: [
    { say: 16 },
    { say: 17, lane: 'The owner decides', steps: ['Remind After 24 Hours'] },
    { say: 18, lane: 'If something breaks', steps: ['When A Step Fails', 'Send Slack Alert'] }
  ],
  cards: on => (
    <>
      <RecordCard
        target='review'
        mark={<ToolMark tool='googlesheets' size={18} />}
        title='New review'
        status={on('read') ? 'Read' : on('review') ? '2 stars' : 'Waiting'}
        tone={on('read') ? 'warn' : 'neutral'}
        fields={[
          { label: 'Leo', value: 'La sopa estaba fría', shown: on('review') },
          { label: 'Language', value: 'Spanish', shown: on('read') },
          { label: 'Tone', value: 'Unhappy', shown: on('read') },
          { label: 'Topic', value: 'Cold food', shown: on('read') }
        ]}
        checksTitle='Before replying'
        checks={[{ label: 'No reply yet', state: on('fresh') ? 'ok' : 'wait' }]}
      />
      <RecordCard
        target='draft'
        mark={<ToolMark tool='openai' size={18} />}
        title='Drafted reply'
        status={on('clean') ? 'Checked' : on('draft') ? 'Written' : 'Waiting'}
        fields={[
          { label: 'Reply', value: 'Sentimos lo de la sopa', shown: on('draft') },
          { label: 'Language', value: 'Spanish', shown: on('draft') }
        ]}
        checksTitle='Promises taken out'
        checks={[
          { label: 'No refund', state: on('clean') ? 'ok' : 'wait' },
          { label: 'No discount', state: on('clean') ? 'ok' : 'wait' },
          { label: 'No free offer', state: on('clean') ? 'ok' : 'wait' }
        ]}
      />
      <SlackCard
        channel='Myk'
        posts={[
          {
            who: 'Urgent review',
            text: '2 stars from Leo. Likely problem: cold food.',
            shown: on('asked'),
            buttons: [{ label: 'Open the reply', tone: 'go', pressed: on('approved') }],
            reply: 'Edited and approved',
            replied: on('approved'),
            target: 'yes'
          }
        ]}
      />
      <RecordCard
        target='posted'
        mark={<ToolMark tool='googlesheets' size={18} />}
        title='Reply'
        status={on('posted') ? 'Saved' : 'Waiting'}
        tone={on('posted') ? 'ok' : 'neutral'}
        fields={[
          { label: 'To', value: 'Leo', shown: on('posted') },
          { label: 'Review log', value: 'Updated', shown: on('posted') },
          { label: 'Slack', value: 'Team told', shown: on('posted') }
        ]}
        checksTitle='Looked at again'
        checks={[
          { label: 'Review not changed', state: on('same') ? 'ok' : 'wait' },
          { label: 'No one else replied', state: on('same') ? 'ok' : 'wait' }
        ]}
      />
    </>
  ),
  cta: 'See how it works below'
})

export function ReviewRepliesFilm() {
  return <FilmStage def={FILM} />
}
