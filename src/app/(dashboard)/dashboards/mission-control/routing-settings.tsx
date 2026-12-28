'use client'

import { useEffect, useState } from 'react'

import { getSupabase } from '@/lib/supabase'

import { emitMcToast, McToggleSwitch } from './components/tokari-ui'

async function requestRouting(body?: { autoAcceptRoutePlan: boolean }, signal?: AbortSignal) {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  if (!token) throw new Error('Sign in to manage routing.')

  const response = await fetch('/api/mission-control/routing', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  })

  const data = await response.json()

  if (!response.ok) throw new Error(data.error ?? 'Routing settings are unavailable.')
  if (typeof data.settings?.autoAcceptRoutePlan !== 'boolean') throw new Error('Routing settings are unavailable.')

  return data.settings.autoAcceptRoutePlan as boolean
}

export function RoutingSettings() {
  const [autoAccept, setAutoAccept] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    void requestRouting(undefined, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) setAutoAccept(value)
      })
      .catch(cause => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : 'Routing settings are unavailable.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })

    return () => controller.abort()
  }, [])

  async function change(next: boolean) {
    if (busy) return
    setBusy(true)
    setError('')

    try {
      const saved = await requestRouting({ autoAcceptRoutePlan: next })

      setAutoAccept(saved)
      emitMcToast(
        saved ? 'Auto-accept enabled for validated Miku plans.' : 'Auto-accept disabled. Plans will wait for review.',
        'ok'
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Routing settings could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className='mc-panel mc-live-section' aria-labelledby='mc-routing-settings'>
      <h3 id='mc-routing-settings'>Miku plan routing</h3>
      {error && <p role='alert'>{error}</p>}
      {autoAccept === null ? (
        busy && <p role='status'>Loading routing settings…</p>
      ) : (
        <McToggleSwitch
          checked={autoAccept}
          disabled={busy}
          label='Accept Miku’s plan automatically when it passes validation'
          onChange={next => void change(next)}
        />
      )}
      <p className='mc-note'>
        Nash, Chief of Staff, first sharpens your request into a brief; Miku, Orchestrator, plans from it. Off by
        default: you review each plan and replan. When on, the database accepts a plan only if every profile is
        on the internal roster, it has 1 to 5 steps, titles and instructions stay within their limits, and each step
        depends only on earlier steps. Anything else waits for you. A plan never authorizes an external action, and
        every review, approval and outbound gate still applies.
      </p>
    </section>
  )
}
