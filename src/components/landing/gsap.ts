import gsap from 'gsap'
import { SplitText } from 'gsap/SplitText'
import { useGSAP } from '@gsap/react'

/**
 * GSAP owns the landing page's focal moments — the hero entrance and the
 * section headings — where text has to arrive line by line from behind its own
 * edge. Ordinary content keeps the CSS `rise`/`sweep` in motion.tsx, which is
 * cheaper and already tuned; the pinned story and the work cards stay on
 * motion/react.
 *
 * ScrollTrigger is left out on purpose: its per-frame scroll reads forced a
 * second restyle of the whole page while scrolling (see footer-reveal.tsx).
 * Scroll-linked work uses motion's `useScroll` or an IntersectionObserver.
 *
 * Plugins register once, here, so every component imports from this module
 * rather than registering inside a render.
 */
gsap.registerPlugin(useGSAP, SplitText)

/**
 * Every GSAP entrance runs inside `gsap.matchMedia()` on this query, so
 * reduced-motion readers never create the tweens at all, and toggling the
 * preference mid-session reverts them.
 */
export const MOTION_OK = '(prefers-reduced-motion: no-preference)'

/**
 * Split lines start this far below their mask.
 *
 * Not 100: masks reach past the line so descenders survive tight display
 * leading (see `.split-line-mask` in globals.css), and at 100% a line's
 * ascenders still peek over the bottom of that reach before it moves.
 */
export const LINE_DROP = 130

export { gsap, SplitText, useGSAP }
