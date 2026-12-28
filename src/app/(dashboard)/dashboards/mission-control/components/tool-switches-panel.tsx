'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { RefreshCw, ShieldCheck } from 'lucide-react'

import {
  TOOL_CATEGORIES,
  type ToolCategory,
  type ToolEntry
} from '@/lib/mission-control/tool-registry'
import { getSupabase } from '@/lib/supabase'

import { emitMcToast, McSearchField, McToggleSwitch } from './tokari-ui'

type ToolsResponse = {
  tools: ToolEntry[]
  switchesAvailable: boolean
}

export function ToolSwitchesPanel() {
  const [tools, setTools] = useState<ToolEntry[]>([])
  const [switchesAvailable, setSwitchesAvailable] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyTool, setBusyTool] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<'All' | ToolCategory>('All')
  const loadSeqRef = useRef(0)

  const loadTools = useCallback(async (signal?: AbortSignal) => {
    const seq = ++loadSeqRef.current

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) throw new Error('Sign in to manage tool switches.')

      const response = await fetch('/api/mission-control/tools', {
        cache: 'no-store',
        signal,
        headers: { Authorization: `Bearer ${token}` }
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) throw new Error((data as { error?: string }).error || 'Tools are unavailable.')

      if (!signal?.aborted && seq === loadSeqRef.current) {
        const payload = data as ToolsResponse

        setError('')
        setTools(Array.isArray(payload.tools) ? payload.tools : [])
        setSwitchesAvailable(payload.switchesAvailable !== false)
      }
    } catch (cause) {
      if (!signal?.aborted && seq === loadSeqRef.current) {
        setError(cause instanceof Error ? cause.message : 'Tools are unavailable.')
      }
    } finally {
      if (!signal?.aborted && seq === loadSeqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadTools(controller.signal)
    })

    return () => controller.abort()
  }, [loadTools])

  async function toggleTool(tool: ToolEntry, enabled: boolean) {
    if (busyTool || !switchesAvailable) return
    setBusyTool(tool.id)
    setError('')

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) throw new Error('Sign in to update tool switches.')

      const response = await fetch('/api/mission-control/tools', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ tool: tool.id, enabled })
      })

      const data = await response.json().catch(() => ({}))

      if (!response.ok) throw new Error((data as { error?: string }).error || 'Could not update tool switch.')

      const payload = data as ToolsResponse

      setTools(Array.isArray(payload.tools) ? payload.tools : [])
      setSwitchesAvailable(payload.switchesAvailable !== false)
      emitMcToast(`${tool.label} turned ${enabled ? 'on' : 'off'}.`, enabled ? 'ok' : 'warn')
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not update tool switch.'

      setError(msg)
      emitMcToast(msg, 'bad')
    } finally {
      setBusyTool(null)
    }
  }

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase()

    return tools.filter(tool => {
      const matchesCat = category === 'All' || tool.category === category

      const matchesQ =
        !q ||
        `${tool.label} ${tool.id} ${tool.what} ${tool.category} ${tool.services.join(' ')} ${tool.bestEngine}`
          .toLowerCase()
          .includes(q)

      return matchesCat && matchesQ
    })
  }, [category, query, tools])

  const enabledCount = tools.filter(tool => tool.enabled).length

  return (
    <div className='mc-v2-card' aria-label='Tool switches'>
      <div className='mc-v2-card-head'>
        <div>
          <h2>Tool switches</h2>
          <p className='mc-v2-note'>
            {enabledCount}/{tools.length || 19} tools enabled across agent tools, connectors, and engines.
          </p>
        </div>
        <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadTools()}>
          <RefreshCw size={13} aria-hidden='true' /> Refresh
        </button>
      </div>

      {!switchesAvailable && (
        <p className='mc-setup-alert' role='status'>
          Tool switch table is not set up yet; all tools currently read as on. Apply the tools migration to persist changes.
        </p>
      )}

      {error && (
        <p className='mc-setup-alert' role='alert'>
          {error}
        </p>
      )}

      <div className='mc-setup-toolbar' style={{ justifyContent: 'space-between' }}>
        <div style={{ flex: '1 1 240px', maxWidth: 340 }}>
          <McSearchField value={query} onChange={setQuery} placeholder='Search tools, service, engine…' />
        </div>
        <div className='mc-setup-chips' role='group' aria-label='Filter tools by category'>
          <button
            type='button'
            className='mc-setup-chip'
            aria-pressed={category === 'All'}
            onClick={() => setCategory('All')}
          >
            All
          </button>
          {TOOL_CATEGORIES.map(cat => (
            <button
              key={cat}
              type='button'
              className='mc-setup-chip'
              aria-pressed={category === cat}
              onClick={() => setCategory(prev => (prev === cat ? 'All' : cat))}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className='mc-v2-note'>Loading 19 registered tools…</p>
      ) : filteredTools.length === 0 ? (
        <p className='mc-v2-note'>No tools match your search or category filter.</p>
      ) : (
        <div className='mc-v2-grid-3'>
          {filteredTools.map(tool => (
            <article key={tool.id} className='mc-setup-conn-card'>
              <div className='mc-v2-card-head'>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span className='mc-v2-pill'>{tool.category}</span>
                  {tool.sends && (
                    <span className='mc-v2-pill' data-tone='wait'>
                      <ShieldCheck size={11} aria-hidden='true' /> Gated
                    </span>
                  )}
                  {tool.bigApproval && (
                    <span className='mc-v2-pill' data-tone='bad'>
                      Confirm code
                    </span>
                  )}
                </div>
                <span className='mc-setup-code'>{tool.bestEngine}</span>
              </div>

              <McToggleSwitch
                checked={tool.enabled}
                disabled={!switchesAvailable || busyTool === tool.id}
                label={tool.label}
                description={tool.what}
                onChange={next => void toggleTool(tool, next)}
              />

              <div className='mc-setup-row-meta' style={{ justifyContent: 'space-between' }}>
                <span>{tool.services.join(', ')}</span>
                <span className='mc-setup-mono'>{tool.id}</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
