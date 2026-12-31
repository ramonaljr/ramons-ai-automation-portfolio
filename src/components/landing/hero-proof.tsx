import Link from 'next/link'

import { DISPLAY_FONT } from '@/components/landing/tokens'
import { RUN_LOGS } from '@/lib/run-logs'

const PROJECT = 'solar-lead-scoring-follow-up'

/**
 * The hero's one piece of evidence: a time measured in a recorded run, not a
 * promise. It is read from the run log, so the two cannot disagree. The run
 * was a test for a sample client, and the line says so.
 */
export function HeroProof() {
  const seconds = Math.round(RUN_LOGS[PROJECT].steps.at(-1)?.t ?? 0)

  return (
    <p className='flex items-center gap-x-3.5'>
      <span
        className='text-ink text-[2.125rem] leading-none font-light tracking-[-0.03em] whitespace-nowrap'
        style={{ fontFamily: DISPLAY_FONT }}
      >
        {seconds} sec
      </span>
      <span className='text-fine text-ink-2 leading-snug'>
        from new enquiry to personal reply, in a test run.{' '}
        <Link
          href={`/case-study/${PROJECT}`}
          className='text-ink decoration-ink/30 hover:decoration-ink whitespace-nowrap underline underline-offset-4 sm:table'
        >
          See how it works
        </Link>
      </span>
    </p>
  )
}
