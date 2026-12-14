'use client'

import { useEffect, useState, type FormEvent } from 'react'

import { connectorLight, liveConnectorCount } from '@/lib/mission-control/connector-light'
import { parseRuntimeLimits, type RuntimeDispatchSettings } from '@/lib/mission-control/runtime-limits'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { useMissionControl } from './mission-control-context'

async function requestSettings(body?: RuntimeDispatchSettings, signal?: AbortSignal) {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  if (!token) throw new Error('Sign in to manage dispatch.')

  const response = await fetch('/api/mission-control/runtime', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  })

  const data = await response.json()

  if (!response.ok) throw new Error(data.error ?? 'Dispatch settings are unavailable.')
  if (!body && data.status === 'not_configured') throw new Error('Provision a Hermes worker to manage dispatch.')
  const settings = parseRuntimeLimits(data.settings)

  if (!settings) throw new Error('The dispatch settings store is unavailable.')

  return settings
}

export function RuntimeLimits() {
  const { runtime, actionsInbox } = useMissionControl()
  const [settings, setSettings] = useState<RuntimeDispatchSettings | null>(null)
  const [paused, setPaused] = useState(false)
  const [concurrency, setConcurrency] = useState('2')
  const [tokens, setTokens] = useState('')
  const [cost, setCost] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function applySettings(value: RuntimeDispatchSettings) {
    setSettings(value)
    setPaused(value.dispatchPaused)
    setConcurrency(String(value.maxConcurrent))
    setTokens(value.dailyTokenBudget === null ? '' : String(value.dailyTokenBudget))
    setCost(value.dailyCostBudgetUsd === null ? '' : String(value.dailyCostBudgetUsd))
  }

  useEffect(() => {
    const controller = new AbortController()

    void requestSettings(undefined, controller.signal)
      .then(value => {
        if (!controller.signal.aborted) applySettings(value)
      })
      .catch(cause => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : 'Dispatch settings are unavailable.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })

    return () => controller.abort()
  }, [])

  async function reload() {
    setBusy(true)
    setError('')
    setNotice('')

    try {
      applySettings(await requestSettings())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Dispatch settings are unavailable.')
    } finally {
      setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!settings || busy) return

    const draft = parseRuntimeLimits({
      revision: settings.revision,
      dispatchPaused: paused,
      maxConcurrent: Number(concurrency),
      dailyTokenBudget: tokens === '' ? null : Number(tokens),
      dailyCostBudgetUsd: cost === '' ? null : Number(cost)
    })

    setError('')
    setNotice('')

    if (!draft) {
      setError('Enter a concurrency from 1 to 5 and valid daily limits.')

      return
    }

    setBusy(true)

    try {
      applySettings(await requestSettings(draft))
      setNotice('Dispatch settings saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Dispatch settings could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className='mc-panel mc-live-section' aria-labelledby='mc-runtime-limits'>
      <h3 id='mc-runtime-limits'>Hermes dispatch limits</h3>
      {error && <p role='alert'>{error}</p>}
      {notice && <p role='status'>{notice}</p>}
      {settings ? (
        <form className='mc-live-form' onSubmit={save}>
          <label>
            Dispatch
            <select
              value={paused ? 'paused' : 'enabled'}
              disabled={busy}
              onChange={e => setPaused(e.target.value === 'paused')}
            >
              <option value='enabled'>Accept new leases</option>
              <option value='paused'>Pause new leases</option>
            </select>
          </label>
          <label>
            Max concurrent runs
            <input
              type='number'
              min={1}
              max={5}
              required
              value={concurrency}
              disabled={busy}
              onChange={e => setConcurrency(e.target.value)}
            />
          </label>
          <label>
            Daily token limit
            <input
              type='number'
              min={1}
              max={100_000_000_000}
              placeholder='No limit'
              value={tokens}
              disabled={busy}
              onChange={e => setTokens(e.target.value)}
            />
          </label>
          <label>
            Daily USD limit
            <input
              type='number'
              min={0.000001}
              max={1_000_000}
              step={0.000001}
              placeholder='No limit'
              value={cost}
              disabled={busy}
              onChange={e => setCost(e.target.value)}
            />
          </label>
          <div className='mc-live-actions mc-form-span-full'>
            <button type='submit' className='mc-btn-primary' disabled={busy}>
              Save limits
            </button>
            <button type='button' className='mc-btn-secondary' disabled={busy} onClick={() => void reload()}>
              Reload
            </button>
          </div>
        </form>
      ) : busy ? (
        <p role='status'>Loading dispatch settings…</p>
      ) : (
        <button type='button' className='mc-btn-secondary' onClick={() => void reload()}>
          Reload
        </button>
      )}
      {settings && (
        <p className='mc-note'>
          Pausing leaves current runs and recurring mission creation active. Daily limits use reported usage for the UTC
          day. With a daily limit, runs execute one at a time and missing usage pauses new leases.
        </p>
      )}

      <div className='mc-live-runtime-grid'>
        <div className='mc-live-runtime-card'>
          <div className='mc-live-runtime-head'>
            <strong>Live Hermes Profiles</strong>
            <span className='mc-pill mc-pill-subtle'>
              {runtime?.status ?? 'unavailable'} ·{' '}
              {runtime?.lastPollAt ? formatStamp(runtime.lastPollAt, true) : 'No poll yet'}
            </span>
          </div>
          {runtime?.profiles && runtime.profiles.length > 0 ? (
            <div className='mc-live-runtime-list'>
              {runtime.profiles.map(profile => (
                <div key={profile.profile} className='mc-live-runtime-row'>
                  <div>
                    <strong>{profile.profile}</strong>
                    <span>
                      {profile.lastCheck ?? 'unknown'} · {profile.active.length} active
                    </span>
                  </div>
                  <code>{profile.latest?.modelServed ?? 'No model reported'}</code>
                </div>
              ))}
            </div>
          ) : (
            <p className='mc-note'>No Hermes worker profiles reported yet.</p>
          )}
        </div>

        <div className='mc-live-runtime-card'>
          <div className='mc-live-runtime-head'>
            <strong>Server-Enforced Connector Gates</strong>
            <span className='mc-pill mc-pill-subtle'>
              {liveConnectorCount(actionsInbox?.connectors ?? [])}/{actionsInbox?.connectors?.length ?? 0} live
            </span>
          </div>
          {actionsInbox?.connectors && actionsInbox.connectors.length > 0 ? (
            <div className='mc-live-runtime-list'>
              {actionsInbox.connectors.map(connector => {
                const light = connectorLight(connector)

                return (
                  <div key={connector.actionType} className='mc-live-runtime-row'>
                    <div>
                      <strong>{connector.app}</strong>
                      <span>{connector.label}</span>
                    </div>
                    <span className='mc-pill' data-tone={light.tone} title={light.hint}>
                      {light.label}
                    </span>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className='mc-note'>No outbound connectors configured.</p>
          )}
          <p className='mc-note'>
            All outbound dispatches require owner approval on /api/mission-control/actions/authorize.
          </p>
        </div>
      </div>
    </section>
  )
}
