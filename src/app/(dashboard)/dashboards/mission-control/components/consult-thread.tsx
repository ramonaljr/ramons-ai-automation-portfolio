'use client'

import { useState } from 'react'

import { MessagesSquare } from 'lucide-react'

import type { Consult } from '@/lib/mission-control/consults'

import { cancelConsult } from './use-consults'

const statusLabel = { open: 'waiting for an answer', answered: 'answered', declined: 'no answer' } as const

// The consults this assignment asked (as the asking step) or answered (as the consult step), with
// the question, the recorded answer or the reason there is none, and an owner cancel for open ones.
export function ConsultThread({
  assignmentId,
  consults,
  onChanged
}: {
  assignmentId: string
  consults: Consult[]
  onChanged: () => void
}) {
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [error, setError] = useState('')

  const related = consults.filter(c => c.parentAssignmentId === assignmentId || c.childAssignmentId === assignmentId)

  if (!related.length) return null

  async function cancel(consultId: string) {
    setCancelling(consultId)
    setError('')
    const result = await cancelConsult(consultId)

    setCancelling(null)
    if (result.ok) onChanged()
    else setError(result.error ?? 'The consult could not be cancelled.')
  }

  return (
    <section className='mc-consult-thread' aria-label='Agent consults'>
      <strong className='mc-consult-title'>
        <MessagesSquare size={14} aria-hidden='true' /> Consults ({related.length})
      </strong>
      {related.map(c => {
        const asking = c.parentAssignmentId === assignmentId

        return (
          <div className='mc-consult-item' data-status={c.status} key={c.id}>
            <div className='mc-consult-head'>
              <span>
                {asking
                  ? `${c.askingProfile} asked ${c.targetProfile}`
                  : `${c.targetProfile} answering ${c.askingProfile}`}
              </span>
              <span className='mc-pill mc-pill-subtle'>{statusLabel[c.status]}</span>
            </div>
            <p className='mc-consult-question'>{c.question}</p>
            {c.answer && <p className='mc-consult-answer'>{c.answer}</p>}
            {c.declineReason && <p className='mc-consult-reason'>{c.declineReason}</p>}
            {c.status === 'open' && (
              <button
                type='button'
                className='mc-btn-ghost'
                disabled={cancelling !== null}
                onClick={() => void cancel(c.id)}
              >
                {cancelling === c.id ? 'Cancelling…' : 'Cancel consult'}
              </button>
            )}
          </div>
        )
      })}
      {error && (
        <p className='mc-note' role='alert'>
          {error}
        </p>
      )}
    </section>
  )
}
