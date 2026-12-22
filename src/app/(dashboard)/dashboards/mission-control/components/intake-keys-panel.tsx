'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'

import { Copy, KeyRound } from 'lucide-react'

import { intakeSources, type IntakeKey, type IntakeSource } from '@/lib/mission-control/events'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import './intake-keys.css'

async function call<T>(body?: object): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch('/api/mission-control/intake-keys', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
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

  const load = useCallback(async () => {
    try {
      const data = await call<{ keys: IntakeKey[]; available: boolean }>()

      setKeys(data.keys)
      setAvailable(data.available)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Intake keys are unavailable.')
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void load()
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

  const endpoint =
    typeof window === 'undefined'
      ? '/api/mission-control/events'
      : `${window.location.origin}/api/mission-control/events`

  return (
    <section className='mc-ops-card mc-intake' aria-label='Event intake keys'>
      <header className='mc-intake-head'>
        <KeyRound size={18} aria-hidden='true' />
        <div>
          <h3>Event intake keys</h3>
          <p>
            n8n and other apps send business events to <code>{endpoint}</code> with the header{' '}
            <code>Authorization: Bearer</code> and a key from here. Each key covers one source.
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
            <select name='source' defaultValue='crm'>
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
