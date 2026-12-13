'use client'

import { useState } from 'react'

import { ArrowRight, RefreshCw, RotateCcw } from 'lucide-react'

import type { InboxItem, InboxSnapshot, InboxStatus } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'

import { requestAlwaysOn, useAlwaysOnResource } from './always-on-api'
import { inboxBatchNote, inboxKindLabel, inboxStatusLabel } from './always-on-format'

import './always-on.css'

const countOrder: InboxStatus[] = ['pending', 'done', 'skipped', 'failed']

/**
 * The event inbox: Ask Hermes questions, new leads, client emails and n8n failures as they arrive, before
 * Hermes turns them into missions. Read-only apart from Retry on failed rows.
 */
export function InboxPanel({
  refreshKey,
  onOpenMission
}: {
  refreshKey: string
  onOpenMission: (missionId: string) => void
}) {
  const { status, data, error, reload } = useAlwaysOnResource<InboxSnapshot>('/api/mission-control/inbox', refreshKey)

  const [retrying, setRetrying] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  async function retry(item: InboxItem) {
    if (retrying) return
    setRetrying(item.id)
    setActionError('')

    try {
      await requestAlwaysOn('/api/mission-control/inbox', { action: 'retry', id: item.id })
      await reload()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'The item could not be retried.')
    } finally {
      setRetrying(null)
    }
  }

  const enabled = data?.settings.inboxEnabled ?? false
  const items = data?.items ?? []

  return (
    <section className='aos-card mc-ao-card' aria-labelledby='mc-ao-inbox-title'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>Event inbox</span>
          <h2 id='mc-ao-inbox-title'>Inbox</h2>
        </div>
        {status !== 'unavailable' && (
          <button type='button' className='aos-link-btn' onClick={() => void reload()} aria-label='Refresh the inbox'>
            <RefreshCw size={13} aria-hidden='true' /> Refresh
          </button>
        )}
      </header>

      {status === 'unavailable' ? (
        <p className='mc-ao-muted'>Not switched on yet.</p>
      ) : status === 'loading' ? (
        <p className='mc-ao-muted'>Loading the inbox…</p>
      ) : status === 'error' ? (
        <p className='mc-ao-muted'>{error}</p>
      ) : (
        <>
          {!enabled && (
            <p className='mc-ao-muted'>
              The inbox is off, so Ask Hermes, new leads and n8n failures still go straight to missions. Turn it on in
              Schedule, Always-on.
            </p>
          )}

          {data && (enabled || items.length > 0) && (
            <dl className='mc-ao-counts'>
              {countOrder.map(key => (
                <div key={key} data-tone={key === 'failed' && data.counts[key] > 0 ? 'warn' : undefined}>
                  <dt>{inboxStatusLabel(key)}</dt>
                  <dd>{data.counts[key] ?? 0}</dd>
                </div>
              ))}
            </dl>
          )}

          {enabled && items.length === 0 && <p className='mc-ao-muted'>Nothing has arrived yet.</p>}

          {items.length > 0 && (
            <ul className='mc-ao-list mc-ao-scroll'>
              {items.map(item => {
                const batch = inboxBatchNote(item)

                return (
                  <li key={item.id} className='mc-ao-row'>
                    <div className='mc-ao-row-head'>
                      <span className='aos-ops-kind'>{inboxKindLabel(item.kind)}</span>
                      <span className='mc-pill' data-status={item.status}>
                        {inboxStatusLabel(item.status)}
                      </span>
                      {batch && <span className='mc-ao-row-meta'>{batch}</span>}
                      <time className='mc-ao-row-meta' dateTime={item.receivedAt}>
                        {formatStamp(item.receivedAt)}
                      </time>
                    </div>
                    <div className='mc-ao-row-main'>
                      <div className='mc-ao-row-body'>
                        <span className='mc-ao-row-summary'>{item.summary}</span>
                        {item.note && <span className='mc-ao-row-note'>{item.note}</span>}
                      </div>
                      <div className='mc-ao-row-actions'>
                        {item.status === 'failed' && (
                          <button
                            type='button'
                            className='mc-inline-approve-btn'
                            disabled={retrying === item.id}
                            onClick={() => void retry(item)}
                          >
                            <RotateCcw size={11} aria-hidden='true' /> {retrying === item.id ? 'Retrying…' : 'Retry'}
                          </button>
                        )}
                        {item.missionId && (
                          <button
                            type='button'
                            className='mc-inline-open-btn'
                            onClick={() => onOpenMission(item.missionId as string)}
                            title={item.missionTitle ?? 'Open the mission'}
                          >
                            {item.missionTitle ? 'Mission' : 'Open mission'} <ArrowRight size={12} aria-hidden='true' />
                          </button>
                        )}
                      </div>
                    </div>
                    {item.missionTitle && <span className='mc-ao-row-meta'>Mission: {item.missionTitle}</span>}
                  </li>
                )
              })}
            </ul>
          )}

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
