'use client'

import { Progress } from '@/components/ui/progress'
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

export function getStageProgress(section: IdeasSection, stage: string, status: string) {
  const stages = section === 'automation' ? AUTO2_STAGES : BUSINESS_STAGES
  const currentIdx = stages.findIndex((s) => s.id === stage)
  const total = stages.length
  const step = status === 'done' ? total : currentIdx >= 0 ? currentIdx + 1 : 1
  const current = stages[step - 1] ?? stages[0]

  const tone: 'accent' | 'success' | 'danger' =
    status === 'done' ? 'success' : status === 'failed' || status === 'cancelled' ? 'danger' : 'accent'

  return { stages, currentIdx, step, total, label: current?.label ?? 'Queued', tone }
}

export function StageBar({
  section,
  stage,
  status
}: {
  section: IdeasSection
  stage: string
  status: string
}) {
  const { stages, currentIdx, step, total, label, tone } = getStageProgress(section, stage, status)

  return (
    <div className='ideas-stagebar-wrap'>
      <div className='ideas-stagebar-head'>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            className={`ideas-pill ${
              tone === 'success' ? 'ideas-pill-ok' : tone === 'danger' ? 'ideas-pill-err' : 'ideas-pill-bronze'
            }`}
          >
            Step {step} of {total}
          </span>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ideas-ink-2)' }}>{label}</span>
        </div>
        <span style={{ fontSize: 12, fontVariantNumeric: 'tabular-nums', color: 'var(--ideas-ink-3)' }}>
          {Math.round((step / total) * 100)}%
        </span>
      </div>

      <Progress
        value={step}
        max={total}
        type='bar'
        tone={tone}
        size='sm'
        showValue={false}
        aria-label={`Pipeline progress: Step ${step} of ${total} (${label})`}
      />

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
    </div>
  )
}
