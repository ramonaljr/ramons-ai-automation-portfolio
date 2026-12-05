'use client'

import { useEffect, useState } from 'react'

import type { HermesWorkerDiagnostics, MissionControlOverview } from '@/lib/mission-control/types'
import { getSupabase } from '@/lib/supabase'

import { CompanyPerformance } from '../company-performance'
import { LiveMissions } from '../live-missions'

export type TodayViewProps = { overview: MissionControlOverview | null; connection: string }

export function TodayView({ connection, overview }: TodayViewProps) {
  const [runtime, setRuntime] = useState<HermesWorkerDiagnostics | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()

    async function load() {
      try {
        const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

        if (!token) throw new Error('Not signed in')

        const response = await fetch('/api/mission-control/runtime', {
          cache: 'no-store',
          signal: controller.signal,
          headers: { Authorization: 'Bearer ' + token }
        })

        if (!response.ok) throw new Error('Runtime unavailable')

        const data = (await response.json()) as HermesWorkerDiagnostics

        if (cancelled) return
        setRuntime(data)
        setFailed(data.status === 'unavailable')
      } catch {
        if (!cancelled) setFailed(true)
      }
    }

    void load()

    const timer = window.setInterval(() => void load(), 30_000)

    return () => {
      cancelled = true
      controller.abort()
      window.clearInterval(timer)
    }
  }, [])

  const profiles = runtime?.profiles ?? []

  return (
    <div className='mc-deck'>
      <div className='mc-deck-main'>
        <LiveMissions view='today' />
        <CompanyPerformance brief />
      </div>
      <aside className='mc-deck-rail' aria-label='Right now'>
        <section className='mc-panel' aria-labelledby='mc-rail-agents'>
          <div className='mc-panel-heading'>
            <div>
              <h3 id='mc-rail-agents'>Agents now</h3>
            </div>
          </div>
          {failed ? (
            <p className='mc-note'>Worker status unavailable</p>
          ) : !runtime ? (
            <p className='mc-note'>Loading</p>
          ) : profiles.length === 0 ? (
            <p className='mc-note'>No agent profiles reported.</p>
          ) : (
            <ul>
              {profiles.map(item => {
                const busy = item.active.length > 0

                return (
                  <li key={item.profile}>
                    <span className='mc-dot' data-tone={busy ? 'ok' : 'idle'} aria-hidden='true' />{' '}
                    <b>{item.profile}</b> <span>{busy ? item.active.length + ' running' : 'Idle'}</span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        {runtime?.dispatchPaused && (
          <section className='mc-panel' aria-labelledby='mc-rail-paused'>
            <div className='mc-panel-heading'>
              <div>
                <h3 id='mc-rail-paused'>Dispatch paused</h3>
              </div>
            </div>
            <p className='mc-note'>
              <span className='mc-dot' data-tone='warn' aria-hidden='true' /> New work is not being handed to agents.
            </p>
            <button type='button' onClick={() => window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'settings' }))}>
              Open settings
            </button>
          </section>
        )}
        <section className='mc-panel' aria-labelledby='mc-rail-connection'>
          <div className='mc-panel-heading'>
            <div>
              <h3 id='mc-rail-connection'>Connection</h3>
            </div>
          </div>
          <span className='mc-status' data-live={overview?.source === 'hermes' && !overview.stale} role='status'>
            <span aria-hidden='true' /> {connection}
          </span>
        </section>
      </aside>
    </div>
  )
}
