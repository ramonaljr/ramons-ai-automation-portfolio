'use client'

import { useMemo, useState } from 'react'

import type { Mission } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'

import { useMissionControl } from '../mission-control-context'
import { ToolCallsList } from './tool-calls-list'

function parseMs(iso: string | null | undefined): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)

  return Number.isFinite(ms) ? ms : null
}

function formatDurationSeconds(sec: number): string {
  if (sec <= 0) return '0s'
  if (sec >= 60) return `${Math.floor(sec / 60)}m ${sec % 60}s`

  return `${sec}s`
}

export function MissionTraceWaterfall({ mission }: { mission: Mission }) {
  const { findLatestAttempt } = useMissionControl()
  const [selectedId, setSelectedId] = useState<string | null>(mission.assignments[0]?.id ?? null)

  const { spans, totals } = useMemo(() => {
    const rawSpans = mission.assignments.map(a => {
      const attempt = findLatestAttempt(a.id)
      const usage = (attempt?.usage ?? null) as Record<string, number> | null
      const tokens = usage ? (usage.total_tokens ?? (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0)) : 0
      const cost = usage && typeof usage.cost_usd === 'number' ? usage.cost_usd : 0

      const aAuditTimes = mission.audit
        .filter(e => e.assignmentId === a.id)
        .map(e => parseMs(e.createdAt))
        .filter((t): t is number => t !== null)
        .sort((x, y) => x - y)

      const attemptStart = parseMs(attempt?.startedAt)
      const attemptEnd = parseMs(attempt?.finishedAt)
      const startCandidates = [attemptStart, aAuditTimes[0] ?? null].filter((t): t is number => t !== null)
      const startMs = startCandidates.length > 0 ? Math.min(...startCandidates) : null

      let endMs: number | null = null

      if (attemptEnd !== null) {
        endMs = attemptEnd
      } else if (a.status !== 'in_progress' && aAuditTimes.length > 0) {
        endMs = aAuditTimes[aAuditTimes.length - 1]
      } else if (a.status === 'in_progress') {
        endMs = parseMs(mission.updatedAt) ?? startMs
      } else {
        endMs = startMs
      }

      return { assignment: a, attempt, tokens, cost, startMs, endMs }
    })

    const allTimes = [
      parseMs(mission.createdAt),
      parseMs(mission.updatedAt),
      ...rawSpans.flatMap(s => [s.startMs, s.endMs])
    ].filter((t): t is number => t !== null)

    const windowStartMs = allTimes.length > 0 ? Math.min(...allTimes) : 0
    const windowEndMs = allTimes.length > 0 ? Math.max(...allTimes) : windowStartMs + 1000
    const windowSpanMs = Math.max(1000, windowEndMs - windowStartMs)

    const computedSpans = rawSpans.map(s => {
      if (s.startMs === null) {
        return {
          ...s,
          queued: true,
          leftPct: 0,
          widthPct: 8,
          durText: 'Queued'
        }
      }

      const effectiveEnd = Math.max(s.startMs, s.endMs ?? s.startMs)
      const rawLeft = ((s.startMs - windowStartMs) / windowSpanMs) * 100
      const leftPct = Math.min(92, Math.max(0, Math.round(rawLeft * 10) / 10))
      const rawWidth = (Math.max(effectiveEnd - s.startMs, windowSpanMs * 0.06) / windowSpanMs) * 100
      const widthPct = Math.min(100 - leftPct, Math.max(6, Math.round(rawWidth * 10) / 10))
      const durSec = Math.max(1, Math.round((effectiveEnd - s.startMs) / 1000))

      return {
        ...s,
        queued: false,
        leftPct,
        widthPct,
        durText: effectiveEnd > s.startMs ? formatDurationSeconds(durSec) : 'Started'
      }
    })

    const totalTokens = computedSpans.reduce((sum, x) => sum + x.tokens, 0)
    const totalCost = computedSpans.reduce((sum, x) => sum + x.cost, 0)
    const uniqueAgents = new Set(mission.assignments.map(a => a.assignee)).size
    const missionSec = Math.max(0, Math.round((windowEndMs - windowStartMs) / 1000))

    return {
      spans: computedSpans,
      totals: {
        totalTokens,
        totalCost,
        uniqueAgents,
        durLabel: formatDurationSeconds(missionSec)
      }
    }
  }, [mission.assignments, mission.audit, mission.createdAt, mission.updatedAt, findLatestAttempt])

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
                <strong
                  style={{
                    display: 'block',
                    fontSize: '0.875rem',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {span.assignment.title}
                </strong>
                <span style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>{span.assignment.department}</span>
              </div>
              <div className='mc-trace-track'>
                <div
                  className='mc-trace-bar'
                  data-status={span.assignment.status}
                  data-queued={span.queued ? 'true' : undefined}
                  style={{ left: `${span.leftPct}%`, width: `${span.widthPct}%` }}
                />
              </div>
              <span style={{ fontFamily: 'var(--mc-mono)', fontSize: '0.75rem', color: 'var(--mc-secondary)' }}>
                {span.tokens > 0 ? `${span.tokens} tok` : span.durText}
              </span>
            </button>
          ))}
        </div>

        {selected && (
          <aside className='mc-trace-inspector' aria-label='Span inspector'>
            <div>
              <strong style={{ fontSize: '0.875rem' }}>{selected.assignment.title}</strong>
              <div style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>
                {selected.assignment.department} · {selected.assignment.assignee}
              </div>
            </div>
            <dl>
              <dt>Status</dt>
              <dd>{selected.assignment.status.replaceAll('_', ' ')}</dd>
              <dt>Model</dt>
              <dd>{selected.attempt?.modelServed || 'Pending run'}</dd>
              <dt>Tokens</dt>
              <dd>{selected.tokens.toLocaleString()}</dd>
              <dt>Cost</dt>
              <dd>${selected.cost.toFixed(4)}</dd>
              <dt>Started</dt>
              <dd>{selected.startMs ? formatStamp(selected.startMs, true) : 'Queued'}</dd>
              <dt>Finished</dt>
              <dd>{selected.endMs && selected.endMs !== selected.startMs ? formatStamp(selected.endMs, true) : '—'}</dd>
            </dl>
            <div
              style={{
                fontSize: '0.75rem',
                color: 'var(--mc-secondary)',
                padding: '8px 10px',
                borderRadius: 10,
                background: 'var(--mc-surface)',
                border: '1px solid var(--mc-line)'
              }}
            >
              {selected.assignment.artifact?.summary || selected.assignment.instructions}
            </div>
            <ToolCallsList
              assignmentId={selected.assignment.id}
              refreshKey={`${selected.assignment.status}:${selected.endMs ?? ''}`}
            />
          </aside>
        )}
      </div>
    </div>
  )
}
