'use client'

import { useEffect, useRef, useState } from 'react'

import { motion, useScroll, useTransform } from 'motion/react'

import { usePrefersReducedMotion } from '@/components/landing/motion'
import { HeroBackdrop } from '@/components/landing/hero-backdrop'

type Mood = 'golden' | 'calm' | 'close'

/**
 * The scene per section, in DOM order. The hero and the story own the autumn
 * scene; from the work down it fades to the plain slate ground, so the
 * projects, the services and the pricing are read against something quiet
 * rather than competing with a tree for attention. Anything above the work
 * is golden. (This keyed on About until the work moved above it.)
 *
 * At the booking form the scene comes back, without the video: the branches
 * and leaves frame the close the way they framed the opening, so the page
 * ends where it began.
 */
const SECTION_MOODS: readonly (readonly [id: string, mood: Mood])[] = [
  ['portfolio', 'calm'],
  ['contact', 'close']
]

/** The mood changes when a section crosses the middle of the viewport. */
const LINE = 0.5

/** The longest the tree waits for the mountain to start, in ms after load. */
const TREE_WAIT = 2500

/** One continuous autumn environment for the lower-page story. */
export function BlossomStoryBackground({ heroReady = true }: { heroReady?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const reduced = usePrefersReducedMotion()

  /**
   * The blossom tree. It mounts after the page has loaded and once the
   * mountain is rolling (or after `TREE_WAIT`, whichever is first), so the two
   * videos never compete for the connection or start decoding in the same
   * frame. Only on screens wide enough to show it and on connections that have
   * not asked to save data; everyone else gets the still autumn scene, which
   * the overlay and tone layers already carry.
   */
  const [withVideo, setWithVideo] = useState(false)
  const [treeVisible, setTreeVisible] = useState(false)
  const allowTree = useRef(false)

  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection

    if (connection?.saveData || !window.matchMedia('(min-width: 768px)').matches) return

    allowTree.current = true

    let timer = 0

    const wait = () => {
      timer = window.setTimeout(() => setWithVideo(true), TREE_WAIT)
    }

    if (document.readyState === 'complete') wait()
    else window.addEventListener('load', wait, { once: true })

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('load', wait)
    }
  }, [])
  const { scrollYProgress } = useScroll({ target: rootRef, offset: ['start start', 'end end'] })
  const scale = useTransform(scrollYProgress, [0, 0.28, 0.62, 1], [1.02, 1.1, 1.16, 1.08])
  const x = useTransform(scrollYProgress, [0, 0.28, 0.62, 1], ['-2%', '3%', '-4%', '1%'])
  const y = useTransform(scrollYProgress, [0, 0.4, 0.78, 1], ['0%', '-2%', '2%', '-1%'])
  const opacity = useTransform(scrollYProgress, [0, 0.17, 0.42, 0.76, 1], [0.62, 0.58, 0.4, 0.36, 0.5])
  const glowX = useTransform(scrollYProgress, [0, 0.35, 0.72, 1], ['6%', '-6%', '4%', '-2%'])
  const foregroundY = useTransform(scrollYProgress, [0, 0.5, 1], ['-3%', '2%', '-1%'])
  const foregroundScale = useTransform(scrollYProgress, [0, 0.55, 1], [1.04, 1.1, 1.06])

  // Written straight to the DOM: the grade is pure CSS, so a mood change
  // should not re-render the video subtree.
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

      // The footage is only visible in the golden scene (globals.css fades it
      // out for calm and close), so it stops decoding everywhere else.
      // `autoplay` is false under reduced motion, where the effect below
      // already holds it on a still frame.
      const video = videoRef.current

      if (!video?.autoplay) return

      if (mood !== 'golden') {
        if (!video.paused) video.pause()
      } else if (video.paused) {
        void video.play().catch(() => undefined)
      }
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

  useEffect(() => {
    const video = videoRef.current

    if (!video) return

    if (reduced) {
      video.pause()
      video.currentTime = 0.1

      return
    }

    // Mounted after load, possibly with the reader already past the hero:
    // only roll it if the golden scene is up.
    if (rootRef.current?.dataset.mood !== 'golden') {
      video.pause()

      return
    }

    void video.play().catch(() => undefined)
  }, [reduced, withVideo])

  return (
    <div
      ref={rootRef}
      data-mood='golden'
      className='blossom-story-background pointer-events-none absolute inset-0'
      aria-hidden='true'
    >
      <div className='sticky top-0 h-screen overflow-hidden'>
        {withVideo && (
          <div className='blossom-story-tree absolute inset-0' data-visible={treeVisible || undefined}>
            <motion.video
              ref={videoRef}
              className='blossom-story-video absolute inset-0 h-full w-full object-cover'
              style={reduced ? undefined : { scale, x, y, opacity }}
              autoPlay={!reduced}
              muted
              loop
              playsInline
              preload='auto'
              onPlaying={() => setTreeVisible(true)}
              onLoadedData={() => {
                // Reduced motion holds a still frame, so `playing` never comes.
                if (reduced) setTreeVisible(true)
              }}
            >
              <source src='/video/hero-tree-1280.mp4' type='video/mp4' />
            </motion.video>
          </div>
        )}

        <div className='blossom-story-tone absolute inset-0' />
        <motion.div className='blossom-story-glow absolute inset-0' style={reduced ? undefined : { x: glowX }} />
        <div className='blossom-story-veil absolute inset-0' />
        {/* The real mountain, hero only: over the haze so it stays crisp,
            under the branches and leaves. */}
        <HeroBackdrop
          ready={heroReady}
          onRolling={() => {
            if (allowTree.current) setWithVideo(true)
          }}
        />
        <motion.img
          src='/images/landing/autumn-overlay-1672.webp'
          srcSet='/images/landing/autumn-overlay-960.webp 960w, /images/landing/autumn-overlay-1672.webp 1672w'
          sizes='(max-width: 767px) 480px, 100vw'
          fetchPriority='high'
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
