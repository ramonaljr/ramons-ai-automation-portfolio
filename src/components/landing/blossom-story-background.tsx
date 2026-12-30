'use client'

import { useEffect, useRef } from 'react'

import { motion, useScroll, useTransform } from 'motion/react'

import { usePrefersReducedMotion } from '@/components/landing/motion'
import { HeroBackdrop } from '@/components/landing/hero-backdrop'

type Mood = 'golden' | 'calm' | 'close'

/**
 * The scene per section, in DOM order. The hero owns the mountain and the
 * cherry tree; from the work down the scene fades to the plain slate ground,
 * so the projects, the services and the pricing are read against something
 * quiet rather than competing with a tree for attention. Anything above the
 * work is golden.
 *
 * At the booking form a scene comes back: the autumn branches and leaves
 * frame the close.
 */
const SECTION_MOODS: readonly (readonly [id: string, mood: Mood])[] = [
  ['portfolio', 'calm'],
  ['contact', 'close']
]

/** The mood changes when a section crosses the middle of the viewport. */
const LINE = 0.5

/** One continuous autumn environment for the lower-page story. */
export function BlossomStoryBackground({ heroReady = true }: { heroReady?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const reduced = usePrefersReducedMotion()

  const { scrollYProgress } = useScroll({ target: rootRef, offset: ['start start', 'end end'] })
  const glowX = useTransform(scrollYProgress, [0, 0.35, 0.72, 1], ['6%', '-6%', '4%', '-2%'])
  const foregroundY = useTransform(scrollYProgress, [0, 0.5, 1], ['-3%', '2%', '-1%'])
  const foregroundScale = useTransform(scrollYProgress, [0, 0.55, 1], [1.04, 1.1, 1.06])

  // Written straight to the DOM: the grade is pure CSS, so a mood change
  // should not re-render the scene.
  useEffect(() => {
    const root = rootRef.current

    if (!root) return

    const targets = SECTION_MOODS.flatMap(([id, mood]) => {
      const element = document.getElementById(id)

      return element ? [{ element, mood, top: 0 }] : []
    })

    /**
     * Section tops relative to the document, measured only when the layout can
     * have moved them. Reading `getBoundingClientRect` in every scroll frame,
     * after the page's scroll-linked transforms had written their styles,
     * forced the browser to lay out the whole page each frame — the largest
     * single cost of scrolling it.
     */
    const measure = () => {
      const scroll = window.scrollY

      for (const target of targets) target.top = target.element.getBoundingClientRect().top + scroll
    }

    let current: Mood | null = null

    const update = () => {
      const line = window.scrollY + window.innerHeight * LINE
      let mood: Mood = 'golden'

      for (const target of targets) {
        if (target.top <= line) mood = target.mood
      }

      // Unchanged attributes are not rewritten: each write invalidates the
      // `[data-scene]` / `[data-mood]` rules for the whole scene.
      if (mood === current) return

      current = mood
      root.dataset.mood = mood

      // The falling leaves are a sibling layer, so the scene state is also
      // written where both can see it.
      root.parentElement?.setAttribute('data-scene', mood)
    }

    measure()
    update()

    // Checked on every scroll event rather than by an IntersectionObserver on
    // the mid-screen line: a jump that skips a section entirely (an anchor
    // link, or the browser restoring the scroll on reload) never crosses the
    // line, so the observer never fired and the autumn scene stayed up behind
    // the work and About. The check is a comparison against cached numbers,
    // so it runs straight in the event, before the frame's own writes.
    const onScroll = () => update()

    // Anything that changes the page's height (images arriving, an FAQ
    // opening, fonts swapping) can move the sections, so re-measure then.
    const onLayout = () => {
      measure()
      update()
    }

    const resize = new ResizeObserver(onLayout)

    resize.observe(document.body)
    window.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      resize.disconnect()
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  return (
    <div
      ref={rootRef}
      data-mood='golden'
      className='blossom-story-background pointer-events-none absolute inset-0'
      aria-hidden='true'
    >
      <div className='sticky top-0 h-screen overflow-hidden'>
        <div className='blossom-story-tone absolute inset-0' />
        <motion.div className='blossom-story-glow absolute inset-0' style={reduced ? undefined : { x: glowX }} />
        <div className='blossom-story-veil absolute inset-0' />
        {/* The mountain and the cherry tree, hero only: over the haze so they
            stay crisp, under the falling petals. */}
        <HeroBackdrop ready={heroReady} />
        {/* The autumn branches, for the close only: in the hero they covered
            the mountain (globals.css keeps them out of the golden scene). */}
        <motion.img
          src='/images/landing/autumn-overlay-1672.webp'
          srcSet='/images/landing/autumn-overlay-960.webp 960w, /images/landing/autumn-overlay-1672.webp 1672w'
          sizes='(max-width: 767px) 480px, 100vw'
          fetchPriority='low'
          alt=''
          width={1672}
          height={941}
          className='blossom-story-foreground absolute inset-0 h-full w-full object-cover'
          style={reduced ? undefined : { y: foregroundY, scale: foregroundScale }}
        />
        {/* Warm light falling through the branches from the top right: two
            sets of shafts drifting against each other, so where they cross
            the light shimmers. Golden scene only (globals.css). */}
        <div className='blossom-story-rays absolute inset-0'>
          <i />
          <i />
        </div>
        <div className='blossom-story-horizon absolute inset-x-0 bottom-0' />
      </div>
    </div>
  )
}
