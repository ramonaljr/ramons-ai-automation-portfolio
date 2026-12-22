'use client'

import { useEffect, useState } from 'react'

import { parseToolCalls, type ToolCall } from '@/lib/mission-control/tool-calls'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

type Loaded = { assignmentId: string; calls: ToolCall[]; failed: boolean }

const outcomeLabel = { ok: 'ok', refused: 'refused', error: 'error' } as const

export function ToolCallsList({ assignmentId, refreshKey }: { assignmentId: string; refreshKey: string }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        if (!token) throw new Error('Not signed in')

        const response = await fetch(`/api/mission-control/tool-calls?assignmentId=${assignmentId}`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Tool calls unavailable')
        const data = (await response.json()) as { toolCalls?: unknown }

        if (active) setLoaded({ assignmentId, calls: parseToolCalls(data.toolCalls), failed: false })
      } catch {
        if (active) setLoaded({ assignmentId, calls: [], failed: true })
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [assignmentId, refreshKey])

  const current = loaded?.assignmentId === assignmentId ? loaded : null

  return (
    <section className='mc-trace-tools' aria-label='Tool calls'>
      <strong style={{ fontSize: '0.875rem' }}>Tool calls{current ? ` (${current.calls.length})` : ''}</strong>
      {!current && <span className='mc-trace-tools-note'>Loading tool calls...</span>}
      {current?.failed && <span className='mc-trace-tools-note'>Tool calls could not be loaded.</span>}
      {current && !current.failed && current.calls.length === 0 && (
        <span className='mc-trace-tools-note'>This agent made no tool calls.</span>
      )}
      {current && current.calls.length > 0 && (
        <ol className='mc-trace-tools-list'>
          {current.calls.map(call => (
            <li key={call.id} data-outcome={call.outcome}>
              <span className='mc-trace-tools-name'>{call.tool}</span>
              <span className='mc-trace-tools-outcome'>{outcomeLabel[call.outcome]}</span>
              <span className='mc-trace-tools-time'>{formatStamp(call.createdAt, true)}</span>
              {call.detail && <span className='mc-trace-tools-detail'>{call.detail}</span>}
              <code className='mc-trace-tools-digest' title='SHA-256 of the arguments'>
                {call.argsDigest.slice(0, 10)}
              </code>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
