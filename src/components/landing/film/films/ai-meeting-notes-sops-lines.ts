import type { Line } from '../talk'

/**
 * What Samantha and Jeson say in film 13, in order. Samantha runs the client
 * calls and explains; Jeson does the work, and asks. Every fact is from
 * src/content/case-studies/ai-meeting-notes-sops.mdx.
 */

/** The case study's impactHighlight, word for word. */
export const IMPACT = 'Every call ends with clear notes and tasks in the right place.'

export const LINES: readonly Line[] = [
  // Before
  { who: 'jeson', text: 'Who said they would send the new dates?', mood: 'puzzled' },
  { who: 'samantha', text: 'Nobody wrote it down. Check the recording?', mood: 'puzzled', hears: 'puzzled' },

  // The transcript
  { who: 'samantha', text: 'Now I drop the transcript in a folder.', mood: 'happy' },

  // Through the build
  { who: 'samantha', text: 'A file that was used before is skipped.' },
  { who: 'samantha', text: 'AI writes the summary, decisions and action items.' },
  { who: 'jeson', text: 'What if nobody agreed on a date?', mood: 'puzzled' },
  { who: 'samantha', text: 'It says Not set. It never guesses.', hears: 'happy' },
  { who: 'jeson', text: 'And if the file has almost nothing?', mood: 'puzzled' },
  { who: 'samantha', text: 'Then the team gets a Slack note instead.', hears: 'happy' },
  { who: 'samantha', text: 'An approval page shows me the draft.' },
  { who: 'jeson', text: 'Can you fix it there?', mood: 'puzzled' },
  { who: 'samantha', text: 'Yes. My edits are what gets saved.', mood: 'happy', hears: 'happy' },
  { who: 'samantha', text: 'Once approved, it becomes a Google Doc.' },
  { who: 'samantha', text: 'The summary is posted in Slack.' },
  { who: 'samantha', text: 'Each action becomes its own ClickUp task.' },

  // The other path
  { who: 'jeson', text: 'Can it write down how we do things?', mood: 'puzzled' },
  { who: 'samantha', text: 'Yes. Explain a job, get a step-by-step guide.', hears: 'happy' },
  { who: 'samantha', text: 'If a step fails, Slack tells the team.' },

  // The result
  { who: 'samantha', text: IMPACT, mood: 'happy', hears: 'happy' },
  { who: 'jeson', text: 'See how it works below.', mood: 'happy', pose: 'down' }
]
