'use client'

import { useEffect, useState } from 'react'

import { motion, useScroll, useTransform } from 'motion/react'

import { usePrefersReducedMotion } from '@/components/landing/motion'

/**
 * The hero's scene: Mount Fuji with a cherry tree in blossom in front of its
 * right slope, framing the portrait.
 *
 * Both are cut-outs with real transparency, so their edges stay sharp against
 * the page's own haze and nothing has to be blended or masked. The mountain is
 * a photograph with its sky removed; its base and the far ends of its slopes
 * fade inside the file. The tree is a frame of `video/hero-compute.mp4` lifted
 * off its black ground and recoloured from neon to a natural blossom pink.
 *
 * It sits at the back of the page's scene (BlossomStoryBackground), under the
 * falling petals. It drifts up and fades as the hero scrolls away.
 */
export function HeroBackdrop({ ready = true }: { ready?: boolean }) {
  const reduced = usePrefersReducedMotion()

  // Window scroll in pixels: the hero is the first screen, so a screen's worth
  // of scroll is the whole of its life.
  const { scrollY } = useScroll()
  const [screen, setScreen] = useState(900)

  useEffect(() => {
    const sync = () => setScreen(window.innerHeight)

    sync()
    window.addEventListener('resize', sync)

    return () => window.removeEventListener('resize', sync)
  }, [])

  const opacity = useTransform(scrollY, [0, screen * 0.85], [1, 0])
  const y = useTransform(scrollY, [0, screen], ['0%', '-12%'])

  return (
    <motion.div
      className='hero-backdrop absolute inset-0'
      data-ready={ready || undefined}
      style={reduced ? undefined : { opacity, y }}
    >
      <img
        src='/images/landing/hero-fuji-clear-2000.webp'
        srcSet='/images/landing/hero-fuji-clear-1200.webp 1200w, /images/landing/hero-fuji-clear-2000.webp 2000w'
        sizes='(max-width: 767px) 118vw, (max-width: 1023px) 130vw, 84vw'
        alt=''
        width={2000}
        height={500}
        className='hero-backdrop-peak'
      />
      <img
        src='/images/landing/hero-cherry-1760.webp'
        srcSet='/images/landing/hero-cherry-960.webp 960w, /images/landing/hero-cherry-1760.webp 1760w'
        sizes='(max-width: 767px) 80vw, (max-width: 1023px) 70vw, 49vw'
        alt=''
        width={1760}
        height={1120}
        className='hero-backdrop-cherry'
      />
    </motion.div>
  )
}
