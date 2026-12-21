'use client'

import { useEffect, type RefObject } from 'react'

import { MOTION_OK } from '@/components/landing/gsap'

const FOOTER_REVEAL = `(min-width: 1024px) and ${MOTION_OK}`

type RevealMode = 'sticky' | 'parallax'

/**
 * Footer parallax reveal (Details.so section-transition-01 `reveal` mode):
 * - When SiteFooter fits inside the viewport, it sits sticky underneath
 *   `.blossom-story-root` and slides upward as the page clears it.
 * - When the viewport is shorter than SiteFooter, it falls back to a smooth
 *   upward parallax reveal in normal flow so no footer links are ever clipped.
 *
 * Deliberately not ScrollTrigger. That read the scroll position in every
 * scrolled frame, after the page's other scroll-linked styles had been
 * written, which made the browser restyle the whole page a second time each
 * frame: about a third of all the work of scrolling, spent on an effect only
 * the last screen shows. Here the page is measured when its size changes, the
 * scroll event compares two numbers, and nothing is written until the footer
 * is actually arriving.
 */
export function FooterReveal({
  coverRef,
  footerRef
}: {
  coverRef: RefObject<HTMLDivElement | null>
  footerRef: RefObject<HTMLDivElement | null>
}) {
  useEffect(() => {
    const cover = coverRef.current
    const footer = footerRef.current
    const inner = footer?.querySelector<HTMLElement>('[data-footer-reveal-inner]')
    const scrim = footer?.querySelector<HTMLElement>('[data-footer-reveal-scrim]')

    if (!cover || !footer || !inner) return

    const query = window.matchMedia(FOOTER_REVEAL)

    let mode: RevealMode | null = null
    let height = 0
    let screen = 0
    let maxScroll = 0
    let drawn = -1

    const draw = () => {
      if (!mode) return

      // How much of the footer has been uncovered, 0 to 1.
      const uncovered = height - (maxScroll - window.scrollY)
      const progress = Math.min(1, Math.max(0, uncovered / (mode === 'sticky' ? height : screen)))

      if (progress === drawn) return

      drawn = progress

      const from = mode === 'sticky' ? Math.min(200, height * 0.25) : -Math.min(200, screen * 0.24)

      inner.style.transform = progress === 1 ? '' : `translate3d(0, ${(from * (1 - progress)).toFixed(2)}px, 0)`
      if (scrim) scrim.style.opacity = `${((mode === 'sticky' ? 0.48 : 0.45) * (1 - progress)).toFixed(3)}`
    }

    const clear = () => {
      mode = null
      drawn = -1
      footer.removeAttribute('data-reveal-ready')
      inner.style.transform = ''
      if (scrim) scrim.style.opacity = ''
    }

    const measure = () => {
      if (!query.matches) {
        if (mode) clear()

        return
      }

      height = footer.offsetHeight
      screen = window.innerHeight

      if (height <= 0) return

      const next: RevealMode = height <= screen ? 'sticky' : 'parallax'

      if (next !== mode) {
        mode = next
        footer.setAttribute('data-reveal-ready', next)
        height = footer.offsetHeight
      }

      maxScroll = document.documentElement.scrollHeight - screen
      drawn = -1
      draw()
    }

    // Fires once on observe, so this is the first measurement too.
    const observer = new ResizeObserver(measure)

    observer.observe(cover)
    observer.observe(footer)
    query.addEventListener('change', measure)
    window.addEventListener('resize', measure, { passive: true })
    window.addEventListener('scroll', draw, { passive: true })

    return () => {
      observer.disconnect()
      query.removeEventListener('change', measure)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', draw)
      clear()
    }
  }, [coverRef, footerRef])

  return null
}
