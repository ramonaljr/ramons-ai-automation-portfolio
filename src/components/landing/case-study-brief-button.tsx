'use client'

import './call-brief.css'

import { Bookmark, Check } from 'lucide-react'

import { useCallBrief } from '@/components/landing/call-brief-context'
import { ICON_STROKE } from '@/components/landing/motion'
import { isProjectInBrief, type BriefProject } from '@/lib/call-brief'

export function CaseStudyBriefButton({
  project,
  className = '',
  compact = false
}: {
  project: BriefProject
  className?: string
  compact?: boolean
}) {
  const brief = useCallBrief()
  const saved = isProjectInBrief(brief, project.slug)

  return (
    <button
      type='button'
      aria-pressed={saved}
      className={`brief-save-btn ${className}`}
      onClick={event => {
        event.stopPropagation()
        brief.toggleProject(project)
      }}
    >
      {saved ? (
        <>
          <Check size={12} strokeWidth={ICON_STROKE} aria-hidden='true' />
          {compact ? 'In brief' : 'In call brief'}
        </>
      ) : (
        <>
          <Bookmark size={12} strokeWidth={ICON_STROKE} aria-hidden='true' />
          {compact ? 'Brief' : 'Add to call brief'}
        </>
      )}
    </button>
  )
}
