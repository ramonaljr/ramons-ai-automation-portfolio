'use client'

import type { IdeasSection } from '@/lib/ideas/types'

const BUSINESS_STAGES = [
  { id: 'check', label: 'Market Check' },
  { id: 'pains', label: 'Pains (Gate 1)' },
  { id: 'ideate', label: 'Ideate' },
  { id: 'judge', label: 'Judge (Gate 2)' },
  { id: 'refine', label: 'Refine' },
  { id: 'done', label: 'Done' }
]

const AUTO2_STAGES = [
  { id: 'intake', label: 'Intake' },
  { id: 'auto-map', label: 'Map' },
  { id: 'auto-diagnose', label: 'Diagnose (Gate 1)' },
  { id: 'auto-design', label: 'Design' },
  { id: 'auto-impact', label: 'Impact (Gate 2)' },
  { id: 'auto-briefs', label: 'Briefs' },
  { id: 'auto-exports', label: 'Exports' },
  { id: 'done', label: 'Done' }
]

export function StageBar({
  section,
  stage,
  status
}: {
  section: IdeasSection
  stage: string
  status: string
}) {
  const stages = section === 'automation' ? AUTO2_STAGES : BUSINESS_STAGES
  const currentIdx = stages.findIndex((s) => s.id === stage)

  return (
    <ol className='ideas-stagebar' aria-label='Pipeline stages'>
      {stages.map((item, idx) => {
        const isDone = status === 'done' || (currentIdx >= 0 && idx < currentIdx)
        const isCurrent = status !== 'done' && (idx === currentIdx || (currentIdx < 0 && idx === 0))

        return (
          <li
            key={item.id}
            data-done={isDone ? 'true' : 'false'}
            aria-current={isCurrent ? 'step' : undefined}
          >
            <span>{isDone ? '✓' : idx + 1}.</span>
            <span>{item.label}</span>
          </li>
        )
      })}
    </ol>
  )
}
