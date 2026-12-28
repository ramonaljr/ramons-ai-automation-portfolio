'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'

import { Copy, KeyRound } from 'lucide-react'

import { intakeSources, type IntakeKey, type IntakeSource } from '@/lib/mission-control/events'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import './intake-keys.css'

async function call<T>(body?: object, signal?: AbortSignal): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch('/api/mission-control/intake-keys', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
    headers: { Authorization: `Bearer ${token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) throw new Error((data as { error?: string }).error || 'Intake keys are unavailable.')

  return data as T
}

const sourceLabel: Record<IntakeSource, string> = {
  crm: 'CRM',
  clickup: 'ClickUp',
  service: 'Service desk',
  incident: 'Incidents',
  billing: 'Billing',
  esign: 'E-signature',
  onboarding: 'Onboarding forms',
  sales: 'Sales calls',
  support: 'Support tickets',
  outbox: 'Outbox dispatcher (n8n)'
}

/** Owner panel to make and revoke the keys n8n and other apps use to send business events. */
export function IntakeKeysPanel() {
  const [keys, setKeys] = useState<IntakeKey[]>([])
  const [available, setAvailable] = useState(true)
  const [fresh, setFresh] = useState<{ key: string; source: IntakeSource } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null)

  const [selectedSource, setSelectedSource] = useState<IntakeSource>('crm')

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await call<{ keys: IntakeKey[]; available: boolean }>(undefined, signal)

      if (signal?.aborted) return
      setKeys(data.keys)
      setAvailable(data.available)
      setError(null)
    } catch (err) {
      if (signal?.aborted) return
      setError(err instanceof Error ? err.message : 'Intake keys are unavailable.')
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void load(controller.signal)
    })

    return () => controller.abort()
  }, [load])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const source = String(form.get('source')) as IntakeSource
    const label = String(form.get('label') ?? '').trim()

    setBusy(true)
    setCopied(false)

    try {
      const data = await call<{ key: string }>({ action: 'create', source, ...(label ? { label } : {}) })

      setFresh({ key: data.key, source })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not make the key.')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(item: IntakeKey) {
    setBusy(true)

    try {
      await call({ action: 'revoke', id: item.id })
      setConfirmRevokeId(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke the key.')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!fresh) return

    try {
      await navigator.clipboard.writeText(fresh.key)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const [origin, setOrigin] = useState('')

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read window.location.origin after mount for SSR parity
    setOrigin(window.location.origin)
  }, [])

  const outboxEndpoint = `${origin}/api/mission-control/outbox/dispatch`
  const inboxEndpoint = `${origin}/api/mission-control/inbox`
  const eventsEndpoint = `${origin}/api/mission-control/events`

  const endpointForSource = (source: IntakeSource) => {
    if (source === 'outbox') return outboxEndpoint
    if (source === 'incident' || source === 'crm' || source === 'support') return inboxEndpoint

    return eventsEndpoint
  }

  return (
    <section className='mc-ops-card mc-intake' aria-label='Event intake keys'>
      <header className='mc-intake-head'>
        <KeyRound size={18} aria-hidden='true' />
        <div>
          <h3>Event intake keys</h3>
          <p>
            Authenticate n8n and connected apps with <code>Authorization: Bearer &lt;key&gt;</code>:
            business events go to <code>{eventsEndpoint}</code>, always-on inbox sources go to{' '}
            <code>{inboxEndpoint}</code>, and the outbox dispatcher uses <code>{outboxEndpoint}</code>.
          </p>
        </div>
      </header>

      {!available && <p className='mc-note'>Intake keys are not set up in the database yet.</p>}
      {error && <p className='mc-intake-error'>{error}</p>}

      {fresh && (
        <div className='mc-intake-fresh' role='status'>
          <strong>New {sourceLabel[fresh.source]} key. Copy it now; it is not shown again.</strong>
          <code>{fresh.key}</code>
          <div>
            <button type='button' className='mc-btn-secondary' onClick={() => void copy()}>
              <Copy size={14} aria-hidden='true' /> {copied ? 'Copied' : 'Copy key'}
            </button>
            <button type='button' className='mc-btn-ghost' onClick={() => setFresh(null)}>
              Done
            </button>
          </div>
        </div>
      )}

      {available && (
        <form className='mc-intake-form' onSubmit={event => void create(event)}>
          <label>
            Source
            <select
              name='source'
              value={selectedSource}
              onChange={event => setSelectedSource(event.target.value as IntakeSource)}
            >
              {intakeSources.map(source => (
                <option key={source} value={source}>
                  {sourceLabel[source]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Label (optional)
            <input name='label' maxLength={80} placeholder='e.g. n8n lead flow' />
          </label>
          <button type='submit' className='mc-btn-primary' disabled={busy}>
            Make key
          </button>
          <p className='mc-note' style={{ gridColumn: '1 / -1' }}>
            Target endpoint for <strong>{sourceLabel[selectedSource]}</strong>:{' '}
            <code>{endpointForSource(selectedSource)}</code>
          </p>
        </form>
      )}

      {keys.length > 0 && (
        <ul className='mc-intake-list'>
          {keys.map(item => (
            <li key={item.id} className={item.revokedAt ? 'is-revoked' : undefined}>
              <span>
                <strong>{sourceLabel[item.source] ?? item.source}</strong>
                {item.label ? ` · ${item.label}` : ''}
              </span>
              <span className='mc-intake-meta'>
                {item.revokedAt ? `Revoked ${formatStamp(item.revokedAt)}` : `Made ${formatStamp(item.createdAt)}`}
              </span>
              {!item.revokedAt &&
                (confirmRevokeId === item.id ? (
                  <span style={{ display: 'inline-flex', gap: 6 }}>
                    <button
                      type='button'
                      className='mc-btn-secondary'
                      disabled={busy}
                      onClick={() => void revoke(item)}
                    >
                      Confirm revoke
                    </button>
                    <button
                      type='button'
                      className='mc-btn-ghost'
                      disabled={busy}
                      onClick={() => setConfirmRevokeId(null)}
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    type='button'
                    className='mc-btn-ghost'
                    disabled={busy}
                    onClick={() => setConfirmRevokeId(item.id)}
                  >
                    Revoke
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
