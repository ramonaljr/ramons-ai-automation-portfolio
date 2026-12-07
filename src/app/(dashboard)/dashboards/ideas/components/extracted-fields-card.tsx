'use client'

import { useState } from 'react'

export type ExtractedFieldItem = {
  label: string
  value: string
  confidence: number
}

export type ExtractedChoice = {
  id: string
  label: string
  detail: string
}

export function ExtractedFieldsCard({
  title,
  sourceLabel,
  fields,
  choicePrompt,
  choices
}: {
  title: string
  sourceLabel: string
  fields: ExtractedFieldItem[]
  choicePrompt?: string
  choices?: ExtractedChoice[]
}) {
  const [picked, setPicked] = useState<string | null>(choices?.[0]?.id ?? null)

  if (fields.length === 0) return null

  return (
    <section className='ideas-extracted-card' aria-label={title}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <strong style={{ fontSize: 14 }}>{title}</strong>
        <span className='ideas-pill'>{sourceLabel}</span>
      </div>

      <dl className='ideas-extracted-dl'>
        {fields.map(field => {
          const lowConf = field.confidence < 85

          return (
            <div key={field.label} className='ideas-extracted-row'>
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
              <span className='ideas-conf-pill' data-low={lowConf ? 'true' : undefined}>
                {field.confidence}%
              </span>
            </div>
          )
        })}
      </dl>

      {choices && choices.length > 0 && (
        <div className='ideas-pick-box'>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ideas-warn, #d97706)' }}>
            {choicePrompt || 'Pick one'}
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {choices.map(choice => (
              <button
                key={choice.id}
                type='button'
                className={picked === choice.id ? 'ideas-pill ideas-pill-ok' : 'ideas-pill'}
                aria-pressed={picked === choice.id}
                onClick={() => setPicked(choice.id)}
                style={{ cursor: 'pointer' }}
              >
                <strong>{choice.label}</strong>
                {choice.detail ? ` · ${choice.detail}` : ''}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
