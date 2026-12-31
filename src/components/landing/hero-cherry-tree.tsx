'use client'

import { useEffect, useRef, useState } from 'react'

import { usePrefersReducedMotion } from '@/components/landing/motion'
import { createCherryCutout } from '@/lib/cherry-cutout'

/** How long after the page has loaded the clip starts downloading, in ms. */
const CLIP_WAIT = 200

/** Past this share of a screen the hero has faded out (HeroBackdrop). */
const HERO_END = 0.85

/** The widest the tree is drawn, in device pixels: the still's own width. */
const MAX_WIDTH = 1760

/**
 * The cherry tree, swaying in the wind.
 *
 * The still paints first and the moving tree takes its place once a frame is
 * drawn. The clip opens on the very frame the still was cut from, so the
 * change does not show. Phones, reduced motion, data saver and browsers that
 * will not play the clip or have no graphics chip to draw it keep the still.
 */
export function HeroCherryTree() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reduced = usePrefersReducedMotion()
  const [allowed, setAllowed] = useState(false)
  const [rolling, setRolling] = useState(false)

  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection

    if (reduced || connection?.saveData || !window.matchMedia('(min-width: 768px)').matches) return

    let timer = 0

    const wait = () => {
      timer = window.setTimeout(() => setAllowed(true), CLIP_WAIT)
    }

    if (document.readyState === 'complete') wait()
    else window.addEventListener('load', wait, { once: true })

    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('load', wait)
    }
  }, [reduced])

  const moving = allowed && !reduced

  useEffect(() => {
    const canvas = canvasRef.current

    if (!moving || !canvas) return

    // Never in the page: it only feeds the canvas.
    const video = document.createElement('video')

    video.muted = true
    video.loop = true
    video.playsInline = true
    video.preload = 'auto'

    const draw = createCherryCutout(canvas, video)

    if (!draw) return

    video.src = '/video/hero-cherry.mp4'

    const fit = () => {
      const width = Math.min(MAX_WIDTH, Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)))

      canvas.width = Math.max(1, width)
      canvas.height = Math.max(1, Math.round((width * 1120) / 1760))
      if (video.readyState >= video.HAVE_CURRENT_DATA) draw()
    }

    // Drawn once per frame of the clip (24 a second), not once per refresh.
    // Browsers without the callback check the clip's clock on each refresh.
    const perFrame = 'requestVideoFrameCallback' in video
    let handle = 0
    let last = -1

    const next = () => {
      handle = perFrame ? video.requestVideoFrameCallback(onFrame) : requestAnimationFrame(onFrame)
    }

    const cancel = () => {
      if (perFrame) video.cancelVideoFrameCallback(handle)
      else cancelAnimationFrame(handle)
    }

    const onFrame = () => {
      if (video.readyState >= video.HAVE_CURRENT_DATA && video.currentTime !== last) {
        last = video.currentTime
        setRolling(draw())
      }

      next()
    }

    // The clip stops while nobody can see the tree: once the hero has scrolled
    // away, and under a full-window dialog (`data-covered`, case-study-modal).
    const sync = () => {
      const seen =
        window.scrollY < window.innerHeight * HERO_END && !document.documentElement.hasAttribute('data-covered')

      if (!seen) video.pause()
      else if (video.paused) void video.play().catch(() => undefined)
    }

    // A lost graphics context leaves an empty canvas; the still takes over.
    const onLost = () => setRolling(false)

    const size = new ResizeObserver(fit)
    const covered = new MutationObserver(sync)

    fit()
    next()
    sync()
    size.observe(canvas)
    covered.observe(document.documentElement, { attributes: true, attributeFilter: ['data-covered'] })
    canvas.addEventListener('webglcontextlost', onLost)
    window.addEventListener('scroll', sync, { passive: true })
    document.addEventListener('visibilitychange', sync)

    return () => {
      cancel()
      size.disconnect()
      covered.disconnect()
      canvas.removeEventListener('webglcontextlost', onLost)
      window.removeEventListener('scroll', sync)
      document.removeEventListener('visibilitychange', sync)
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [moving])

  return (
    <div className='hero-backdrop-cherry' data-rolling={(moving && rolling) || undefined}>
      <img
        src='/images/landing/hero-cherry-1760.webp'
        srcSet='/images/landing/hero-cherry-960.webp 960w, /images/landing/hero-cherry-1760.webp 1760w'
        sizes='(max-width: 767px) 80vw, (max-width: 1023px) 70vw, 66vw'
        alt=''
        width={1760}
        height={1120}
      />
      {moving && <canvas ref={canvasRef} />}
    </div>
  )
}
