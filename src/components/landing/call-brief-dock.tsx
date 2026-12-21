'use client'

import './call-brief.css'

import { useEffect, useRef, useState } from 'react'

import { usePathname } from 'next/navigation'
import { ArrowRight, FileText, X } from 'lucide-react'

import { useCallBrief } from '@/components/landing/call-brief-context'
import { ICON_STROKE } from '@/components/landing/motion'
import { countBriefItems } from '@/lib/call-brief'

const fmtCurrency = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

/**
 * Floating bottom-left Call Brief pill (opposite ChatWidget bottom-right).
 * Stays hidden when empty, while #contact is on screen (where the full ledger
 * docks), or while a full-screen dialog covers the page (`data-covered`).
 */
export function CallBriefDock() {
  const brief = useCallBrief()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [atContact, setAtContact] = useState(false)
  const [covered, setCovered] = useState(false)
  const pillRef = useRef<HTMLButtonElement>(null)
  const dockRef = useRef<HTMLDivElement>(null)

  const count = countBriefItems(brief)
  const contactHref = pathname === '/' ? '#contact' : '/contact'

  useEffect(() => {
    const syncCovered = () => setCovered(document.documentElement.hasAttribute('data-covered'))

    syncCovered()
    const mo = new MutationObserver(syncCovered)

    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-covered'] })

    return () => mo.disconnect()
  }, [])

  useEffect(() => {
    const el = document.getElementById('contact')

    if (!el) return

    const io = new IntersectionObserver(
      ([entry]) => setAtContact(Boolean(entry?.isIntersecting)),
      { threshold: 0.08 }
    )

    io.observe(el)

    return () => io.disconnect()
  }, [pathname])

  useEffect(() => {
    if (!open) return

    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      pillRef.current?.focus()
    }

    const onPointer = (event: PointerEvent) => {
      if (!dockRef.current?.contains(event.target as Node)) setOpen(false)
    }

    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)

    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  if (count === 0) return null

  const hidden = covered || (pathname === '/' && atContact) || pathname === '/contact'

  return (
    <div ref={dockRef} className='brief-dock' data-hidden={hidden || undefined}>
      {open && !hidden && (
        <div id='call-brief-popover' className='brief-popover' role='region' aria-label='Your call brief'>
          <div className='brief-pop-head'>
            <span className='brief-pop-title'>Call brief · {count}</span>
            <button
              type='button'
              className='brief-icon-btn'
              aria-label='Close call brief'
              onClick={() => {
                setOpen(false)
                pillRef.current?.focus()
              }}
            >
              <X size={15} strokeWidth={ICON_STROKE} aria-hidden='true' />
            </button>
          </div>

          <ul className='brief-list'>
            {brief.selectedTask && (
              <li className='brief-row'>
                <div>
                  <span className='brief-row-label'>Bottleneck</span>
                  <span className='brief-row-value'>{brief.selectedTask.title}</span>
                  <span className='brief-row-sub'>
                    {brief.selectedTask.perWeek} {brief.selectedTask.unit}/week
                  </span>
                </div>
                <button type='button' className='brief-remove' onClick={() => brief.setTask(null)}>
                  Remove
                </button>
              </li>
            )}

            {brief.savings?.customized && (
              <li className='brief-row'>
                <div>
                  <span className='brief-row-label'>Estimate</span>
                  <span className='brief-row-value'>
                    ~{Math.round(brief.savings.hoursBackMonth)} h/mo back
                  </span>
                  <span className='brief-row-sub'>
                    ~{fmtCurrency(brief.savings.savedYear)}/yr (60% planning figure)
                  </span>
                </div>
              </li>
            )}

            {brief.savedProjects.map(project => (
              <li key={project.slug} className='brief-row'>
                <div>
                  <span className='brief-row-label'>Saved system</span>
                  <span className='brief-row-value'>{project.title}</span>
                  {project.platform && <span className='brief-row-sub'>{project.platform}</span>}
                </div>
                <button type='button' className='brief-remove' onClick={() => brief.removeProject(project.slug)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>

          <div className='brief-pop-actions'>
            <button type='button' className='brief-remove' onClick={() => { brief.clearBrief(); setOpen(false) }}>
              Clear all
            </button>
            <a href={contactHref} className='brief-jump' onClick={() => setOpen(false)}>
              Review &amp; book
              <ArrowRight size={13} strokeWidth={ICON_STROKE} aria-hidden='true' />
            </a>
          </div>
        </div>
      )}

      <button
        ref={pillRef}
        type='button'
        className='brief-pill'
        aria-expanded={open && !hidden}
        aria-controls='call-brief-popover'
        onClick={() => setOpen(value => !value)}
      >
        <span className='brief-pill-dot' aria-hidden='true' />
        <FileText size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
        <span className='hidden sm:inline'>Call brief</span>
        <span className='sm:hidden'>Brief</span>
        <span className='brief-pill-count'>{count}</span>
      </button>
    </div>
  )
}
