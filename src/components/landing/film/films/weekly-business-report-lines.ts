import type { Line } from '../talk'

/**
 * What Dennice and Carlos say in film 14, in order. Dennice runs the office
 * and explains; Carlos owns the company, and asks. Every fact is from
 * src/content/case-studies/weekly-business-report.mdx.
 */

/** The case study's impactHighlight, word for word. */
export const IMPACT = 'One clear report to start the week, with nothing to put together by hand.'

export const LINES: readonly Line[] = [
  // Before
  { who: 'carlos', text: 'How did we do last week?', mood: 'puzzled' },
  { who: 'dennice', text: 'Give me the morning. It’s in four places.', mood: 'puzzled', hears: 'puzzled' },

  // Monday
  { who: 'dennice', text: 'Now the report starts itself, Monday at 8 AM.', mood: 'happy' },

  // Through the build
  { who: 'dennice', text: 'It checks the log. Each week is reported once.' },
  { who: 'dennice', text: 'Enquiries, jobs won and open quotes: from HubSpot.' },
  { who: 'dennice', text: 'Finished jobs and ad results come from sheets.' },
  { who: 'carlos', text: 'Does AI do the math?', mood: 'puzzled' },
  { who: 'dennice', text: 'No. Fixed rules do. AI only writes.', hears: 'happy' },
  { who: 'dennice', text: 'It writes wins, problems and 3 next steps.' },
  { who: 'dennice', text: 'Its numbers are checked against the data.' },
  { who: 'carlos', text: 'What about quotes we forgot?', mood: 'puzzled' },
  { who: 'dennice', text: 'Big quotes with no contact are pointed out.', hears: 'happy' },
  { who: 'dennice', text: 'You get a Slack button that opens it.' },
  { who: 'carlos', text: 'Can I change it first?', mood: 'puzzled' },
  { who: 'dennice', text: 'Yes. Edit it, then approve or decline.', hears: 'happy' },
  { who: 'dennice', text: 'Approved, it reaches the team: Slack and email.' },

  // The other path
  { who: 'carlos', text: 'And if I forget to answer?', mood: 'puzzled' },
  { who: 'dennice', text: 'After 2 days, it is not sent.', hears: 'happy' },
  { who: 'dennice', text: 'If a step fails, Slack says which and why.' },

  // The result
  { who: 'dennice', text: IMPACT, mood: 'happy', hears: 'happy' },
  { who: 'carlos', text: 'See how it works below.', mood: 'happy', pose: 'down' }
]
