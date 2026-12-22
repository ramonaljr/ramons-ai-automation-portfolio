import type { Line } from '../talk'

/**
 * What Myk and Leo say in film 15, in order. Myk owns the restaurant and
 * explains; Leo ate there, and asks. The review is Leo's. Every fact is from
 * src/content/case-studies/ai-review-replies.mdx.
 */

/** The case study's impactHighlight, word for word. */
export const IMPACT = 'No review is forgotten, and serious problems reach the owner fast.'

export const LINES: readonly Line[] = [
  // Before
  { who: 'leo', text: 'I left you a review last week.', mood: 'puzzled' },
  { who: 'myk', text: 'Sorry. I answer them when I remember.', mood: 'puzzled', hears: 'puzzled' },

  // The review
  { who: 'myk', text: 'Now every new review gets a drafted reply.', mood: 'happy' },

  // Through the build
  { who: 'myk', text: 'New reviews are picked up every hour.' },
  { who: 'myk', text: 'Ones that already have a reply are left out.' },
  { who: 'myk', text: 'AI notes the tone, topic and how serious.' },
  { who: 'leo', text: 'I wrote mine in Spanish.' },
  { who: 'myk', text: 'So the reply is drafted in Spanish too.', hears: 'happy' },
  { who: 'leo', text: 'Could it promise me a free meal?', mood: 'puzzled' },
  { who: 'myk', text: 'No. Fixed rules take out any promise.' },
  { who: 'myk', text: 'Good reviews come as a normal Slack message.' },
  { who: 'myk', text: 'Low stars or safety problems come as urgent.' },
  { who: 'myk', text: 'I edit the reply, then approve or skip.' },
  { who: 'leo', text: 'What if I change my review?', mood: 'puzzled' },
  { who: 'myk', text: 'It looks again. Changed? Nothing is posted.', hears: 'happy' },
  { who: 'myk', text: 'Still the same? The reply is saved.', mood: 'happy' },

  // The other path
  { who: 'leo', text: 'And if you are too busy?', mood: 'puzzled' },
  { who: 'myk', text: 'After 24 hours, an urgent review asks again.', hears: 'happy' },
  { who: 'myk', text: 'If a step fails, Slack says which and why.' },

  // The result
  { who: 'myk', text: IMPACT, mood: 'happy', hears: 'happy' },
  { who: 'leo', text: 'See how it works below.', mood: 'happy', pose: 'down' }
]
