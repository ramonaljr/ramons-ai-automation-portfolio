'use client'

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'

import { AnimatePresence, motion, useScroll, useTransform } from 'motion/react'

import { EASE_ENTRANCE, HERO_HEADLINE_SIZE } from '@/components/landing/tokens'
import { PROFILE } from '@/lib/portfolio'
import { Cta, usePrefersReducedMotion } from '@/components/landing/motion'
import { HeroStatus } from '@/components/landing/hero-status'
import { gsap, LINE_DROP, MOTION_OK, SplitText, useGSAP } from '@/components/landing/gsap'

const DISPLAY_FONT = 'var(--font-editorial), Georgia, serif'

/**
 * Kept short on purpose. These set inside a clipped, absolutely-positioned
 * line, so a phrase that wraps loses its second line entirely — at 375px the
 * previous "capturing new leads." rendered as "capturing". Short phrases keep
 * the headline on one line down to 360px; `LONGEST_WORK` below is the
 * belt-and-braces guarantee for widths and fallback fonts we have not measured.
 */
const ROTATING_WORK = ['data entry.', 'chasing leads.', 'follow-ups.', 'reporting.']

/**
 * Reserves the line box in normal flow. The rotating word itself is absolutely
 * positioned so the outgoing and incoming words can cross-fade over each other,
 * which means it contributes no height — without this sizer the box falls back
 * to a fixed `min-height` that cannot know how the text actually wrapped.
 */
const LONGEST_WORK = ROTATING_WORK.reduce((a, b) => (b.length > a.length ? b : a))

/**
 * After the intro, the hero is released a beat before the tagline leaves for
 * it (the release costs a long frame, so the intro spends it while nothing is
 * moving). The entrance waits this long so the headline still rises as the
 * tagline travels and the glass comes into focus, not unseen behind it.
 * Tracks `RELEASE_LEAD` and the "done" beat in intro-animation.tsx.
 */
const HANDOVER_LEAD = 0.38

/** How long each word holds. The underline's draw runs on the same beat
 *  (`--beat` on `.hero-word-underline`), so the two cannot drift apart. */
const ROTATE_MS = 3200

/**
 * The desktop entrance, as one GSAP timeline rather than five CSS transitions
 * on staggered delays. Each block used to fade up as a slab; now the headline
 * rises line by line from behind its own edge, the rotating word follows its
 * line in, and the portrait wipes open while the copy settles. One timeline
 * means one place to read and retune the order.
 *
 * Phones never run it: below 768px the hero rises as a CSS animation from
 * first paint (see `.hero-reveal` in globals.css), because waiting for
 * JavaScript there cost most of the page's Largest Contentful Paint.
 */
const HERO_MOTION = `(min-width: 768px) and ${MOTION_OK}`

/**
 * Moves the portrait's reveal circle to the pointer. Written straight to the
 * style, like the work cards' spotlight, so following the mouse never
 * re-renders React. Touch has no hover to follow, so it is mouse and pen only.
 */
function trackReveal(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === 'touch') return

  const figure = event.currentTarget
  const box = figure.getBoundingClientRect()

  figure.style.setProperty('--mx', `${event.clientX - box.left}px`)
  figure.style.setProperty('--my', `${event.clientY - box.top}px`)
  figure.setAttribute('data-pointer', 'in')
  figure.setAttribute('data-hinted', 'true')
}

/**
 * `ready` lets the page gate the reveal on the intro animation finishing,
 * preserving the original choreography. Defaults to revealing on mount.
 */
