import type { Line } from '../talk'

/**
 * What Isa and Leo say in film 12, in order. Isa writes for the team and
 * explains; Leo runs it, and asks. Every fact is from
 * src/content/case-studies/ai-content-repurposing.mdx.
 */

/** The case study's impactHighlight, word for word. */
export const IMPACT = 'One article becomes four drafts, ready for a person to check.'

export const LINES: readonly Line[] = [
  // Before
  { who: 'leo', text: 'Did we ever share that great article?', mood: 'puzzled' },
  { who: 'isa', text: 'Once. Then nobody had time for the rest.', mood: 'puzzled', hears: 'puzzled' },

  // The link
  { who: 'isa', text: 'Now I just paste the link in a sheet.', mood: 'happy' },

  // Through the build
  { who: 'isa', text: 'Every 15 minutes, new links are picked up.' },
  { who: 'leo', text: 'What if we used that link before?', mood: 'puzzled' },
  { who: 'isa', text: 'It’s skipped, even if it’s written differently.', hears: 'happy' },
  { who: 'isa', text: 'The page opens, and only the article is kept.' },
  { who: 'isa', text: 'Too little to write from? The row is flagged.' },
  { who: 'isa', text: 'AI writes four drafts, one for each channel.' },
  { who: 'leo', text: 'Does it make things up?', mood: 'puzzled' },
  { who: 'isa', text: 'It may only use facts from the source.', hears: 'happy' },
  { who: 'isa', text: 'All four wait in the sheet for approval.' },
  { who: 'leo', text: 'Can I still change the words?', mood: 'puzzled' },
  { who: 'isa', text: 'Yes. Edit it, then set it to Approved.', mood: 'happy', hears: 'happy' },
  { who: 'isa', text: 'Approved posts go to Buffer with their date.' },
  { who: 'isa', text: 'The newsletter becomes a Gmail draft.' },

  // The other path
  { who: 'leo', text: 'And if a step fails?', mood: 'puzzled' },
  { who: 'isa', text: 'Slack names the step and the reason.' },
  { who: 'isa', text: 'If the main AI is busy, another takes over.', hears: 'happy' },

  // The result
  { who: 'isa', text: IMPACT, mood: 'happy', hears: 'happy' },
  { who: 'leo', text: 'See how it works below.', mood: 'happy', pose: 'down' }
]
