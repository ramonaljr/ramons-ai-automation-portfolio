import type { Line } from '../talk'

/**
 * What Carlos and Samantha say in film 16, in order. Carlos builds gardens
 * and explains; Samantha is waiting for a price, and asks. Every fact is from
 * src/content/case-studies/ai-proposal-builder.mdx.
 */

/** The case study's impactHighlight, word for word. */
export const IMPACT = 'A finished proposal about a minute after the notes go in.'

export const LINES: readonly Line[] = [
  // Before
  { who: 'samantha', text: 'Is my garden price ready yet?', mood: 'puzzled' },
  { who: 'carlos', text: 'Not yet. I write proposals in the evening.', mood: 'puzzled', hears: 'puzzled' },

  // The notes
  { who: 'carlos', text: 'Now I paste my visit notes in a form.', mood: 'happy' },

  // Through the build
  { who: 'carlos', text: 'An open project is never started twice.' },
  { who: 'carlos', text: 'AI reads the notes and picks the items.' },
  { who: 'samantha', text: 'Does AI make up the prices?', mood: 'puzzled' },
  { who: 'carlos', text: 'Never. Every price comes from our price list.', hears: 'happy' },
  { who: 'carlos', text: 'Fixed rules add up three options.' },
  { who: 'samantha', text: 'What if a size is missing?', mood: 'puzzled' },
  { who: 'carlos', text: 'It becomes a question for you, not a guess.', hears: 'happy' },
  { who: 'carlos', text: 'The finished proposal waits in Google Docs.' },
  { who: 'carlos', text: 'Slack shows me the totals and a checklist.' },
  { who: 'carlos', text: 'I can change anything, then approve it.' },
  { who: 'carlos', text: 'The totals are added up once more.' },
  { who: 'carlos', text: 'Then the PDF goes in a Gmail draft.' },
  { who: 'samantha', text: 'Who sends it?', mood: 'puzzled' },
  { who: 'carlos', text: 'I do. A person always presses Send.', mood: 'happy', hears: 'happy' },

  // The other path
  { who: 'samantha', text: 'And if you forget to approve?', mood: 'puzzled' },
  { who: 'carlos', text: 'I get a reminder after 2 days.', hears: 'happy' },
  { who: 'carlos', text: 'If a step fails, Slack says which and why.' },

  // The result
  { who: 'carlos', text: IMPACT, mood: 'happy', hears: 'happy' },
  { who: 'samantha', text: 'See how it works below.', mood: 'happy', pose: 'down' }
]