export function HeroSection({ ready = true }: { ready?: boolean }) {
  const rootRef = useRef<HTMLElement>(null)
  const [wordIndex, setWordIndex] = useState(0)

  // The headline has arrived. Until then the first word holds and its
  // underline waits, so a first visit always lands on "data entry."
  const [landed, setLanded] = useState(false)
  const reduced = usePrefersReducedMotion()

  // First-viewport scroll depth for focal subject and foreground planes.
  // Copy stays strictly locked at 1x so legBetween handover and reading stay sharp.
  const { scrollY } = useScroll()
  const [viewport, setViewport] = useState({ height: 900, mobile: false })

  useEffect(() => {
    const sync = () => setViewport({ height: window.innerHeight, mobile: window.innerWidth < 1024 })

    sync()
    window.addEventListener('resize', sync, { passive: true })

    return () => window.removeEventListener('resize', sync)
  }, [])

  const subjectY = useTransform(scrollY, [0, viewport.height], [0, viewport.mobile ? 24 : 44])
  const subjectScale = useTransform(scrollY, [0, viewport.height], [1, viewport.mobile ? 1.02 : 1.04])
  const foregroundY = useTransform(scrollY, [0, viewport.height], [0, viewport.mobile ? -36 : -72])
  const foregroundScale = useTransform(scrollY, [0, viewport.height], [1.02, viewport.mobile ? 1.05 : 1.09])

  // Fine-pointer depth parallax shared via CSS custom properties on <html>
  // so HeroBackdrop, rays, portrait, and foreground planes move together with
  // zero React re-renders. Stops cleanly when settled or scrolled offscreen.
  useEffect(() => {
    const root = rootRef.current

    if (!root || reduced) return

    const fine = window.matchMedia('(hover: hover) and (pointer: fine)')

    if (!fine.matches) return

    const doc = document.documentElement
    let targetX = 0
    let targetY = 0
    let curX = 0
    let curY = 0
    let raf = 0
    let onScreen = true

    const write = () => {
      doc.style.setProperty('--hero-px', curX.toFixed(4))
      doc.style.setProperty('--hero-py', curY.toFixed(4))
    }

    const tick = () => {
      raf = 0
      curX += (targetX - curX) * 0.08
      curY += (targetY - curY) * 0.08

      if (Math.abs(targetX - curX) < 0.001 && Math.abs(targetY - curY) < 0.001) {
        curX = targetX
        curY = targetY
        write()

        return
      }

      write()
      raf = requestAnimationFrame(tick)
    }

    const kick = () => {
      if (!raf && onScreen) raf = requestAnimationFrame(tick)
    }

    const onMove = (event: globalThis.PointerEvent) => {
      if (event.pointerType === 'touch' || !onScreen) return

      const rect = root.getBoundingClientRect()

      if (rect.width <= 0 || rect.height <= 0) return

      targetX = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1))
      targetY = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1))
      kick()
    }

    const onLeave = () => {
      targetX = 0
      targetY = 0
      kick()
    }

    const io = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting

      if (!onScreen && raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    })

    io.observe(root)
    root.addEventListener('pointermove', onMove, { passive: true })
    root.addEventListener('pointerleave', onLeave, { passive: true })

    return () => {
      if (raf) cancelAnimationFrame(raf)
      io.disconnect()
      root.removeEventListener('pointermove', onMove)
      root.removeEventListener('pointerleave', onLeave)
      doc.style.removeProperty('--hero-px')
      doc.style.removeProperty('--hero-py')
    }
  }, [reduced])

  useGSAP(
    () => {
      if (!ready) return

      // No timeline to wait for (phones and reduced motion): the CSS reveal
      // is already under way, so the headline counts as landed.
      if (!window.matchMedia(HERO_MOTION).matches) setLanded(true)

      const mm = gsap.matchMedia()

      mm.add(HERO_MOTION, () => {
        const q = gsap.utils.selector(rootRef)
        const title = q('[data-hero="title"]')
        const copy = q('[data-hero="copy"]')

        // The intro carries its tagline here and draws the rule itself, so
        // on that path the eyebrow is not the entrance's to animate: fading
        // it in as well would put the tagline on screen twice.
        const carried = q('[data-hero="eyebrow"][data-carried]').length > 0

        // Likewise the headline: the intro shows it from the first frame and
        // flies it onto this one, so rising it in here would show it twice.
        const titleCarried = q('[data-hero="title"][data-carried]').length > 0

        const titleSplit = titleCarried
          ? null
          : SplitText.create(q('[data-hero-line]'), {
              type: 'lines',
              mask: 'lines',
              linesClass: 'split-line',
              aria: 'none'
            })

        const copySplit = SplitText.create(copy, { type: 'lines', mask: 'lines', linesClass: 'split-line' })

        // The splits are only scaffolding for the entrance. Once it lands the
        // markup goes back to what React rendered, so a later resize re-wraps
        // real text instead of lines measured at the old width.
        // The blueprint under the portrait only answers the pointer once the
        // entrance has landed, so the wipe and the reveal never fight over the
        // same frame.
        const portrait = q('.hero-portrait')[0] as HTMLElement | undefined

        const tl = gsap.timeline({
          defaults: { ease: 'expo.out', duration: 1.15 },
          onComplete: () => {
            titleSplit?.revert()
            copySplit.revert()
            portrait?.setAttribute('data-reveal', 'ready')
          }
        })

        tl.addLabel('copy', carried ? HANDOVER_LEAD : 0).fromTo(
          q(carried ? '[data-hero="byline"]' : '[data-hero="byline"], [data-hero="eyebrow"]'),
          { opacity: 0.01, y: 14 },
          { opacity: 1, y: 0, duration: 0.9 },
          'copy'
        )

        if (!carried) {
          tl.fromTo(q('[data-hero-rule]'), { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: 'power3.inOut' }, 'copy')
        }

        tl.set(title, { opacity: 1 }, 'copy+=0.1')

        if (titleSplit) {
          tl.fromTo(titleSplit.lines, { yPercent: LINE_DROP }, { yPercent: 0 }, 'copy+=0.1').fromTo(
            q('[data-hero-word]'),
            { yPercent: LINE_DROP + 10 },
            { yPercent: 0 },
            'copy+=0.22'
          )
        }

        tl.set(copy, { opacity: 1 }, 'copy+=0.34')
          .fromTo(copySplit.lines, { yPercent: LINE_DROP }, { yPercent: 0, duration: 1, stagger: 0.07 }, 'copy+=0.34')

          // The call to action is the first thing a visitor can act on, so it
          // does not wait for the copy to finish settling.
          .fromTo(
            q('[data-hero="actions"]'),
            { opacity: 0.01, y: 16 },
            { opacity: 1, y: 0, duration: 0.65 },
            'copy+=0.32'
          )
          .fromTo(
            q('[data-hero="status"]'),
            { opacity: 0.01, y: 10 },
            { opacity: 1, y: 0, duration: 0.65 },
            'copy+=0.5'
          )

          // The headline has landed (its lines are home, bar the last few
          // pixels of the ease). The rotation and the underline start here,
          // not on mount, so the first word gets its full beat.
          .call(() => setLanded(true), undefined, 'copy+=1.25')

          // The portrait opens from the base a beat after the headline starts,
          // and the photo inside settles from a slight push-in as it does.
          .addLabel('portrait', 'copy+=0.18')
          .fromTo(
            q('.hero-portrait-frame'),
            { clipPath: 'inset(100% 0% 0% 0% round 1.75rem)' },
            { clipPath: 'inset(0% 0% 0% 0% round 1.75rem)', duration: 1.3, ease: 'expo.inOut' },
            'portrait'
          )
          .fromTo(q('.hero-portrait-image'), { scale: 1.14 }, { scale: 1, duration: 2.1 }, 'portrait')

        return () => portrait?.removeAttribute('data-reveal')
      })

      return () => mm.revert()
    },
    { scope: rootRef, dependencies: [ready] }
  )

  // The rotation runs only while someone can see it: after the headline has
  // landed, with the hero on screen and the tab in front. Otherwise it would
  // re-render the hero every few seconds for the whole session.
  useEffect(() => {
    const root = rootRef.current

    if (reduced || !landed || !root) return

    let timer: number | undefined
    let onScreen = true

    const sync = () => {
      const run = onScreen && !document.hidden

      if (run && timer === undefined) {
        timer = window.setInterval(() => {
          setWordIndex(current => (current + 1) % ROTATING_WORK.length)
        }, ROTATE_MS)
      } else if (!run && timer !== undefined) {
        window.clearInterval(timer)
        timer = undefined
      }
    }

    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      sync()
    })

    observer.observe(root)
    document.addEventListener('visibilitychange', sync)
    sync()

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
      window.clearInterval(timer)
    }
  }, [reduced, landed])

  return (
    <section ref={rootRef} className='hero-autumn relative flex min-h-dvh flex-col justify-center overflow-hidden'>
      {/* No backdrop of its own: the autumn video and falling leaves behind
          the whole page show through, so the hero and the sections below share
          one scene. `.hero-autumn` only adds a wash behind the copy. */}

      <div className='relative z-10 mx-auto flex w-full max-w-390 flex-1 flex-col justify-center px-6 pt-32 pb-10 md:px-12 lg:flex-row lg:items-center lg:justify-between lg:gap-16 lg:px-20 2xl:max-w-440'>
        <div className='koisei-hero-copy w-full max-w-[62rem] text-left lg:max-w-[58%]'>
          {/* Phones get a face too, just smaller: the portrait card below only
              appears once there is a column to put it in. */}
          <div data-hero='byline' className='hero-reveal hero-byline mb-6 flex items-center gap-3 lg:hidden'>
            <img src='/images/landing/ramon-avatar.webp' alt='' width={96} height={96} className='hero-byline-avatar' />
            <span className='text-ink-2 text-sm leading-tight'>
              <strong className='text-ink block font-medium'>{PROFILE.name}</strong>
              {PROFILE.title} · MBA
            </span>
          </div>

          {/* Eyebrow */}
          <div data-hero='eyebrow' className='hero-reveal mb-8'>
            <span className='inline-flex items-center gap-3'>
              <span data-hero-rule className='bg-ink/25 h-px w-8 origin-left' />
              {/* The brand line. It closes the page in the footer too, so a
                  visitor meets the same promise first and last. The
                  credentials it replaced are in the byline and portrait card. */}
              <span className='eyebrow'>
                Better systems. <br className='sm:hidden' />
                More human work.
              </span>
            </span>
          </div>

          <h1
            data-hero='title'
            data-leaf-clear
            aria-label='Stop losing hours to data entry, chasing leads, follow-ups, and reporting.'
            className={`hero-reveal display-xl text-ink text-left ${HERO_HEADLINE_SIZE} leading-[0.92] font-light`}
            style={{ fontFamily: DISPLAY_FONT }}
          >
            {/* The outcome first, the work it costs second: the line names
                what the reader gets back, the rotating word names where the
                hours go. It replaced "Let automation handle", which named
                tasks rather than a result. */}
            <span data-hero-line className='block'>
              Stop losing hours to
            </span>
            {/* At leading 0.88 the line box ends ~0.03em below the baseline,
                but g/y/p descend ~0.18em, so `overflow-hidden` cut their tails
                off. The padding widens the clip downward and the matching
                negative margin keeps the layout where it was. */}
            <span
              className='hero-word-shell hero-rotating-line relative -mb-[0.22em] block overflow-hidden pb-[0.22em]'
              aria-hidden='true'
            >
              {/* The track is what the entrance lifts into the clipped line.
                  It is positioned so the absolutely placed words measure
                  against it, and they ride in with it rather than sitting
                  still while the line around them moves. */}
              <span data-hero-word className='relative block'>
                <span className='hero-sizer invisible block' data-text={LONGEST_WORK} />
                {/* The words cross over each other rather than taking turns. With
                  `mode='wait'` the old word left before the new one arrived,
                  so for over a second of every cycle the headline read "Stop
                  losing hours to" with nothing after it. The first word is
                  on screen from the first frame (`initial={false}`). */}
                <AnimatePresence initial={false}>
                  <motion.span
                    key={ROTATING_WORK[wordIndex]}
                    initial={reduced ? false : { opacity: 0, y: '38%' }}
                    animate={{ opacity: 1, y: '0%' }}
                    exit={reduced ? undefined : { opacity: 0, y: '-38%' }}
                    transition={{ duration: reduced ? 0 : 0.45, ease: EASE_ENTRANCE }}
                    className='hero-outcome absolute inset-x-0 top-0 block'
                  >
                    {ROTATING_WORK[wordIndex]}
                  </motion.span>
                </AnimatePresence>
              </span>
              {/* Re-keyed with the word, so its draw restarts on every change
                  and stays in phase with the rotation. */}
              <span
                key={wordIndex}
                className='hero-word-underline'
                data-run={landed || undefined}
                style={{ '--beat': `${ROTATE_MS}ms` } as CSSProperties}
              />
            </span>
          </h1>

          {/* Supporting line + actions. The hero previously ran headline →
              stats with no call to action anywhere above the fold, so the
              first thing a visitor could act on was ten sections down. */}
          <p
            data-hero='copy'
            data-leaf-clear
            className='hero-reveal text-lead text-ink-2 hero-delay-1 mt-9 max-w-[53ch]'
          >
            For any team buried in repetitive work: I build AI &amp; workflow automation on n8n, Zapier and Make so the
            busywork runs on its own. Built by a former accountant.
          </p>

          <div
            data-hero='actions'
            className='hero-reveal hero-delay-2 mt-10 flex flex-wrap items-center gap-x-3 gap-y-3'
          >
            <Cta href='#contact'>Book a free call</Cta>
            <Cta href='#portfolio' tone='secondary'>
              See examples
            </Cta>
          </div>

          {/* Who answers and when, for visitors in other time zones. It
              settles last: it supports the actions above, never leads them. */}
          <div data-hero='status' className='hero-reveal hero-delay-3 mt-6'>
            <HeroStatus />
          </div>
        </div>

        {/* Mobile art-directed cutout plane: lower-right silhouette behind the
            directional readability scrim so phones keep dimensional depth
            between Fuji above, Ramon at base, and autumn branches in front. */}
        <motion.div
          data-hero-plane='subject-mobile'
          aria-hidden='true'
          className='hero-portrait-mobile lg:hidden'
          style={reduced ? undefined : { y: subjectY, scale: subjectScale }}
        >
          <img
            src='/images/landing/ramon-portrait-cutout.webp'
            alt=''
            width={1120}
            height={1400}
            decoding='async'
            className='hero-portrait-mobile-img'
          />
        </motion.div>

        {/* People hire people: a face above the fold does trust work before a
            word is read. The office portrait, cut out of its office so the
            person stands in the same autumn scene as the headline; the casual,
            smiling one carries About, where the tone is personal.

            Under the photo sits a line drawing of the same frame. Wherever the
            pointer goes, a circle of the drawing shows through: the person,
            then the system behind them. Desktop pointers only, and only once
            the entrance has landed (`data-reveal`, set by the timeline). */}
        <div className='hero-portrait-stage hidden lg:block'>
          <motion.div
            data-hero-plane='subject'
            className='hero-portrait-depth'
            style={reduced ? undefined : { y: subjectY, scale: subjectScale }}
          >
            <div className='hero-portrait-parallax'>
              <figure
                className='hero-portrait'
                onPointerMove={trackReveal}
                onPointerEnter={trackReveal}
                onPointerLeave={event => event.currentTarget.removeAttribute('data-pointer')}
              >
                <div className='hero-portrait-frame'>
                  {/* The figure only shows at 1024px and up, but a hidden <img> still
                      downloads. Below that the source is a 1px placeholder, so
                      phones skip this duplicate desktop element. */}
                  <picture>
                    <source media='(max-width: 1023px)' srcSet='data:image/gif;base64,R0lGODlhAQABAAAAACw=' />
                    <img
                      src='/images/landing/ramon-portrait-cutout.webp'
                      alt={PROFILE.name}
                      width={1120}
                      height={1400}
                      fetchPriority='high'
                      className='hero-portrait-image'
                    />
                  </picture>
                  <img
                    src='/images/landing/ramon-portrait-blueprint.webp'
                    alt=''
                    width={1120}
                    height={1400}
                    loading='lazy'
                    decoding='async'
                    className='hero-portrait-blueprint'
                  />
                </div>
                <figcaption className='hero-portrait-hint' aria-hidden='true'>
                  Hover to see the blueprint
                </figcaption>
              </figure>
            </div>
          </motion.div>
        </div>
      </div>

      {/* Near foreground autumn branches framing the hero outer right edge and
          overtaking the portrait slightly faster on scroll and pointer move. */}
      <motion.div
        data-hero-plane='foreground'
        aria-hidden='true'
        className='hero-foreground-plane pointer-events-none absolute inset-0 z-20'
        style={reduced ? undefined : { y: foregroundY, scale: foregroundScale }}
      >
        <div className='hero-foreground-parallax absolute inset-0'>
          <img
            src='/images/landing/autumn-environment-overlay.webp'
            alt=''
            width={1672}
            height={941}
            className='hero-foreground-img'
          />
        </div>
      </motion.div>

      {/* Soft floor fade hides the bottom edge of moving depth planes. */}
      <div className='hero-floor-fade pointer-events-none absolute inset-x-0 bottom-0 z-20' aria-hidden='true' />
    </section>
  )
}
