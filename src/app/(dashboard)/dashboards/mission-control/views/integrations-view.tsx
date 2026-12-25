'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ArrowRight, Copy, KeyRound, RefreshCw } from 'lucide-react'

import type { ConnectorLightState } from '@/lib/mission-control/actions'
import { getSupabase } from '@/lib/supabase'

import { IntakeKeysPanel } from '../components/intake-keys-panel'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'
import './setup-views.css'

function lightInfo(state: ConnectorLightState | undefined, n8nActive: boolean | null | undefined, enabled: boolean): {
  label: string
  tone: 'good' | 'wait' | 'bad' | undefined
} {
  if (state === 'on' || (enabled && n8nActive === true)) return { label: 'Live in n8n', tone: 'good' }
  if (state === 'inactive_in_n8n' || (enabled && n8nActive === false)) return { label: 'Inactive in n8n', tone: 'bad' }
  if (state === 'paused' || !enabled) return { label: 'Paused', tone: 'wait' }

  return { label: 'Not verified', tone: undefined }
}

export function IntegrationsView({ onNavigate }: McViewProps) {
  const { actionsInbox, refreshAll } = useMissionControl()
  const connectors = useMemo(() => actionsInbox?.connectors ?? [], [actionsInbox])

  const [ingestKeySet, setIngestKeySet] = useState<boolean | null>(null)
  const [freshDeskKey, setFreshDeskKey] = useState<string | null>(null)
  const [deskKeyBusy, setDeskKeyBusy] = useState(false)
  const [deskKeyError, setDeskKeyError] = useState('')
  const [deskKeyCopied, setDeskKeyCopied] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)

  const loadDeskStatus = useCallback(async () => {
    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) return

      const response = await fetch('/api/client-desk', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      })

      if (!response.ok) return
      const data = (await response.json()) as { ingestKeySet?: boolean }

      if (typeof data.ingestKeySet === 'boolean') setIngestKeySet(data.ingestKeySet)
    } catch {
      /* Client Desk status is optional here */
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once request answers
    void loadDeskStatus()
  }, [loadDeskStatus])

  async function generateDeskIngestKey() {
    if (deskKeyBusy) return
    setDeskKeyBusy(true)
    setDeskKeyError('')
    setDeskKeyCopied(false)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) throw new Error('Sign in to generate a Client Desk ingest key.')

      const response = await fetch('/api/client-desk/ingest-key', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({})
      })

      const data = (await response.json().catch(() => ({}))) as { key?: string; error?: string }

      if (!response.ok || !data.key) {
        throw new Error(data.error || 'Could not make a new key.')
      }

      setFreshDeskKey(data.key)
      setIngestKeySet(true)
      setConfirmRotate(false)
    } catch (cause) {
      setDeskKeyError(cause instanceof Error ? cause.message : 'Could not make a new key.')
    } finally {
      setDeskKeyBusy(false)
    }
  }

  async function copyDeskKey() {
    if (!freshDeskKey) return

    try {
      await navigator.clipboard.writeText(freshDeskKey)
      setDeskKeyCopied(true)
    } catch {
      setDeskKeyCopied(false)
    }
  }

  const stats = useMemo(() => {
    const total = connectors.length
    const enabled = connectors.filter(c => c.enabled).length
    const n8nActive = connectors.filter(c => c.n8nActive === true).length
    const attention = connectors.filter(c => c.state === 'inactive_in_n8n' || (c.enabled && c.n8nActive === false)).length

    return { total, enabled, n8nActive, attention }
  }, [connectors])

  const deskEndpoint =
    typeof window === 'undefined' ? '/api/client-desk/leads' : `${window.location.origin}/api/client-desk/leads`

  return (
    <section className='mc-v2-page' aria-label='Integrations workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Set up</span>
          <h1>Integrations</h1>
          <p>Connected n8n webhooks, event intake keys, and Client Desk lead ingestion.</p>
        </div>
        <button
          type='button'
          className='mc-v2-btn'
          onClick={() => {
            void refreshAll()
            void loadDeskStatus()
          }}
        >
          <RefreshCw size={14} aria-hidden='true' /> Refresh status
        </button>
      </header>

      <div className='mc-v2-kpi-grid'>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Total connectors</span>
          <strong className='mc-v2-kpi-value'>{stats.total}</strong>
          <span className='mc-v2-kpi-meta'>Registered action webhooks</span>
        </article>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Enabled here</span>
          <strong className='mc-v2-kpi-value'>{stats.enabled}</strong>
          <span className='mc-v2-kpi-meta'>
            {actionsInbox?.enabled ? 'Connector dispatch active' : 'Global dispatch paused'}
          </span>
        </article>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>n8n active</span>
          <strong className='mc-v2-kpi-value'>{stats.n8nActive}</strong>
          <span className='mc-v2-kpi-meta'>Verified live in n8n</span>
        </article>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Needs attention</span>
          <strong className='mc-v2-kpi-value'>{stats.attention}</strong>
          <span className='mc-v2-kpi-meta'>Enabled here but off in n8n</span>
        </article>
      </div>

      <div className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <h2>n8n connector webhooks</h2>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('conversations')}>
            Open Approvals <ArrowRight size={13} aria-hidden='true' />
          </button>
        </div>

        {connectors.length === 0 ? (
          <div className='mc-v2-empty'>
            <strong>No connector status loaded</strong>
            <p>Refresh after signing in to inspect live n8n webhook lights.</p>
          </div>
        ) : (
          <div className='mc-v2-grid-3'>
            {connectors.map(connector => {
              const light = lightInfo(connector.state, connector.n8nActive, connector.enabled)

              return (
                <article
                  key={connector.actionType}
                  className='mc-v2-card'
                  style={{ padding: 16, gap: 10 }}
                >
                  <div className='mc-v2-card-head'>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span className='mc-setup-dot' data-tone={light.tone} aria-hidden='true' />
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {connector.label}
                      </strong>
                    </div>
                    <span className='mc-v2-pill' data-tone={light.tone}>
                      {light.label}
                    </span>
                  </div>

                  <dl className='mc-setup-dl' style={{ gridTemplateColumns: '1fr' }}>
                    <div>
                      <dt>App</dt>
                      <dd>{connector.app}</dd>
                    </div>
                    <div>
                      <dt>Webhook</dt>
                      <dd>
                        <span className='mc-setup-code'>{connector.webhook}</span>
                      </dd>
                    </div>
                  </dl>

                  <div className='mc-setup-row-meta' style={{ justifyContent: 'space-between' }}>
                    <span>{connector.enabled ? 'Enabled in MC' : 'Paused in MC'}</span>
                    <button
                      type='button'
                      className='mc-v2-btn is-sm is-ghost'
                      onClick={() => onNavigate('automations')}
                    >
                      Automations <ArrowRight size={12} aria-hidden='true' />
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>

      <div className='mc-v2-card'>
        <IntakeKeysPanel />
      </div>

      <div className='mc-v2-card' aria-label='Client Desk lead ingest key'>
        <div className='mc-v2-card-head'>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <KeyRound size={18} aria-hidden='true' />
            <div>
              <h2>Client Desk lead ingest key</h2>
              <p className='mc-v2-note'>
                Forms and n8n send leads to <span className='mc-setup-code'>{deskEndpoint}</span> with header{' '}
                <span className='mc-setup-code'>X-Client-Desk-Key</span>.
              </p>
            </div>
          </div>
          {ingestKeySet !== null && (
            <span className='mc-v2-pill' data-tone={ingestKeySet ? 'good' : 'wait'}>
              {ingestKeySet ? 'Key configured' : 'Not configured'}
            </span>
          )}
        </div>

        {deskKeyError && (
          <p className='mc-setup-alert' role='alert'>
            {deskKeyError}
          </p>
        )}

        {freshDeskKey && (
          <div className='mc-setup-fresh-key' role='status'>
            <strong>New Client Desk lead ingest key. Copy it now; it is not shown again.</strong>
            <code>{freshDeskKey}</code>
            <div className='mc-setup-toolbar'>
              <button type='button' className='mc-v2-btn is-sm is-primary' onClick={() => void copyDeskKey()}>
                <Copy size={13} aria-hidden='true' /> {deskKeyCopied ? 'Copied' : 'Copy key'}
              </button>
              <button type='button' className='mc-v2-btn is-sm' onClick={() => setFreshDeskKey(null)}>
                Done
              </button>
            </div>
          </div>
        )}

        <div className='mc-setup-toolbar'>
          {ingestKeySet && !confirmRotate ? (
            <button type='button' className='mc-v2-btn is-sm' onClick={() => setConfirmRotate(true)}>
              Rotate ingest key
            </button>
          ) : confirmRotate ? (
            <>
              <button
                type='button'
                className='mc-v2-btn is-sm is-danger'
                disabled={deskKeyBusy}
                onClick={() => void generateDeskIngestKey()}
              >
                {deskKeyBusy ? 'Rotating...' : 'Confirm rotate (invalidates old key)'}
              </button>
              <button
                type='button'
                className='mc-v2-btn is-sm'
                disabled={deskKeyBusy}
                onClick={() => setConfirmRotate(false)}
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type='button'
              className='mc-v2-btn is-sm is-primary'
              disabled={deskKeyBusy}
              onClick={() => void generateDeskIngestKey()}
            >
              {deskKeyBusy ? 'Generating...' : 'Generate ingest key'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
