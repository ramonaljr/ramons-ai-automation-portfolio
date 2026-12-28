'use client'

import { useEffect, useMemo, useState } from 'react'

import { RefreshCw, Timer } from 'lucide-react'

import { formatCountdown } from '@/lib/mission-control/agentos-metrics'
import type { MissionTimer, TimersSnapshot } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'

import { useMissionControl } from '../mission-control-context'
import { requestAlwaysOn, useAlwaysOnResource } from './always-on-api'
import { createdByLabel, recurrenceLabel, timerKindLabel } from './always-on-format'

import './always-on.css'

const statusOrder: Record<MissionTimer['status'], number> = { pending: 0, fired: 1, canceled: 2 }

/** Follow-ups Hermes set and schedules that run from timers, with the next fire time in Manila time. */
export function TimersPanel({
  refreshKey,
  onOpenMission
}: {
  refreshKey: string
  onOpenMission?: (missionId: string) => void
}) {
  const { selectMission, liveTick } = useMissionControl()

  const { status, data, error, reload } = useAlwaysOnResource<TimersSnapshot>(
    '/api/mission-control/timers',
    `${refreshKey}:${liveTick}`
  )

  const [canceling, setCanceling] = useState<string | null>(null)
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null)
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

  const timers = useMemo(
    () =>
      [...(data?.timers ?? [])].sort(
        (a, b) => (statusOrder[a.status] ?? 3) - (statusOrder[b.status] ?? 3) || a.dueAt.localeCompare(b.dueAt)
      ),
    [data]
  )

  function openMission(missionId: string) {
    if (onOpenMission) {
      onOpenMission(missionId)

      return
    }

    selectMission(missionId)
    window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'tasks' }))
    window.setTimeout(() => window.dispatchEvent(new Event('mc-open-missions-tab')), 40)
  }

  async function cancel(timer: MissionTimer) {
    if (canceling) return
    setCanceling(timer.id)
    setActionError('')

    try {
      await requestAlwaysOn('/api/mission-control/timers', { action: 'cancel', id: timer.id })
      setConfirmCancelId(null)
      await reload()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'The timer could not be canceled.')
    } finally {
      setCanceling(null)
    }
  }

  return (
    <section className='mc-ops-card mc-ao-card' aria-labelledby='mc-ao-timers-title'>
      <div className='mc-sched-group-head'>
        <div>
          <span className='mc-ops-eyebrow'>Follow-ups and schedules</span>
          <h2 id='mc-ao-timers-title'>Timers</h2>
        </div>
        {status === 'ready' && (
          <button type='button' className='mc-ops-ghost-btn mc-ops-btn-sm' onClick={() => void reload()}>
            <RefreshCw size={14} aria-hidden='true' /> Refresh
          </button>
        )}
      </div>

      {status === 'unavailable' ? (
        <p className='mc-ao-muted'>Not switched on yet.</p>
      ) : status === 'loading' ? (
        <p className='mc-ao-muted'>Loading timers…</p>
      ) : status === 'error' ? (
        <p className='mc-ao-muted'>{error}</p>
      ) : timers.length === 0 ? (
        <p className='mc-ao-muted'>No timers yet. Follow-ups Hermes sets after a draft appear here.</p>
      ) : (
        <ul className='mc-ao-list'>
          {timers.map(timer => (
            <li key={timer.id} className='mc-ao-row' data-muted={timer.status !== 'pending' ? 'true' : undefined}>
              <div className='mc-ao-row-head'>
                <span className='aos-ops-kind'>
                  <Timer size={11} aria-hidden='true' /> {timerKindLabel(timer.kind)}
                </span>
                <span className='mc-pill' data-status={timer.status === 'fired' ? 'completed' : timer.status}>
                  {timer.status === 'pending' ? 'Waiting' : timer.status === 'fired' ? 'Fired' : 'Canceled'}
                </span>
                <span className='mc-ao-row-meta'>{recurrenceLabel(timer.recurrence)}</span>
                <span className='mc-ao-row-meta'>Set by {createdByLabel(timer.createdBy)}</span>
              </div>
              <div className='mc-ao-row-main'>
                <div className='mc-ao-row-body'>
                  <strong>{timer.title}</strong>
                  <span className='mc-ao-row-note'>
                    {timer.status === 'pending' ? 'Next: ' : 'Due: '}
                    <time dateTime={timer.dueAt}>{formatStamp(timer.dueAt)}</time>
                    {timer.status === 'pending' && nowMs > 0 ? ` (${formatCountdown(timer.dueAt, nowMs)})` : ''}
                    {timer.firedCount > 0
                      ? ` · fired ${timer.firedCount} time${timer.firedCount === 1 ? '' : 's'}`
                      : ''}
                  </span>
                  {timer.note && <span className='mc-ao-row-note'>{timer.note}</span>}
                  {timer.missionId && (
                    <button
                      type='button'
                      className='mc-sched-mission-link'
                      onClick={() => openMission(timer.missionId as string)}
                    >
                      {timer.missionTitle ? `Mission: ${timer.missionTitle}` : 'Open mission'}
                    </button>
                  )}
                </div>
                {timer.status === 'pending' && (
                  <div className='mc-ao-row-actions'>
                    {confirmCancelId === timer.id ? (
                      <>
                        <button
                          type='button'
                          className='mc-inline-approve-btn'
                          disabled={canceling === timer.id}
                          onClick={() => void cancel(timer)}
                        >
                          {canceling === timer.id ? 'Canceling…' : 'Confirm cancel'}
                        </button>
                        <button
                          type='button'
                          className='mc-inline-open-btn'
                          disabled={canceling === timer.id}
                          onClick={() => setConfirmCancelId(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type='button'
                        className='mc-ops-ghost-btn mc-ops-btn-sm'
                        disabled={Boolean(canceling)}
                        onClick={() => setConfirmCancelId(timer.id)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {actionError && (
        <p className='mc-ao-error' role='alert'>
          {actionError}
        </p>
      )}
      {status === 'ready' && error && <p className='mc-ao-error'>{error}</p>}
    </section>
  )
}
