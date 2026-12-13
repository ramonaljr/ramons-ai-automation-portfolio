'use client'

import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'

import { ArrowRight, Check, MessageSquare } from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { WaitingItem, WaitingOnYou } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'

import { useMissionControl } from '../mission-control-context'
import { isNotApplied, requestAlwaysOn, type ResourceState } from './always-on-api'
import { ANSWER_MAX_CHARS, waitingKindLabel } from './always-on-format'

import './always-on.css'

// One shared copy of GET /api/mission-control/waiting: the header count and the Overview queue read the
// same answer, so the number in the header always matches the list it opens.
let shared: ResourceState<WaitingOnYou> = { status: 'loading', data: null, error: '' }
const listeners = new Set<() => void>()
let inflight: Promise<void> | null = null
let again = false
let loadedAt = 0

function publish(next: ResourceState<WaitingOnYou>) {
  shared = next
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

/** Loads the queue; several callers at once share one request, and a forced reload runs after it. */
export function reloadWaiting(force = false): Promise<void> {
  if (inflight) {
    if (force) again = true

    return inflight
  }

  if (!force && Date.now() - loadedAt < 1_500) return Promise.resolve()

  inflight = (async () => {
    try {
      publish({ status: 'ready', data: await requestAlwaysOn<WaitingOnYou>('/api/mission-control/waiting'), error: '' })
    } catch (cause) {
      if (isNotApplied(cause)) publish({ status: 'unavailable', data: null, error: '' })
      else {
        const error = cause instanceof Error ? cause.message : 'Waiting on you is unavailable right now.'

        publish(shared.data ? { ...shared, error } : { status: 'error', data: null, error })
      }
    } finally {
      loadedAt = Date.now()
      inflight = null

      if (again) {
        again = false
        void reloadWaiting(true)
      }
    }
  })()

  return inflight
}

/** The Waiting on you queue, refreshed whenever missions or approvals change on the dashboard. */
export function useWaitingOnYou() {
  const { missionsData, actionsInbox } = useMissionControl()
  const state = useSyncExternalStore(
    subscribe,
    () => shared,
    () => shared
  )

  const signature = useMemo(
    () =>
      [
        (missionsData?.missions ?? []).map(m => `${m.id}:${m.version}`).join(','),
        (actionsInbox?.actions ?? []).map(a => `${a.id}:${a.status}`).join(',')
      ].join('|'),
    [missionsData, actionsInbox]
  )

  useEffect(() => {
    void reloadWaiting()
  }, [signature])

  return { ...state, reload: () => reloadWaiting(true) }
}

function QuestionCard({ item, onAnswered }: { item: WaitingItem; onAnswered: (text: string) => void }) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState<string | null>(null)
  const [error, setError] = useState('')

  async function answer(value: string) {
    const trimmed = value.trim()

    if (!trimmed || sending) return
    setSending(trimmed)
    setError('')

    try {
      await requestAlwaysOn('/api/mission-control/waiting', { action: 'answer', requestId: item.id, answer: trimmed })
      setText('')
      onAnswered(item.question ?? item.title ?? 'your question')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The answer could not be saved.')
    } finally {
      setSending(null)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    void answer(text)
  }

  return (
    <div className='mc-ao-question'>
      <p className='mc-ao-question-text'>{item.question || item.title}</p>
      {item.context && <p className='mc-ao-row-note'>{item.context}</p>}
      {item.options && item.options.length > 0 && (
        <div className='mc-ao-options' role='group' aria-label='Answer options'>
          {item.options.map(option => (
            <button
              key={option}
              type='button'
              className='mc-btn-secondary'
              disabled={Boolean(sending)}
              onClick={() => void answer(option)}
            >
              {sending === option ? 'Sending…' : option}
            </button>
          ))}
        </div>
      )}
      <form className='mc-ao-answer' onSubmit={submit}>
        <input
          value={text}
          maxLength={ANSWER_MAX_CHARS}
          onChange={event => setText(event.target.value)}
          placeholder={item.options?.length ? 'Or write your own answer' : 'Write your answer'}
          aria-label={`Answer to: ${item.question ?? item.title ?? 'question'}`}
          disabled={Boolean(sending)}
        />
        <button type='submit' className='mc-btn-primary' disabled={Boolean(sending) || !text.trim()}>
          {sending && sending === text.trim() ? 'Sending…' : 'Send answer'}
        </button>
      </form>
      <p className='mc-ao-help'>Hermes resumes this step with your answer.</p>
      {error && (
        <p className='mc-ao-error' role='alert'>
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Questions Hermes asked, actions waiting for approval and steps waiting for review, oldest first.
 * Questions are answered here; approvals and reviews open the existing approval and review screens.
 */
export function WaitingOnYouPanel({
  onOpenMission
}: {
  onOpenMission: (missionId: string, tab: 'missions' | 'approvals') => void
}) {
  const { status, data, error, reload } = useWaitingOnYou()
  const [receipt, setReceipt] = useState('')
  const [nowMs, setNowMs] = useState(0)

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [])

  // Before the database update the old card below still lists approvals and reviews, so one line is enough.
  if (status === 'unavailable') {
    return (
      <section className='aos-card mc-ao-card mc-ao-card-quiet' aria-label='Waiting on you'>
        <p className='mc-ao-muted'>
          Questions from Hermes: not switched on yet. Approvals and reviews are listed below.
        </p>
      </section>
    )
  }

  const items = data?.items ?? []

  return (
    <section className='aos-card mc-ao-card' id='mc-waiting' aria-labelledby='mc-waiting-title'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>Needs you</span>
          <h2 id='mc-waiting-title'>Waiting on you</h2>
        </div>
        <span className='mc-pill' data-tone={items.length ? 'warn' : 'ok'}>
          {data ? `${data.count} waiting` : 'Checking'}
        </span>
      </header>

      {status === 'loading' && !data ? (
        <p className='mc-ao-muted'>Checking what needs you…</p>
      ) : status === 'error' && !data ? (
        <p className='mc-ao-muted'>{error}</p>
      ) : items.length === 0 ? (
        <p className='mc-ao-muted'>Nothing waiting on you. Questions, approvals and reviews land here.</p>
      ) : (
        <ul className='mc-ao-list'>
          {items.map(item => (
            <li key={`${item.kind}-${item.id}`} className='mc-ao-row'>
              <div className='mc-ao-row-head'>
                <span className='aos-ops-kind' data-kind={item.kind === 'action' ? 'approval' : item.kind}>
                  {item.kind === 'question' && <MessageSquare size={11} aria-hidden='true' />}
                  {waitingKindLabel(item.kind)}
                </span>
                <span className='mc-ao-row-meta'>
                  {[item.missionTitle, item.client, item.assignee ? `@${item.assignee}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                <span className='mc-ao-row-meta'>
                  {item.expiresAt && nowMs > 0
                    ? `Expires ${formatCountdown(item.expiresAt, nowMs)}`
                    : `Since ${formatStamp(item.createdAt)}`}
                </span>
              </div>

              {item.kind === 'question' ? (
                <QuestionCard
                  item={item}
                  onAnswered={question => {
                    setReceipt(`Answer sent: ${question}`.slice(0, 200))
                    window.dispatchEvent(new Event('mc-missions-changed'))
                    void reload()
                  }}
                />
              ) : (
                <div className='mc-ao-row-main'>
                  <div className='mc-ao-row-body'>
                    <strong>{item.title || (item.kind === 'action' ? 'Action to approve' : 'Step to review')}</strong>
                    {item.kind === 'action' && item.actionType && (
                      <span className='mc-ao-row-note'>{item.actionType.replaceAll('_', ' ')}</span>
                    )}
                    {item.context && <span className='mc-ao-row-note'>{item.context}</span>}
                  </div>
                  {item.missionId && (
                    <button
                      type='button'
                      className='mc-inline-open-btn'
                      onClick={() =>
                        onOpenMission(item.missionId as string, item.kind === 'action' ? 'approvals' : 'missions')
                      }
                    >
                      {item.kind === 'action' ? 'Open approval' : 'Open review'}{' '}
                      <ArrowRight size={12} aria-hidden='true' />
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {status === 'ready' && error && <p className='mc-ao-error'>{error}</p>}
      {receipt && (
        <div className='mc-settled-receipt' role='status'>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Check size={14} aria-hidden='true' />
            {receipt}
          </span>
          <button type='button' className='mc-inline-open-btn' onClick={() => setReceipt('')}>
            Dismiss
          </button>
        </div>
      )}
    </section>
  )
}
