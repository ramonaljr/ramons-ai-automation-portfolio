'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { ArrowLeft, Search, ShieldCheck } from 'lucide-react'

import { groupTools, searchTools, type ToolEntry } from '@/lib/mission-control/tool-registry'
import { getSupabase } from '@/lib/supabase'

import './tools-runs.css'

async function authHeaders(): Promise<Record<string, string>> {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  return token ? { Authorization: `Bearer ${token}` } : {}
}

const kindLabel: Record<ToolEntry['kind'], string> = {
  engine: 'Engine',
  agent_tool: 'Agent tool',
  connector: 'Connector action'
}

export function ToolsPanel({
  openTool,
  onOpenTool,
  onAskHermes,
  onOpenApprovals
}: {
  openTool: string | null
  onOpenTool: (id: string | null) => void
  onAskHermes: () => void
  onOpenApprovals: () => void
}) {
  const [tools, setTools] = useState<ToolEntry[]>([])
  const [switchesAvailable, setSwitchesAvailable] = useState(true)
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/mission-control/tools', { headers: await authHeaders(), cache: 'no-store' })
      const data = await response.json()

      if (!response.ok) throw new Error(data.error || 'Tools are unavailable.')
      setTools(data.tools)
      setSwitchesAvailable(Boolean(data.switchesAvailable))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tools are unavailable.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const toggle = async (tool: ToolEntry) => {
    setSaving(tool.id)

    try {
      const response = await fetch('/api/mission-control/tools', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ tool: tool.id, enabled: !tool.enabled })
      })

      const data = await response.json()

      if (!response.ok) throw new Error(data.error || 'Could not change the switch.')
      setTools(current => current.map(t => (t.id === tool.id ? { ...t, enabled: !tool.enabled } : t)))
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the switch.')
    } finally {
      setSaving(null)
    }
  }

  const groups = useMemo(() => groupTools(searchTools(tools, query)), [tools, query])
  const selected = openTool ? tools.find(tool => tool.id === openTool) : undefined

  if (selected) {
    return (
      <section className='mc-tools' aria-label={`${selected.label} tool`}>
        <button type='button' className='mc-btn-ghost mc-tools-back' onClick={() => onOpenTool(null)}>
          <ArrowLeft size={15} aria-hidden='true' /> All tools
        </button>
        <header className='mc-tool-head'>
          <div>
            <span className='mc-tools-kicker'>
              {selected.category} · {kindLabel[selected.kind]}
            </span>
            <h3>{selected.label}</h3>
            <p>{selected.what}</p>
          </div>
          <ToolSwitch tool={selected} disabled={!switchesAvailable || saving === selected.id} onToggle={toggle} />
        </header>
        <dl className='mc-tool-facts'>
          <div>
            <dt>Inputs</dt>
            <dd>{selected.inputs.join(', ')}</dd>
          </div>
          <div>
            <dt>Best engine</dt>
            <dd>{selected.bestEngine}</dd>
          </div>
          <div>
            <dt>Connected services</dt>
            <dd>{selected.services.join(', ')}</dd>
          </div>
          <div>
            <dt>Approval</dt>
            <dd>
              {selected.bigApproval
                ? 'Waits in Approvals and needs a confirm code that expires.'
                : selected.sends
                  ? 'Waits in Approvals before anything goes out.'
                  : 'Runs without an approval. It reads, it does not send.'}
            </dd>
          </div>
        </dl>
        {error && <p className='mc-tools-error'>{error}</p>}
        <div className='mc-tool-run'>
          {selected.kind === 'engine' && (
            <button type='button' className='mc-btn-primary' disabled={!selected.enabled} onClick={onAskHermes}>
              Ask Hermes
            </button>
          )}
          {selected.kind === 'connector' && (
            <button type='button' className='mc-btn-primary' onClick={onOpenApprovals}>
              Open Approvals
            </button>
          )}
          {selected.kind === 'agent_tool' && (
            <p className='mc-note'>Agents use this tool inside a mission step when their job allows it.</p>
          )}
          {!selected.enabled && <p className='mc-note'>This tool is switched off, so nothing can use it.</p>}
        </div>
      </section>
    )
  }

  return (
    <section className='mc-tools' aria-label='Tools'>
      <label className='mc-tools-search'>
        <Search size={15} aria-hidden='true' />
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder='Search tools'
          aria-label='Search tools'
        />
      </label>
      {!switchesAvailable && (
        <p className='mc-note'>On and off switches are not set up in the database yet, so every tool shows as on.</p>
      )}
      {error && <p className='mc-tools-error'>{error}</p>}
      {groups.map(group => (
        <div key={group.category} className='mc-tools-group'>
          <h4>{group.category}</h4>
          <ul>
            {group.tools.map(tool => (
              <li key={tool.id} className={tool.enabled ? undefined : 'is-off'}>
                <button type='button' className='mc-tools-row' onClick={() => onOpenTool(tool.id)}>
                  <span className='mc-tools-name'>
                    {tool.label}
                    {tool.bigApproval && <ShieldCheck size={13} aria-label='Needs a confirm code' />}
                  </span>
                  <span className='mc-tools-what'>{tool.what}</span>
                </button>
                <ToolSwitch tool={tool} disabled={!switchesAvailable || saving === tool.id} onToggle={toggle} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      {groups.length === 0 && <p className='mc-note'>No tools match that search.</p>}
    </section>
  )
}

function ToolSwitch({
  tool,
  disabled,
  onToggle
}: {
  tool: ToolEntry
  disabled: boolean
  onToggle: (tool: ToolEntry) => void
}) {
  return (
    <button
      type='button'
      role='switch'
      aria-checked={tool.enabled}
      aria-label={`${tool.label} ${tool.enabled ? 'on' : 'off'}`}
      className='mc-tools-switch'
      disabled={disabled}
      onClick={() => onToggle(tool)}
    >
      <span />
    </button>
  )
}
