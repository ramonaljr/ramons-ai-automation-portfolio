'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ArrowRight, Copy, KeyRound, RefreshCw, Workflow } from 'lucide-react'

import type { ConnectorLightState } from '@/lib/mission-control/actions'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { IntakeKeysPanel } from '../components/intake-keys-panel'
import { emitMcToast } from '../components/tokari-ui'
import { ToolSwitchesPanel } from '../components/tool-switches-panel'
import { usePipelineSnapshot } from '../components/use-pipeline'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'
import './setup-views.css'

type N8nWorkflow = {
  id: string
  name: string
  active: boolean
  updatedAt: string | null
  webhookPaths: string[]
}

type N8nExecution = {
  id: string
  workflowId: string | null
  status: string
  startedAt: string | null
  stoppedAt: string | null
  error: string | null
}

type N8nSnapshot = {
  configured: boolean
  available?: boolean
  workflows: N8nWorkflow[]
  executions: N8nExecution[]
}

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
  const { snapshot: pipelineSnapshot, refresh: refreshPipeline } = usePipelineSnapshot()
  const connectors = useMemo(() => actionsInbox?.connectors ?? [], [actionsInbox])

  const ingestKeySet = pipelineSnapshot ? pipelineSnapshot.ingestKeySet : null
  const [rotatedKeySet, setRotatedKeySet] = useState(false)
  const [freshDeskKey, setFreshDeskKey] = useState<string | null>(null)
  const [deskKeyBusy, setDeskKeyBusy] = useState(false)
  const [deskKeyError, setDeskKeyError] = useState('')
  const [deskKeyCopied, setDeskKeyCopied] = useState(false)
  const [confirmRotate, setConfirmRotate] = useState(false)

  const [n8n, setN8n] = useState<N8nSnapshot | null>(null)
  const [n8nLoading, setN8nLoading] = useState(true)
  const [n8nError, setN8nError] = useState('')

  const [origin, setOrigin] = useState('')
  const n8nSeqRef = useRef(0)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read window.location.origin after mount for SSR parity
    setOrigin(window.location.origin)
  }, [])

  const loadN8n = useCallback(async (signal?: AbortSignal) => {
    const seq = ++n8nSeqRef.current

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) {
        setN8nError('Sign in to view live n8n status.')

        return
      }

      const response = await fetch('/api/mission-control/n8n', {
        cache: 'no-store',
        signal,
        headers: { Authorization: `Bearer ${token}` }
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) throw new Error((data as { error?: string }).error || 'n8n status is unavailable.')

      if (!signal?.aborted && seq === n8nSeqRef.current) {
        setN8nError('')
        setN8n(data as N8nSnapshot)
      }
    } catch (cause) {
      if (!signal?.aborted && seq === n8nSeqRef.current) {
        setN8nError(cause instanceof Error ? cause.message : 'n8n status is unavailable.')
      }
    } finally {
      if (!signal?.aborted && seq === n8nSeqRef.current) setN8nLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadN8n(controller.signal)
    })

    return () => controller.abort()
  }, [loadN8n])

  useEffect(() => {
    const scrollToTools = () => {
      try {
        sessionStorage.removeItem('mc-integrations-tab')
      } catch {
        // Ignore storage errors.
      }

      window.requestAnimationFrame(() => {
        document.getElementById('mc-tool-switches')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }

    try {
      if (sessionStorage.getItem('mc-integrations-tab') === 'tools') scrollToTools()
    } catch {
      // Ignore storage errors.
    }

    window.addEventListener('mc-open-tool-switches', scrollToTools)

    return () => window.removeEventListener('mc-open-tool-switches', scrollToTools)
  }, [])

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
      setRotatedKeySet(true)
      setConfirmRotate(false)
      emitMcToast('Generated new Client Desk ingest key.', 'ok')
      void refreshPipeline()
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
      emitMcToast('Copied Client Desk ingest key.', 'ok')
    } catch {
      setDeskKeyCopied(false)
    }
  }

  const effectiveKeySet = rotatedKeySet ? true : ingestKeySet

  const stats = useMemo(() => {
    const total = connectors.length
    const enabled = connectors.filter(c => c.enabled).length
    const n8nActive = connectors.filter(c => c.n8nActive === true).length
    const attention = connectors.filter(c => c.state === 'inactive_in_n8n' || (c.enabled && c.n8nActive === false)).length

    return { total, enabled, n8nActive, attention }
  }, [connectors])

  const workflowNameById = useMemo(
    () => new Map((n8n?.workflows ?? []).map(wf => [wf.id, wf.name])),
    [n8n?.workflows]
  )

  const deskEndpoint = `${origin}/api/client-desk/leads`

  return (
    <section className='mc-v2-page' aria-label='Integrations workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Set up</span>
          <h1>Integrations</h1>
          <p>Connected n8n webhooks, 19 tool switches, live n8n executions, event intake keys, and Client Desk lead ingestion.</p>
        </div>
        <button
          type='button'
          className='mc-v2-btn'
          onClick={() => {
            void refreshAll()
            void refreshPipeline()
            void loadN8n()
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

      {/* n8n connector webhooks (flat cards to avoid double-glass nesting) */}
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
                <article key={connector.actionType} className='mc-setup-conn-card'>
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

      {/* Live n8n Workflows & Recent Executions */}
      <div className='mc-v2-card' aria-label='Live n8n workflows and executions'>
        <div className='mc-v2-card-head'>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Workflow size={18} aria-hidden='true' />
            <div>
              <h2>Live n8n workflows &amp; recent executions</h2>
              <p className='mc-v2-note'>Sanitized read-only feed from your n8n instance (cached 60s).</p>
            </div>
          </div>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadN8n()}>
            <RefreshCw size={13} aria-hidden='true' /> Refresh
          </button>
        </div>

        {n8nLoading ? (
          <p className='mc-v2-note'>Loading live n8n status…</p>
        ) : n8nError ? (
          <p className='mc-setup-alert' role='alert'>
            {n8nError}
          </p>
        ) : !n8n?.configured ? (
          <div className='mc-v2-empty'>
            <strong>n8n API key not configured</strong>
            <p>
              Add <code>N8N_API_KEY</code> (and optional <code>N8N_BASE_URL</code>) to the server environment to inspect live workflows and the last 20 executions here.
            </p>
          </div>
        ) : n8n.available === false ? (
          <p className='mc-setup-alert' role='alert'>
            Could not reach n8n right now. Check the instance health or API key permissions.
          </p>
        ) : (
          <div className='mc-v2-grid-2'>
            <div>
              <div className='mc-v2-card-head' style={{ marginBottom: 8 }}>
                <h3>Workflows</h3>
                <span className='mc-v2-pill'>{n8n.workflows.length}</span>
              </div>
              {n8n.workflows.length === 0 ? (
                <p className='mc-v2-note'>No workflows returned.</p>
              ) : (
                <div className='mc-setup-list' style={{ maxHeight: 300 }}>
                  {n8n.workflows.map(wf => (
                    <div key={wf.id} className='mc-setup-row'>
                      <div className='mc-setup-row-top'>
                        <strong className='mc-setup-row-title'>{wf.name}</strong>
                        <span className='mc-v2-pill' data-tone={wf.active ? 'good' : 'wait'}>
                          {wf.active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <div className='mc-setup-row-meta'>
                        {wf.webhookPaths.length > 0 && (
                          <span className='mc-setup-code'>{wf.webhookPaths[0]}</span>
                        )}
                        {wf.updatedAt && <span>Updated {formatStamp(wf.updatedAt)}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className='mc-v2-card-head' style={{ marginBottom: 8 }}>
                <h3>Recent executions</h3>
                <span className='mc-v2-pill'>{n8n.executions.length}</span>
              </div>
              {n8n.executions.length === 0 ? (
                <p className='mc-v2-note'>No recent executions returned.</p>
              ) : (
                <div className='mc-setup-list' style={{ maxHeight: 300 }}>
                  {n8n.executions.map(ex => {
                    const wfName = ex.workflowId ? workflowNameById.get(ex.workflowId) ?? `Workflow ${ex.workflowId}` : 'Unknown workflow'
                    const ok = ex.status === 'success'
                    const failed = ex.status === 'error' || ex.status === 'crashed'

                    return (
                      <div key={ex.id} className='mc-setup-row'>
                        <div className='mc-setup-row-top'>
                          <strong className='mc-setup-row-title'>{wfName}</strong>
                          <span className='mc-v2-pill' data-tone={ok ? 'good' : failed ? 'bad' : 'wait'}>
                            {ex.status}
                          </span>
                        </div>
                        {ex.error && <p className='mc-v2-note' style={{ color: 'var(--mc-bad)' }}>{ex.error}</p>}
                        <div className='mc-setup-row-meta'>
                          <span className='mc-setup-mono'>#{ex.id}</span>
                          {ex.startedAt && <span>{formatStamp(ex.startedAt)}</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 19 Tool Switches */}
      <div id='mc-tool-switches' style={{ scrollMarginTop: 16 }}>
        <ToolSwitchesPanel />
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
          {effectiveKeySet !== null && (
            <span className='mc-v2-pill' data-tone={effectiveKeySet ? 'good' : 'wait'}>
              {effectiveKeySet ? 'Key configured' : 'Not configured'}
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
          {effectiveKeySet && !confirmRotate ? (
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
