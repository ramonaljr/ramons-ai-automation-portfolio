'use client'

import { RecordCard, SlackCard } from '@/components/landing/film/app-cards'
import { FilmStage } from '@/components/landing/film/film-stage'
import { LINES } from '@/components/landing/film/films/ai-proposal-builder-lines'
import { filmOf } from '@/components/landing/film/films/two-worlds'
import { ToolMark } from '@/components/landing/scenes/tool-mark'

/**
 * Film 16, AI Proposal Builder, in two worlds: Carlos builds gardens for
 * Fallowmere and explains; Samantha is waiting for a price, and asks. One site
 * visit's notes drive the tour. The marker lands on the price list check and on
 * the owner's yes. Facts come only from the case study's .mdx and the map's
 * lanes; the garden and its prices are the build's own test data.
 */
const FILM = filmOf({
  slug: 'ai-proposal-builder',
  title: 'AI Proposal Builder',
  lines: LINES,
  guide: 'carlos',
  guest: 'samantha',
  desk: {
    clock: 'Wednesday · 8:45 PM',
    card: 'Proposals to write',
    sub: 'Tonight',
    rows: [
      { title: 'Back garden', note: 'Rough notes only', at: '3 days' },
      { title: 'Patio, stone', note: 'Prices by hand', at: '4 days' },
      { title: 'Front path', note: 'Chose another company', at: '6 days', wrong: true },
      { title: 'Fire pit', note: 'Size missing', at: '1 day' }
    ],
    label: 'FALLOWMERE',
    folder: 'SITE NOTES'
  },
  before: 'Every site visit ends in rough notes and an evening of paperwork.',
  chips: ['Before', 'The notes', 'Through the build', 'If nobody answers', 'The result'],
  arrives: ['notes'],
  build: [
    {
      say: 3,
      lane: 'Notes come in',
      steps: ['Proposal Form', 'Add To Proposal Log', 'Already Working On It?'],
      card: 'notes',
      show: ['fresh']
    },
    { say: 4, lane: 'Write and price it', steps: ['Read The Notes', 'Pick The Items'], card: 'options', show: ['items'] },
    { say: 5 },
    { say: 6, show: ['priced'], mark: { shape: 'loop', on: 'options-checks' } },
    { say: 7, show: ['totals'] },
    { say: 8 },
    { say: 9, card: 'notes', show: ['gap'] },
    { say: 10, lane: 'Write and price it', steps: ['Fill In The Proposal'] },
    {
      say: 11,
      lane: 'The owner approves',
      steps: ['Totals And Check First List'],
      card: 'slack',
      show: ['asked']
    },
    { say: 12, show: ['approved'], mark: { shape: 'under', on: 'yes' } },
    { say: 13, lane: 'Check and draft email', steps: ['Add Up The Totals Again'], card: 'email', show: ['again'] },
    { say: 14, show: ['draft'] },
    { say: 15 },
    { say: 16 }
  ],
  others: [
    { say: 17 },
    { say: 18, lane: 'The owner approves', steps: ['Remind After 2 Days'] },
    { say: 19, lane: 'If something breaks', steps: ['When A Step Fails', 'Send Slack Alert'] }
  ],
  cards: on => (
    <>
      <RecordCard
        target='notes'
        mark={<ToolMark tool='n8n' size={18} />}
        title='Visit notes'
        status={on('fresh') ? 'Started' : on('notes') ? 'New' : 'Empty'}
        fields={[
          { label: 'Client', value: 'Samantha', shown: on('notes') },
          { label: 'Project', value: 'Back garden', shown: on('notes') },
          { label: 'Patio', value: '320 sq ft, stone', shown: on('notes') }
        ]}
        checksTitle='Checks'
        checks={[
          { label: 'Not started before', state: on('fresh') ? 'ok' : 'wait' },
          { label: 'Wall height: ask client', state: on('gap') ? 'flag' : 'wait' }
        ]}
      />
      <RecordCard
        target='options'
        mark={<ToolMark tool='googlesheets' size={18} />}
        title='Three options'
        status={on('totals') ? 'Added up' : on('items') ? 'Items picked' : 'Waiting'}
        fields={[
          { label: 'Essential', value: '$15,928', shown: on('totals') },
          { label: 'Recommended', value: '$21,728', shown: on('totals') },
          { label: 'Complete', value: '$23,578', shown: on('totals') }
        ]}
        checksTitle='Prices'
        checks={[
          { label: 'Items from the notes', state: on('items') ? 'ok' : 'wait' },
          { label: 'From the price list', state: on('priced') ? 'ok' : 'wait' }
        ]}
      />
      <SlackCard
        channel='Carlos'
        posts={[
          {
            who: 'Proposal ready',
            text: 'Back garden, 3 options. Check first: wall height.',
            shown: on('asked'),
            buttons: [{ label: 'Open the proposal', tone: 'go', pressed: on('approved') }],
            reply: 'Approved',
            replied: on('approved'),
            target: 'yes'
          }
        ]}
      />
      <RecordCard
        target='email'
        mark={<ToolMark tool='gmail' size={18} />}
        title='Gmail draft'
        status={on('draft') ? 'Not sent yet' : 'Waiting'}
        fields={[
          { label: 'To', value: 'Samantha', shown: on('draft') },
          { label: 'Attached', value: 'Proposal.pdf', shown: on('draft') }
        ]}
        checksTitle='Before the email'
        checks={[
          { label: 'Totals still match', state: on('again') ? 'ok' : 'wait' },
          { label: 'Owner approved', state: on('again') ? 'ok' : 'wait' }
        ]}
      />
    </>
  ),
  cta: 'See how it works below'
})

export function ProposalBuilderFilm() {
  return <FilmStage def={FILM} />
}
