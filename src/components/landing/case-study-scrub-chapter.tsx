'use client'

import './case-study-scrub.css'

import { useEffect, useRef, useState } from 'react'

import type { CaseStudyMetadata } from '@/lib/case-studies'
import { formatRunDate, RUN_LOGS } from '@/lib/run-logs'
import { scrollPageTo } from '@/components/landing/smooth-scroll'

function clamp(value: number, min: number, max: number) {
  return value < min ? min : value > max ? max : value
}

/** Monotone dwell remap from Scrollcraft: moves faster at edges, settles mid-act. */
function dwell(x: number, amount = 0.28) {
  const c = x - 0.5

  return (1 - amount) * x + amount * (4 * c * c * c + 0.5)
}

/**
 * Scroll-scrubbed dense-GOP walkthrough reel for /case-study/[slug], modeled
 * directly on Scrollcraft's lerped playhead engine:
 * - Blob fetch so seeking never depends on HTTP byte-range headers
 * - Full visible-life mapping (advances on entry, pin, and exit slides)
 * - rAF lerped playhead (0.18) with deadband and seek coalescing
 * - iOS gesture priming + seeked / 2500ms poster reveal fallback
 * - Complete Blob URL revocation on unmount
 */
export function CaseStudyScrubChapter({
  study,
  reduced
}: {
  study: CaseStudyMetadata
  reduced: boolean
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const barRef = useRef<HTMLElement>(null)

  const [painted, setPainted] = useState(false)
  const [activeStep, setActiveStep] = useState(0)
  const [verifyState, setVerifyState] = useState('t:0.00|step:0|painted:false')

  const log = RUN_LOGS[study.slug]
  const steps = log?.steps ?? []
  const timed = steps.some(step => step.t !== undefined)
  const poster = study.videoPoster ?? `/films/${study.slug}.jpg`

  useEffect(() => {
    const track = trackRef.current
    const video = videoRef.current
    const bar = barRef.current

    if (!track || !video || reduced) return

    let dead = false
    let ready = false
    let hasPainted = false
    let objectURL: string | null = null
    let cur = 0
    let target = 0
    let stuckAt = 0
    let primed = false
    let priming = false
    let tickFrame = 0
    let readFrame = 0
    let lastStep = -1
    let lastSig = ''

    const coarseOrSmall =
      window.matchMedia('(hover: none) and (pointer: coarse)').matches ||
      window.matchMedia('(max-width: 860px)').matches

    const src = `/films/scrub/${study.slug}${coarseOrSmall ? '-m' : ''}.mp4`
    const eps = coarseOrSmall ? 0.02 : 0.008

    const reveal = () => {
      if (dead || hasPainted) return
      hasPainted = true
      setPainted(true)
    }

    const prime = () => {
      if (dead || primed || priming || !video.src) return
      priming = true

      const done = () => {
        priming = false

        if (!primed) primed = true

        try {
          video.pause()
          const dur = video.duration || 1

          cur = clamp(cur, 0, 0.999)
          video.currentTime = clamp(cur * dur + 0.04, 0, dur * 0.999)
        } catch {
          // Ignore decoder errors while tab is backgrounded.
        }
      }

      const fail = () => {
        priming = false
      }

      window.setTimeout(() => {
        if (priming) fail()
      }, 2000)

      try {
        const result = video.play()

        if (result && typeof result.then === 'function') result.then(done, fail)
        else done()
      } catch {
        fail()
      }
    }

    const readScroll = () => {
      readFrame = 0

      if (dead) return

      const vh = window.innerHeight || 1
      const y = window.scrollY
      const rect = track.getBoundingClientRect()
      const top = rect.top + y
      const height = rect.height
      const maxY = Math.max(document.documentElement.scrollHeight - vh, 1)

      // Full visible-life clip mapping prevents frozen entry/exit slides.
      const startY = top - Math.min(vh, top)
      const endY = Math.min(top + height, maxY)
      const vraw = clamp((y - startY) / Math.max(endY - startY, 1), 0, 1)

      target = dwell(vraw, 0.28)

      const travel = Math.max(height - vh, 1)
      const p = clamp((y - top) / travel, 0, 1)

      if (bar) bar.style.transform = `scaleX(${p.toFixed(4)})`

      const stepIdx = steps.length > 0 ? Math.min(steps.length - 1, Math.floor(p * steps.length)) : 0

      if (stepIdx !== lastStep) {
        lastStep = stepIdx
        setActiveStep(stepIdx)
      }

      const sig = `t:${target.toFixed(2)}|step:${stepIdx}|painted:${hasPainted}`

      if (sig !== lastSig) {
        lastSig = sig
        setVerifyState(sig)
      }
    }

    const onScroll = () => {
      if (!readFrame) readFrame = requestAnimationFrame(readScroll)
    }

    const tick = () => {
      if (dead) return

      if (ready) {
        if (video.seeking) {
          const now = performance.now()

          if (!stuckAt) stuckAt = now
          else if (now - stuckAt > 700) {
            stuckAt = now

            try {
              video.currentTime = video.currentTime + 0.001
            } catch {
              // Ignore invalid seek window.
            }
          }
        } else {
          stuckAt = 0
          cur += (target - cur) * 0.18
          const dur = video.duration || 1
          const nextTime = clamp(cur, 0, 0.999) * dur

          if (Math.abs(video.currentTime - nextTime) > eps) {
            try {
              video.currentTime = nextTime
            } catch {
              // Ignore seek while metadata settles.
            }
          }
        }
      }

      tickFrame = requestAnimationFrame(tick)
    }

    const onLoadedMetadata = () => {
      if (dead) return
      ready = true

      try {
        video.currentTime = Math.max(target * (video.duration || 1), 0.001)
      } catch {
        // Ignore initial seek rejection.
      }

      readScroll()
      prime()
    }

    const revealTimer = window.setTimeout(reveal, 2500)

    fetch(src)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)

        return res.blob()
      })
      .then(blob => {
        if (dead) return
        video.addEventListener('loadedmetadata', onLoadedMetadata)
        video.addEventListener('seeked', reveal, { once: true })
        video.preload = 'auto'
        video.muted = true
        video.playsInline = true
        objectURL = URL.createObjectURL(blob)
        video.src = objectURL
      })
      .catch(() => {
        // Leave poster cleanly visible if the clip fails to load.
      })

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    window.addEventListener('pointerdown', prime, { passive: true })
    window.addEventListener('touchend', prime, { passive: true })
    readScroll()
    tickFrame = requestAnimationFrame(tick)

    return () => {
      dead = true
      window.clearTimeout(revealTimer)
      if (tickFrame) cancelAnimationFrame(tickFrame)
      if (readFrame) cancelAnimationFrame(readFrame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      window.removeEventListener('pointerdown', prime)
      window.removeEventListener('touchend', prime)
      video.removeEventListener('loadedmetadata', onLoadedMetadata)
      video.removeEventListener('seeked', reveal)

      try {
        video.pause()
      } catch {
        // Ignore pause errors during teardown.
      }

      if (objectURL) {
        try {
          video.removeAttribute('src')
          video.load()
        } catch {
          // Ignore teardown errors.
        }

        URL.revokeObjectURL(objectURL)
        objectURL = null
      }
    }
  }, [study.slug, reduced, steps.length])

  const jumpToStep = (index: number) => {
    const track = trackRef.current

    if (!track || steps.length === 0) return

    const top = track.getBoundingClientRect().top + window.scrollY
    const travel = Math.max(track.offsetHeight - window.innerHeight, 1)
    const p = (index + 0.5) / steps.length

    scrollPageTo(top + p * travel)
  }

  return (
    <div ref={trackRef} className='cs-scrub-track'>
      <div className='cs-scrub-stage' data-sc-verify-state={verifyState}>
        <div className='cs-scrub-shell'>
          <div className='min-w-0'>
            <div className='cs-scrub-head'>
              <span>Scroll-scrubbed walkthrough</span>
              <span>Silent reel · scrubbed by scroll</span>
            </div>

            <div className='cs-scrub-viewport' data-painted={painted || undefined}>
              <img src={poster} alt='' width={1280} height={720} className='cs-scrub-poster' />
              <video
                ref={videoRef}
                muted
                playsInline
                preload='none'
                aria-label={`Scroll-scrubbed walkthrough of ${study.title ?? study.slug}`}
                className='cs-scrub-video'
              />
            </div>

            <div className='cs-scrub-progress' aria-hidden='true'>
              <i ref={barRef} style={{ transform: 'scaleX(0)' }} />
            </div>
          </div>

          <aside className='cs-scrub-rail' aria-label='Run log steps'>
            <div>
              <p className='cs-scrub-rail-head'>
                {timed && log?.ranOn ? (
                  <>
                    <span>
                      Test run · {formatRunDate(log.ranOn)}
                      {log.scope ? ` · ${log.scope}` : ''}
                    </span>
                    {log.total !== undefined && <b>{log.total.toFixed(1)} s</b>}
                  </>
                ) : (
                  <span>How a run goes</span>
                )}
              </p>

              <ol className='cs-scrub-steps'>
                {steps.map((step, index) => {
                  const state = index === activeStep ? 'on' : index < activeStep ? 'past' : 'next'

                  return (
                    <li key={step.label}>
                      <button
                        type='button'
                        className='cs-scrub-step'
                        data-state={state}
                        aria-current={state === 'on' ? 'step' : undefined}
                        onClick={() => jumpToStep(index)}
                      >
                        <span className='cs-scrub-step-t'>
                          {step.t !== undefined ? `${step.t.toFixed(1)} s` : <span className='cs-scrub-dot' aria-hidden='true' />}
                        </span>
                        <span>{step.label}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </div>

            <p className='cs-scrub-hint'>
              Scroll through the walkthrough or click any step to jump. Switch to Live film for the animated explainer,
              or Workflow to inspect the diagram.
            </p>
          </aside>
        </div>
      </div>
    </div>
  )
}
