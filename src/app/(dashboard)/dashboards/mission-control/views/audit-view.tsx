'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { ChevronLeft, ChevronRight, Download, RefreshCw, ScrollText, X } from 'lucide-react'

import type { OutboxSnapshot } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'
import { parseToolCalls } from '@/lib/mission-control/tool-calls'
import { getSupabase } from '@/lib/supabase'

import { emitMcToast, McSearchField } from '../components/tokari-ui'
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
  detail?: string
  digest?: string
  missionId?: string
  missionTitle?: string
}

const PAGE_SIZE = 20

function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value

  return `"${safe.replaceAll('"', '""')}"`
}

export function AuditView({ onOpenWorkflow }: McViewProps) {
  const { missionsData, liveTick, refreshAll } = useMissionControl()
  const [category, setCategory] = useState<AuditCategory>('all')
  const [actorFilter, setActorFilter] = useState<string>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null)
  const [outboxRows, setOutboxRows] = useState<AuditRow[]>([])
  const [toolRows, setToolRows] = useState<AuditRow[]>([])
  const [loadingExtra, setLoadingExtra] = useState(true)
  const [extraNotice, setExtraNotice] = useState('')

  const seqRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const missionTitleMap = useMemo(
    () => new Map(missions.map(mission => [mission.id, mission.title])),
    [missions]
  )

  const loadReceipts = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()

    controllerRef.current = controller
    const seq = ++seqRef.current

    setLoadingExtra(true)
    const notes: string[] = []

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) {
        if (seq === seqRef.current) {
          setOutboxRows([])
          setToolRows([])
          setExtraNotice('Sign in to load outbox and tool-call receipts.')
        }

        return
      }

      const headers = { Authorization: 'Bearer ' + token }

      const [outboxResult, toolResult] = await Promise.allSettled([
        fetch('/api/mission-control/outbox', {
          cache: 'no-store',
          headers,
          signal: controller.signal
        }).then(async response => {
          if (!response.ok) return null

          return (await response.json()) as OutboxSnapshot
        }),
        fetch('/api/mission-control/tool-calls?limit=150', {
          cache: 'no-store',
          headers,
          signal: controller.signal
        }).then(async response => {
          if (!response.ok) return null

          return (await response.json()) as { toolCalls?: unknown; available?: boolean }
        })
      ])

      if (controller.signal.aborted || seq !== seqRef.current) return

      const outboxData = outboxResult.status === 'fulfilled' ? outboxResult.value : null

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
            detail: item.error || item.title,
            missionId: item.missionId ?? undefined,
            missionTitle: item.missionTitle ?? undefined
          }))
        )
      } else {
        setOutboxRows([])
        notes.push('Outbox receipts unavailable.')
      }

      const toolData = toolResult.status === 'fulfilled' ? toolResult.value : null

      if (toolData && Array.isArray(toolData.toolCalls)) {
        const rawMeta = new Map<string, { missionId?: string }>()

        for (const raw of toolData.toolCalls) {
          if (raw && typeof raw === 'object' && 'id' in raw) {
            const rec = raw as { id?: unknown; missionId?: unknown }

            if (typeof rec.id === 'string') {
              rawMeta.set(rec.id, {
                missionId: typeof rec.missionId === 'string' ? rec.missionId : undefined
              })
            }
          }
        }

        const parsed = parseToolCalls(toolData.toolCalls)

        setToolRows(
          parsed.map<AuditRow>(call => ({
            id: `tool:${call.id}`,
            category: 'tool_calls',
            timestamp: call.createdAt,
            actor: call.profile,
            action: call.tool,
            status: call.outcome,
            statusTone: call.outcome === 'ok' ? 'good' : call.outcome === 'refused' ? 'wait' : 'bad',
            summary: `${call.detail || 'Recorded tool call'} (digest ${call.argsDigest.slice(0, 10)})`,
            detail: call.detail || 'Recorded tool call (arguments redacted; digest retained).',
            digest: call.argsDigest,
            missionId: rawMeta.get(call.id)?.missionId
          }))
        )
      } else {
        setToolRows([])

        if (toolData?.available === false) {
          notes.push('Tool-call log table is not enabled yet.')
        } else {
          notes.push('Tool-call receipts unavailable.')
        }
      }

      setExtraNotice(notes.join(' '))
    } finally {
      if (seq === seqRef.current) setLoadingExtra(false)
    }
  }, [])

  // Keyed strictly to liveTick (not raw missions reference identity) to avoid request storms.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads batched receipts on mount and liveTick
    void loadReceipts()

    return () => {
      controllerRef.current?.abort()
    }
  }, [loadReceipts, liveTick])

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
          detail: event.note || mission.title,
          missionId: mission.id,
          missionTitle: mission.title
        })
      }
    }

    return out
  }, [missions])

  const allRows = useMemo(() => {
    const enrichedTools = toolRows.map(row =>
      row.missionId && !row.missionTitle
        ? { ...row, missionTitle: missionTitleMap.get(row.missionId) }
        : row
    )

    return [...missionRows, ...outboxRows, ...enrichedTools].sort((a, b) => b.timestamp.localeCompare(a.timestamp))
  }, [missionRows, missionTitleMap, outboxRows, toolRows])

  const actors = useMemo(() => {
    const set = new Set<string>()

    for (const row of allRows) {
      if (row.actor) set.add(row.actor)
    }

    return [...set].sort((a, b) => a.localeCompare(b))
  }, [allRows])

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
      if (actorFilter !== 'all' && row.actor !== actorFilter) return false
      if (!q) return true

      return (
        row.action.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        row.status.toLowerCase().includes(q) ||
        row.summary.toLowerCase().includes(q) ||
        (row.missionTitle ?? '').toLowerCase().includes(q)
      )
    })
  }, [actorFilter, allRows, category, query])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const startIdx = (safePage - 1) * PAGE_SIZE
  const pageRows = useMemo(() => filtered.slice(startIdx, startIdx + PAGE_SIZE), [filtered, startIdx])

  const selectedRow = useMemo(
    () => (selectedRowId ? filtered.find(row => row.id === selectedRowId) ?? null : null),
    [filtered, selectedRowId]
  )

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
    emitMcToast(`Exported ${filtered.length} audit row${filtered.length === 1 ? '' : 's'} to CSV`, 'ok')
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
                onClick={() => {
                  setCategory(id)
                  setPage(1)
                }}
              >
                <span>{label}</span>
                <span className='mc-ts-chip-count'>{counts[id]}</span>
              </button>
            ))}
          </div>

          <div className='mc-ts-filter-right'>
            <label className='mc-v2-sr' htmlFor='mc-audit-actor'>
              Filter by actor
            </label>
            <select
              id='mc-audit-actor'
              className='mc-ts-select'
              value={actorFilter}
              onChange={event => {
                setActorFilter(event.target.value)
                setPage(1)
              }}
            >
              <option value='all'>All actors</option>
              {actors.map(actor => (
                <option key={actor} value={actor}>
                  {actor}
                </option>
              ))}
            </select>

            <McSearchField
              value={query}
              onChange={next => {
                setQuery(next)
                setPage(1)
              }}
              placeholder='Search actor, action, mission…'
              ariaLabel='Search audit log'
            />
          </div>
        </div>

        {extraNotice && <p className='mc-v2-note'>{extraNotice}</p>}

        {filtered.length === 0 ? (
          <div className='mc-v2-empty'>
            <ScrollText size={20} aria-hidden='true' />
            <strong>{loadingExtra ? 'Loading audit receipts...' : 'No matching entries'}</strong>
            <p className='mc-v2-note'>
              {query.trim() || actorFilter !== 'all'
                ? 'Try clearing your search or actor filter.'
                : 'Mission events, outbox dispatches, and tool calls appear here as they happen.'}
            </p>
          </div>
        ) : (
          <>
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
                  {pageRows.map(row => {
                    const expanded = selectedRowId === row.id

                    return (
                      <Fragment key={row.id}>
                        <tr
                          className={`mc-ts-audit-row${expanded ? ' is-selected' : ''}`}
                          onClick={() => setSelectedRowId(current => (current === row.id ? null : row.id))}
                        >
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
                                onClick={event => {
                                  event.stopPropagation()
                                  onOpenWorkflow(row.missionId as string)
                                }}
                              >
                                {row.missionTitle || 'Open workflow'}
                              </button>
                            ) : (
                              <span className='mc-v2-note'>None</span>
                            )}
                          </td>
                          <td className='mc-ts-truncate'>{row.summary}</td>
                        </tr>
                        {expanded && (
                          <tr className='mc-ts-audit-detail-row'>
                            <td colSpan={6}>
                              <div className='mc-ts-audit-drawer'>
                                <div className='mc-ts-detail-head'>
                                  <strong>Event detail</strong>
                                  <button
                                    type='button'
                                    className='mc-v2-btn is-sm is-ghost'
                                    aria-label='Close detail'
                                    onClick={() => setSelectedRowId(null)}
                                  >
                                    <X size={13} aria-hidden='true' />
                                    Close
                                  </button>
                                </div>
                                <dl className='mc-ts-dl'>
                                  <div>
                                    <dt>Event ID</dt>
                                    <dd className='mc-ts-mono'>{row.id}</dd>
                                  </div>
                                  <div>
                                    <dt>Timestamp</dt>
                                    <dd className='mc-ts-mono'>{row.timestamp}</dd>
                                  </div>
                                  <div>
                                    <dt>Source</dt>
                                    <dd>{categoryLabel(row.category)}</dd>
                                  </div>
                                  <div>
                                    <dt>Actor</dt>
                                    <dd className='mc-ts-mono'>{row.actor}</dd>
                                  </div>
                                  <div>
                                    <dt>Action</dt>
                                    <dd className='mc-ts-mono'>{row.action}</dd>
                                  </div>
                                  {row.digest && (
                                    <div>
                                      <dt>Args digest</dt>
                                      <dd className='mc-ts-mono'>{row.digest}</dd>
                                    </div>
                                  )}
                                </dl>
                                <p className='mc-ts-detail-copy'>{row.detail || row.summary}</p>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className='mc-ts-pagination'>
              <span className='mc-v2-note'>
                Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filtered.length)} of {filtered.length}
                {selectedRow ? ` · Selected: ${selectedRow.action}` : ''}
              </span>

              <div className='mc-ts-actions'>
                <button
                  type='button'
                  className='mc-v2-btn is-sm'
                  disabled={safePage <= 1}
                  onClick={() => setPage(current => Math.max(1, current - 1))}
                >
                  <ChevronLeft size={14} aria-hidden='true' />
                  Prev
                </button>
                <span className='mc-ts-mono'>
                  {safePage} / {totalPages}
                </span>
                <button
                  type='button'
                  className='mc-v2-btn is-sm'
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(current => Math.min(totalPages, current + 1))}
                >
                  Next
                  <ChevronRight size={14} aria-hidden='true' />
                </button>
              </div>
            </div>
          </>
        )}
      </article>
    </section>
  )
}
