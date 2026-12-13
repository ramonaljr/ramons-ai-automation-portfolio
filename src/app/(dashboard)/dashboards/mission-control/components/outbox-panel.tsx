'use client'

import { useEffect, useState } from 'react'

import { Bell, BellOff, RefreshCw } from 'lucide-react'

import type { OutboxItem, OutboxSnapshot } from '@/lib/mission-control/always-on-types'
import { formatClock, formatStamp } from '@/lib/mission-control/time'

import { requestAlwaysOn, useAlwaysOnResource } from './always-on-api'
import { isMuted, MUTE_MINUTES, outboxStatusLabel, weeklyActedLine } from './always-on-format'

import './always-on.css'

const todayOrder = ['queued', 'held', 'sent', 'failed'] as const

const priorityLabel = (priority: OutboxItem['priority']) =>
  priority === 'urgent' ? 'Urgent' : priority === 'low' ? 'Low' : 'Normal'

const channelLabel = (channel: OutboxItem['channel']) =>
  channel === 'slack' ? 'Slack' : channel === 'email_draft' ? 'Email draft' : channel === 'dashboard' ? 'Dashboard' : ''

/**
 * What Mission Control has told you today, or will: urgent Slack messages, digest items and client email
 * drafts. Mute pauses urgent messages for two hours; Cancel stops one queued item.
 */
export function OutboxPanel({ refreshKey }: { refreshKey: string }) {
  const { status, data, error, reload } = useAlwaysOnResource<OutboxSnapshot>('/api/mission-control/outbox', refreshKey)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [nowMs, setNowMs] = useState(0)

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [])

  async function command(key: string, body: object, failure: string) {
    if (busy) return
    setBusy(key)
    setActionError('')

    try {
      await requestAlwaysOn('/api/mission-control/outbox', body)
      await reload()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : failure)
    } finally {
      setBusy(null)
    }
  }

  const settings = data?.settings
  const muted = nowMs > 0 && isMuted(settings?.mutedUntil, nowMs)
  const items = data?.items ?? []

  return (
    <section className='aos-card mc-ao-card' aria-labelledby='mc-ao-outbox-title'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>Notifications</span>
          <h2 id='mc-ao-outbox-title'>Outbox</h2>
        </div>
        {status === 'ready' && (
          <button type='button' className='aos-link-btn' onClick={() => void reload()} aria-label='Refresh the outbox'>
            <RefreshCw size={13} aria-hidden='true' /> Refresh
          </button>
        )}
      </header>

      {status === 'unavailable' ? (
        <p className='mc-ao-muted'>Not switched on yet.</p>
      ) : status === 'loading' ? (
        <p className='mc-ao-muted'>Loading the outbox…</p>
      ) : status === 'error' || !data ? (
        <p className='mc-ao-muted'>{error || 'The outbox is unavailable right now.'}</p>
      ) : (
        <>
          {!settings?.outboxEnabled && (
            <p className='mc-ao-muted'>
              The outbox is off, so notifications are not queued. Turn it on in Schedule, Always-on.
            </p>
          )}

          <dl className='mc-ao-counts'>
            {todayOrder.map(key => (
              <div key={key} data-tone={key === 'failed' && data.today[key] > 0 ? 'warn' : undefined}>
                <dt>{key === 'held' ? 'Held' : outboxStatusLabel(key)} today</dt>
                <dd>{data.today[key] ?? 0}</dd>
              </div>
            ))}
          </dl>

          <div className='mc-ao-mute'>
            {muted ? (
              <>
                <span className='mc-ao-row-meta'>
                  <BellOff size={13} aria-hidden='true' /> Muted until {formatClock(settings?.mutedUntil, false)}
                </span>
                <button
                  type='button'
                  className='mc-btn-secondary'
                  disabled={Boolean(busy)}
                  onClick={() => void command('mute', { action: 'mute', minutes: 0 }, 'Could not unmute.')}
                >
                  <Bell size={14} aria-hidden='true' /> {busy === 'mute' ? 'Unmuting…' : 'Unmute'}
                </button>
              </>
            ) : (
              <>
                <span className='mc-ao-row-meta'>
                  Urgent items go to Slack as they happen; the rest wait for the digest.
                </span>
                <button
                  type='button'
                  className='mc-btn-secondary'
                  disabled={Boolean(busy)}
                  onClick={() =>
                    void command('mute', { action: 'mute', minutes: MUTE_MINUTES }, 'Could not mute notifications.')
                  }
                >
                  <BellOff size={14} aria-hidden='true' /> {busy === 'mute' ? 'Muting…' : 'Mute for 2 hours'}
                </button>
              </>
            )}
          </div>

          {items.length === 0 ? (
            <p className='mc-ao-muted'>Nothing queued or sent today.</p>
          ) : (
            <ul className='mc-ao-list mc-ao-scroll'>
              {items.map(item => (
                <li key={item.id} className='mc-ao-row'>
                  <div className='mc-ao-row-head'>
                    <span className='aos-ops-kind' data-kind={item.priority === 'urgent' ? 'approval' : undefined}>
                      {priorityLabel(item.priority)}
                    </span>
                    <span className='mc-pill' data-status={item.status === 'sent' ? 'completed' : item.status}>
                      {outboxStatusLabel(item.status)}
                    </span>
                    {channelLabel(item.channel) && <span className='mc-ao-row-meta'>{channelLabel(item.channel)}</span>}
                    <time className='mc-ao-row-meta' dateTime={item.sentAt ?? item.createdAt}>
                      {formatStamp(item.sentAt ?? item.createdAt)}
                    </time>
                  </div>
                  <div className='mc-ao-row-main'>
                    <div className='mc-ao-row-body'>
                      <strong>{item.title}</strong>
                      {item.error && <span className='mc-ao-row-note'>{item.error}</span>}
                    </div>
                    {item.status === 'queued' && (
                      <div className='mc-ao-row-actions'>
                        <button
                          type='button'
                          className='mc-inline-open-btn'
                          disabled={Boolean(busy)}
                          onClick={() =>
                            void command(item.id, { action: 'cancel', id: item.id }, 'The item could not be canceled.')
                          }
                        >
                          {busy === item.id ? 'Canceling…' : 'Cancel'}
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className='mc-ao-help'>{weeklyActedLine(data.week)}</p>

          {actionError && (
            <p className='mc-ao-error' role='alert'>
              {actionError}
            </p>
          )}
          {error && <p className='mc-ao-error'>{error}</p>}
        </>
      )}
    </section>
  )
}
