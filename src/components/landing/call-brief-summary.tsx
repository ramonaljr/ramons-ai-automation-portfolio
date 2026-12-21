'use client'

import './call-brief.css'

import { useState } from 'react'

import { Check, Copy, Download } from 'lucide-react'

import { useCallBrief } from '@/components/landing/call-brief-context'
import { ICON_STROKE } from '@/components/landing/motion'
import { countBriefItems, formatCallBriefMarkdown } from '@/lib/call-brief'

const fmtCurrency = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

/**
 * Resolved Call Brief ledger docked inside ContactSection and /contact.
 * Renders nothing until the visitor has picked a task, adjusted the calculator,
 * or bookmarked a system.
 */
export function CallBriefSummary() {
  const brief = useCallBrief()
  const [copied, setCopied] = useState(false)

  const count = countBriefItems(brief)

  if (count === 0) return null

  const markdown = formatCallBriefMarkdown(brief)

  const onDownload = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = 'automation-call-brief.md'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(markdown)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard blocked in some contexts; download remains available.
    }
  }

  return (
    <div className='brief-summary' aria-live='polite'>
      <div className='brief-summary-head'>
        <p>
          <span className='brief-pill-dot' aria-hidden='true' />
          Your call brief · ready to bring
        </p>
      </div>

      <ul className='brief-list'>
        {brief.selectedTask && (
          <li className='brief-row'>
            <div>
              <span className='brief-row-label'>Weekly bottleneck</span>
              <span className='brief-row-value'>{brief.selectedTask.title}</span>
              <span className='brief-row-sub'>
                {brief.selectedTask.perWeek} {brief.selectedTask.unit}/week · ~{brief.selectedTask.handHoursWeek.toFixed(1)} h by hand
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
              <span className='brief-row-label'>Calculator estimate</span>
              <span className='brief-row-value'>
                ~{Math.round(brief.savings.hoursBackMonth)} h/mo back · ~{fmtCurrency(brief.savings.savedYear)}/yr
              </span>
              <span className='brief-row-sub'>
                {brief.savings.people} {brief.savings.people === 1 ? 'person' : 'people'} x {brief.savings.hours} h/wk
                at {fmtCurrency(brief.savings.rate)}/hr (60% planning assumption)
              </span>
            </div>
          </li>
        )}

        {brief.savedProjects.map(project => (
          <li key={project.slug} className='brief-row'>
            <div>
              <span className='brief-row-label'>Bookmarked build</span>
              <span className='brief-row-value'>{project.title}</span>
              {project.platform && (
                <span className='brief-row-sub'>
                  {project.platform}
                  {project.outcome ? ` · ${project.outcome}` : ''}
                </span>
              )}
            </div>
            <button type='button' className='brief-remove' onClick={() => brief.removeProject(project.slug)}>
              Remove
            </button>
          </li>
        ))}
      </ul>

      <div className='brief-summary-actions'>
        <button type='button' className='brief-btn' data-tone='primary' onClick={onDownload}>
          <Download size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
          Download brief (.md)
        </button>
        <button type='button' className='brief-btn' onClick={onCopy}>
          {copied ? (
            <>
              <Check size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
              Copied
            </>
          ) : (
            <>
              <Copy size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
              Copy
            </>
          )}
        </button>
        <button type='button' className='brief-btn-quiet' onClick={brief.clearBrief}>
          Clear
        </button>
      </div>
    </div>
  )
}
