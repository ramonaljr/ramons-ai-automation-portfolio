'use client'

// Third-party Imports
import { useEffect, useState } from 'react'

// Component Imports
import { ArrowIcon } from '@/components/landing/motion'
import { useCallBrief } from '@/components/landing/call-brief-context'

// Data Imports
import { buildCalendlyPrefillUrl, formatCallBriefShortNote } from '@/lib/call-brief'
import { PROFILE } from '@/lib/portfolio'

const CALENDLY_ORIGIN = 'https://calendly.com'

/** Calendly's first paint, before it reports its real height. */
const INITIAL_HEIGHT = 700

/**
 * While it loads, Calendly reports its spinner page (26px, then 2px) before
 * the real height (880px for the calendar). Shrinking to those left the frame
 * too short for Calendly to finish drawing, so it never sent the real one.
 * Anything under this is the loader, not a step.
 */
const MIN_STEP_HEIGHT = 400

/**
 * Calendly's own iframe, without its widget.js. The script only builds this
 * same URL and listens for the same messages, and a hand-built iframe keeps a
 * third-party script off the page and survives client-side navigation, which
 * widget.js (it scans the DOM once, on load) does not.
 *
 * Colours are the site's terracotta and ink on the white card (the site is
 * light-only). Calendly applies them only on a paid plan and ignores them on
 * Free, so they are ready for an upgrade rather than live today. Calendly's
 * own avatar is hidden because the card header already shows it.
 */
export function CalendlyEmbed() {
  const brief = useCallBrief()

  // Needs the page's own host, so it is built after mount, not on the server.
  const [host, setHost] = useState<string | null>(null)

  /**
   * The frame follows the height Calendly reports at every step (calendar,
   * then the intake form, then the confirmation), so the page has one
   * scrollbar instead of a short window scrolling inside it.
   */
  const [height, setHeight] = useState(INITIAL_HEIGHT)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHost(window.location.host)

    const onMessage = (e: MessageEvent) => {
      if (e.origin !== CALENDLY_ORIGIN || e.data?.event !== 'calendly.page_height') return

      const px = Number.parseInt(e.data.payload?.height, 10)

      if (px >= MIN_STEP_HEIGHT) setHeight(px)
    }

    window.addEventListener('message', onMessage)

    return () => window.removeEventListener('message', onMessage)
  }, [])

  const src = host ? buildCalendlyPrefillUrl(PROFILE.calendly, host, brief) : null
  const briefNote = formatCallBriefShortNote(brief, 380)

  const fallbackHref = briefNote
    ? `${PROFILE.calendly}?${new URLSearchParams({ a1: briefNote }).toString()}`
    : PROFILE.calendly

  return (
    <div>
      <div className='calendly-frame' style={{ height }}>
        {src && <iframe src={src} title={`Book a call with ${PROFILE.shortName} on Calendly`} loading='lazy' />}
      </div>

      {/* Always there, not only on failure: an ad blocker or a strict privacy
          setting can blank the frame without telling the page. */}
      <p className='calendly-fallback'>
        Calendar not showing?{' '}
        <a href={fallbackHref} target='_blank' rel='noopener noreferrer'>
          Open it on Calendly
          <ArrowIcon />
        </a>
      </p>
    </div>
  )
}
