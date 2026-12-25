'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { Download, RefreshCw, ScrollText, Search } from 'lucide-react'

import type { OutboxSnapshot } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'
import { parseToolCalls } from '@/lib/mission-control/tool-calls'
import { getSupabase } from '@/lib/supabase'

import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'

import './track-system.css'

type AuditCategory = 'all' | 'missions' | 'outbox' | 'tool_calls'

type AuditRow = {
  id: string
  category: Exclude<AuditCategory, 'all'>
  timestamp: string
  actor: string
  action: string
  status: string
  statusTone?: 'good' | 'wait' | 'bad' | 'accent'
  summary: string
  missionId?: string
  missionTitle?: string
}

const MAX_ASSIGNMENT_LOOKUPS = 16

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value

  return `"${safe.replaceAll('"', '""')}"`
}

export function AuditView({ onOpenWorkflow }: McViewProps) {
  const { missionsData, refreshAll } = useMissionControl()
  const [category, setCategory] = useState<AuditCategory>('all')
  const [query, setQuery] = useState('')
  const [outboxRows, setOutboxRows] = useState<AuditRow[]>([])
  const [toolRows, setToolRows] = useState<AuditRow[]>([])
  const [loadingExtra, setLoadingExtra] = useState(true)
  const [extraNotice, setExtraNotice] = useState('')

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const loadReceipts = useCallback(async () => {
    setLoadingExtra(true)
    const notes: string[] = []

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) {
        setOutboxRows([])
        setToolRows([])
        setExtraNotice('Sign in to load outbox and tool-call receipts.')

        return
      }

      const headers = { Authorization: 'Bearer ' + token }

      // 1. Outbox receipts
      const outboxPromise = fetch('/api/mission-control/outbox', { cache: 'no-store', headers })
        .then(async response => {
          if (!response.ok) return null

          return (await response.json()) as OutboxSnapshot
        })
        .catch(() => null)

      // 2. Recent assignment tool-call receipts (capped for speed)
      const recentAssignments = missions
        .flatMap(mission =>
          mission.assignments.map(assignment => ({
            assignmentId: assignment.id,
            missionId: mission.id,
            missionTitle: mission.title,
            updatedAt: mission.updatedAt
          }))
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, MAX_ASSIGNMENT_LOOKUPS)

      const toolPromises = recentAssignments.map(async ref => {
        try {
          const response = await fetch(`/api/mission-control/tool-calls?assignmentId=${ref.assignmentId}`, {
            cache: 'no-store',
            headers
          })

          if (!response.ok) return []
          const data = (await response.json()) as { toolCalls?: unknown }

          return parseToolCalls(data.toolCalls).map<AuditRow>(call => ({
            id: `tool:${call.id}`,
            category: 'tool_calls',
            timestamp: call.createdAt,
            actor: call.profile,
            action: call.tool,
            status: call.outcome,
            statusTone: call.outcome === 'ok' ? 'good' : call.outcome === 'refused' ? 'wait' : 'bad',
            summary: `${call.detail || 'Recorded tool call'} (digest ${call.argsDigest.slice(0, 10)})`,
            missionId: ref.missionId,
            missionTitle: ref.missionTitle
          }))
        } catch {
          return []
        }
      })

      const [outboxData, ...toolLists] = await Promise.all([outboxPromise, ...toolPromises])

      if (outboxData?.items) {
        setOutboxRows(
          outboxData.items.map<AuditRow>(item => ({
            id: `outbox:${item.id}`,
            category: 'outbox',
            timestamp: item.sentAt ?? item.createdAt,
            actor: item.channel ?? 'outbox',
            action: item.priority ? `outbox.${item.priority}` : 'outbox.message',
            status: item.status,
            statusTone:
              item.status === 'sent'
                ? 'good'
                : item.status === 'failed'
                  ? 'bad'
                  : item.status === 'held' || item.status === 'queued'
                    ? 'wait'
                    : undefined,
            summary: item.error ? `${item.title} (${item.error})` : item.title,
            missionId: item.missionId ?? undefined,
            missionTitle: item.missionTitle ?? undefined
          }))
        )
      } else {
        setOutboxRows([])
        notes.push('Outbox receipts unavailable.')
      }

      setToolRows(toolLists.flat())
      setExtraNotice(notes.join(' '))
    } finally {
      setLoadingExtra(false)
    }
  }, [missions])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads receipts after mount/mission changes
    void loadReceipts()
  }, [loadReceipts])

  const missionRows = useMemo<AuditRow[]>(() => {
    const out: AuditRow[] = []

    for (const mission of missions) {
      for (const event of mission.audit) {
        const tone =
          event.action.includes('block') || event.action.includes('expired')
            ? 'bad'
            : event.action.includes('return')
              ? 'wait'
              : event.action.includes('accept') || event.action.includes('complete')
                ? 'good'
                : undefined

        out.push({
          id: `mission:${event.id}`,
          category: 'missions',
          timestamp: event.createdAt,
          actor: event.actor,
          action: event.action,
          status: event.action.replaceAll('_', ' '),
          statusTone: tone,
          summary: event.note || mission.title,
          missionId: mission.id,
          missionTitle: mission.title
        })
      }
    }

    return out
  }, [missions])

  const allRows = useMemo(() => {
    return [...missionRows, ...outboxRows, ...toolRows].sort((a, b) => b.timestamp.localeCompare(a.timestamp))
  }, [missionRows, outboxRows, toolRows])

  const counts = useMemo<Record<AuditCategory, number>>(
    () => ({
      all: allRows.length,
      missions: missionRows.length,
      outbox: outboxRows.length,
      tool_calls: toolRows.length
    }),
    [allRows.length, missionRows.length, outboxRows.length, toolRows.length]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()

    return allRows.filter(row => {
      if (category !== 'all' && row.category !== category) return false
      if (!q) return true

      return (
        row.action.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        row.status.toLowerCase().includes(q) ||
        row.summary.toLowerCase().includes(q) ||
        (row.missionTitle ?? '').toLowerCase().includes(q)
      )
    })
  }, [allRows, category, query])

  function exportCsv() {
    const header = ['timestamp', 'category', 'actor', 'action', 'status', 'mission', 'summary']

    const lines = [
      header.map(csvCell).join(','),
      ...filtered.map(row =>
        [
          row.timestamp,
          row.category,
          row.actor,
          row.action,
          row.status,
          row.missionTitle ?? '',
          row.summary
        ]
          .map(csvCell)
          .join(',')
      )
    ]

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = `mission-control-audit-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const handleRefresh = useCallback(() => {
    void Promise.allSettled([refreshAll(), loadReceipts()])
  }, [loadReceipts, refreshAll])

  const categoryLabel = (cat: AuditRow['category']) =>
    cat === 'missions' ? 'Mission' : cat === 'outbox' ? 'Outbox' : 'Tool call'

  return (
    <section className='mc-v2-page' aria-label='Audit log'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Track</span>
          <h1>Audit log</h1>
          <p>
            {allRows.length} recorded event{allRows.length === 1 ? '' : 's'} across missions, outbox receipts, and agent
            tool calls.
          </p>
        </div>

        <div className='mc-ts-actions'>
          <button type='button' className='mc-v2-btn' disabled={loadingExtra} onClick={handleRefresh}>
            <RefreshCw size={14} className={loadingExtra ? 'mc-v2-spin' : undefined} aria-hidden='true' />
            Refresh
          </button>
          <button type='button' className='mc-v2-btn is-primary' disabled={filtered.length === 0} onClick={exportCsv}>
            <Download size={14} aria-hidden='true' />
            Export CSV
          </button>
        </div>
      </header>

      <article className='mc-v2-card'>
        <div className='mc-ts-toolbar'>
          <div className='mc-ts-chips' role='group' aria-label='Filter audit category'>
            {(
              [
                ['all', 'All'],
                ['missions', 'Missions'],
                ['outbox', 'Outbox'],
                ['tool_calls', 'Tool calls']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type='button'
                className='mc-ts-chip'
                aria-pressed={category === id}
                onClick={() => setCategory(id)}
              >
                <span>{label}</span>
                <span className='mc-ts-chip-count'>{counts[id]}</span>
              </button>
            ))}
          </div>

          <label className='mc-ts-search'>
            <Search size={14} aria-hidden='true' />
            <input
              type='search'
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder='Search actor, action, mission, or detail'
              aria-label='Search audit log'
            />
          </label>
        </div>

        {extraNotice && <p className='mc-v2-note'>{extraNotice}</p>}

        {filtered.length === 0 ? (
          <div className='mc-v2-empty'>
            <ScrollText size={20} aria-hidden='true' />
            <strong>{loadingExtra ? 'Loading audit receipts...' : 'No matching entries'}</strong>
            <p className='mc-v2-note'>
              {query.trim()
                ? 'Try clearing your search term or switching category.'
                : 'Mission events, outbox dispatches, and tool calls appear here as they happen.'}
            </p>
          </div>
        ) : (
          <div className='mc-v2-table-wrap'>
            <table className='mc-v2-table'>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Source</th>
                  <th>Actor</th>
                  <th>Action / Status</th>
                  <th>Mission</th>
                  <th>Summary</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(row => (
                  <tr key={row.id}>
                    <td className='mc-ts-mono'>
                      <time dateTime={row.timestamp}>{formatStamp(row.timestamp, true)}</time>
                    </td>
                    <td>
                      <span className='mc-v2-pill'>{categoryLabel(row.category)}</span>
                    </td>
                    <td className='mc-ts-mono'>{row.actor}</td>
                    <td>
                      <span className='mc-v2-pill' data-tone={row.statusTone}>
                        {row.category === 'tool_calls' ? `${row.action} (${row.status})` : row.status}
                      </span>
                    </td>
                    <td>
                      {row.missionId ? (
                        <button
                          type='button'
                          className='mc-ts-link-btn'
                          onClick={() => onOpenWorkflow(row.missionId as string)}
                        >
                          {row.missionTitle || 'Open workflow'}
                        </button>
                      ) : (
                        <span className='mc-v2-note'>None</span>
                      )}
                    </td>
                    <td className='mc-ts-truncate'>{row.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </section>
  )
}
