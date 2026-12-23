'use client'

import { useEffect, useRef, useState } from 'react'

/** Long enough that a pointer crossing the grid sets nothing off. */
const HOVER_DELAY = 300

/** Frame widths the tall picture travels per second, so every site moves at one pace. */
const PACE = 0.4

/** How long the lead card shows itself off, once, when it first arrives. */
const PEEK = 6000

const FADE = 350

type DemoMotionProps = {
  reduced: boolean

  /** Silent recording of the site being scrolled, with its own animations. For pointers. */
  clip: string

  /** Tall picture of the whole page. For touch, and if the recording fails. */
  page: string

  /** Plays once by itself when it first comes into view. */
  lead: boolean
}

/**
 * The scroll-through laid over a sample website's still picture.
 *
 * Goes inside a positioned, clipped frame within the card's <article>. Hovering
 * the card plays the recording; leaving fades back to the still. Touch has no
 * hover and may be on mobile data, so there the card crossing mid-screen slides
 * the much lighter picture instead. Nothing is fetched until first wanted, and
 * reduced motion shows only the still.
 *
 * Shared with the Raijuu site (components/site/DemoMotion.tsx): change both.
 */
export function DemoMotion({ clip, page, lead, reduced }: DemoMotionProps) {
  const rootRef = useRef<HTMLSpanElement>(null)
  const clipRef = useRef<HTMLVideoElement>(null)
  const pageRef = useRef<HTMLImageElement>(null)
  const playing = useRef(false)
  const [layer, setLayer] = useState<'clip' | 'page' | null>(null)

  const run = () => {
    const root = rootRef.current
    const video = clipRef.current
    const picture = pageRef.current

    if (!playing.current || !root) return

    // Shown by its `playing` event, so a slow download never flashes a blank.
    if (video) void video.play().catch(() => {})

    if (picture?.complete && picture.naturalWidth > 0) {
      const distance = Math.max(0, picture.offsetHeight - root.clientHeight)
      const seconds = distance / (root.clientWidth * PACE)

      picture.style.transition = `opacity ${FADE}ms ease, transform ${seconds}s linear 250ms`
      picture.style.opacity = '1'
      picture.style.transform = `translate3d(0, ${-distance}px, 0)`
    }
  }

  useEffect(() => {
    const root = rootRef.current
    const card = root?.closest('article')

    if (reduced || !root || !card) return

    const hovers = window.matchMedia('(hover: hover)').matches
    let timer = 0
    let rewind = 0

    const play = () => {
      window.clearTimeout(rewind)
      playing.current = true
      setLayer(current => current ?? (hovers ? 'clip' : 'page'))
      run()
    }

    const rest = () => {
      const video = clipRef.current
      const picture = pageRef.current

      window.clearTimeout(timer)
      playing.current = false

      if (video) {
        video.style.opacity = '0'
        window.clearTimeout(rewind)
        rewind = window.setTimeout(() => {
          video.pause()
          video.currentTime = 0
        }, FADE)
      }

      if (picture) {
        picture.style.transition = `transform 900ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${FADE}ms ease 750ms`
        picture.style.transform = 'translate3d(0, 0, 0)'
        picture.style.opacity = '0'
      }
    }

    if (!hovers) {
      // A thin band across the middle of the screen, so one card plays at a time.
      const middle = new IntersectionObserver(([entry]) => (entry.isIntersecting ? play() : rest()), {
        rootMargin: '-49% 0px -49% 0px'
      })

      middle.observe(root)

      return () => {
        middle.disconnect()
        rest()
      }
    }

    const enter = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(play, HOVER_DELAY)
    }

    card.addEventListener('pointerenter', enter)
    card.addEventListener('pointerleave', rest)

    const arrival = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return

        arrival.disconnect()

        if (card.matches(':hover')) return

        play()
        timer = window.setTimeout(rest, PEEK)
      },
      { threshold: 0.6 }
    )

    if (lead) arrival.observe(root)

    return () => {
      arrival.disconnect()
      card.removeEventListener('pointerenter', enter)
      card.removeEventListener('pointerleave', rest)
      rest()
    }
  }, [reduced, lead])

  return (
    <span ref={rootRef} aria-hidden='true' className='pointer-events-none absolute inset-0 block overflow-hidden'>
      {layer === 'clip' && (
        <video
          ref={clipRef}
          src={clip}
          muted
          playsInline
          preload='auto'
          tabIndex={-1}
          data-demo-motion='clip'
          onCanPlay={event => {
            // Only the first load: rewinding also reports that it can play.
            if (event.currentTarget.paused && event.currentTarget.currentTime === 0) run()
          }}
          onPlaying={event => {
            if (playing.current) event.currentTarget.style.opacity = '1'
          }}
          onError={() => setLayer('page')}
          className='absolute inset-0 h-full w-full object-cover object-top opacity-0 transition-opacity duration-300'
        />
      )}
      {layer === 'page' && (
        <img
          ref={pageRef}
          src={page}
          alt=''
          decoding='async'
          onLoad={run}
          data-demo-motion='page'
          className='absolute inset-x-0 top-0 h-auto w-full max-w-none opacity-0 will-change-transform'
        />
      )}
    </span>
  )
}
