'use client'

import { useMemo, useState } from 'react'

import type { Mission } from '@/lib/mission-control/missions'

import { useMissionControl } from '../mission-control-context'

export function MissionTraceWaterfall({ mission }: { mission: Mission }) {
  const { findLatestAttempt } = useMissionControl()
  const [selectedId, setSelectedId] = useState<string | null>(mission.assignments[0]?.id ?? null)

  const spans = useMemo(() => {
    const total = Math.max(1, mission.assignments.length)

    return mission.assignments.map((a, idx) => {
      const attempt = findLatestAttempt(a.id)
      const usage = (attempt?.usage ?? null) as Record<string, number> | null
      const tokens = usage ? (usage.total_tokens ?? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0)) : 0
      const cost = usage && typeof usage.cost_usd === 'number' ? usage.cost_usd : 0
      const startMs = attempt?.startedAt ? Date.parse(attempt.startedAt) : null
      const leftPct = Math.round((idx / total) * 72)
      const widthPct = Math.max(14, Math.round((1 / total) * 84))

      return {
        assignment: a,
        attempt,
        tokens,
        cost,
        startMs,
        leftPct,
        widthPct
      }
    })
  }, [mission.assignments, findLatestAttempt])

  const totals = useMemo(() => {
    const totalTokens = spans.reduce((s, x) => s + x.tokens, 0)
    const totalCost = spans.reduce((s, x) => s + x.cost, 0)
    const uniqueAgents = new Set(mission.assignments.map(a => a.assignee)).size
    const createdMs = Date.parse(mission.createdAt)
    const updatedMs = Date.parse(mission.updatedAt)
    const sec = Number.isFinite(createdMs) && Number.isFinite(updatedMs) ? Math.max(1, Math.round((updatedMs - createdMs) / 1000)) : 0

    const durLabel = sec >= 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec}s`

    return { totalTokens, totalCost, uniqueAgents, durLabel }
  }, [mission.assignments, mission.createdAt, mission.updatedAt, spans])

  const selected = spans.find(s => s.assignment.id === selectedId) ?? spans[0] ?? null

  return (
    <div className='mc-trace-shell' role='region' aria-label='Mission Trace Waterfall'>
      <div className='mc-trace-stats'>
        <div className='mc-trace-stat'>
          <span>Duration</span>
          <strong>{totals.durLabel}</strong>
        </div>
        <div className='mc-trace-stat'>
          <span>Cost</span>
          <strong>${totals.totalCost.toFixed(3)}</strong>
        </div>
        <div className='mc-trace-stat'>
          <span>Tokens</span>
          <strong>{totals.totalTokens >= 1000 ? `${(totals.totalTokens / 1000).toFixed(1)}k` : totals.totalTokens}</strong>
        </div>
        <div className='mc-trace-stat'>
          <span>Steps</span>
          <strong>{mission.assignments.length}</strong>
        </div>
        <div className='mc-trace-stat'>
          <span>Agents</span>
          <strong>{totals.uniqueAgents}</strong>
        </div>
      </div>

      <div className='mc-trace-body'>
        <div className='mc-trace-lanes'>
          {spans.map(span => (
            <button
              key={span.assignment.id}
              type='button'
              className='mc-trace-row'
              data-selected={selected?.assignment.id === span.assignment.id ? 'true' : undefined}
              onClick={() => setSelectedId(span.assignment.id)}
            >
              <div style={{ minWidth: 0 }}>
                <strong style={{ display: 'block', fontSize: '0.82rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {span.assignment.title}
                </strong>
                <span style={{ fontSize: '0.73rem', color: 'var(--mc-muted)' }}>{span.assignment.department}</span>
              </div>
              <div className='mc-trace-track'>
                <div
                  className='mc-trace-bar'
                  data-status={span.assignment.status}
                  style={{ left: `${span.leftPct}%`, width: `${span.widthPct}%` }}
                />
              </div>
              <span style={{ fontFamily: 'var(--mc-mono)', fontSize: '0.74rem', color: 'var(--mc-secondary)' }}>
                {span.tokens > 0 ? `${span.tokens} tok` : span.assignment.status.replaceAll('_', ' ')}
              </span>
            </button>
          ))}
        </div>

        {selected && (
          <aside className='mc-trace-inspector' aria-label='Span inspector'>
            <div>
              <strong style={{ fontSize: '0.92rem' }}>{selected.assignment.title}</strong>
              <div style={{ fontSize: '0.76rem', color: 'var(--mc-muted)' }}>
                {selected.assignment.department} · {selected.assignment.assignee}
              </div>
            </div>
            <dl>
              <dt>Status</dt>
              <dd>{selected.assignment.status.replaceAll('_', ' ')}</dd>
              <dt>Model</dt>
              <dd>{selected.attempt?.modelServed || 'Hermes'}</dd>
              <dt>Tokens</dt>
              <dd>{selected.tokens.toLocaleString()}</dd>
              <dt>Cost</dt>
              <dd>${selected.cost.toFixed(4)}</dd>
              <dt>Started</dt>
              <dd>{selected.attempt?.startedAt ? new Date(selected.attempt.startedAt).toLocaleTimeString() : 'Queued'}</dd>
            </dl>
            <div style={{ fontSize: '0.78rem', color: 'var(--mc-secondary)', padding: '8px 10px', borderRadius: 10, background: 'var(--mc-surface)', border: '1px solid var(--mc-line)' }}>
              {selected.assignment.artifact?.summary || selected.assignment.instructions}
            </div>
          </aside>
        )}
      </div>
    </div>
  )
}
