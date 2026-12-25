'use client'

import { useMemo, useState, type CSSProperties } from 'react'

import { ChevronDown, Download } from 'lucide-react'

import { buildDatasetAuditRows, useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, PageHeader, RunIcon, SearchField } from '../ui'

const PAGE_SIZE = 8

function escapeCsvCell(value: string): string {
  const safe = value.replace(/"/g, '""')

  return /[",\n]/.test(safe) ? `"${safe}"` : safe
}

export function AuditView() {
  const dataset = useDataset()
  const { approvedIds, sessionAuditEvents, showToast } = useDashboard()
  const [query, setQuery] = useState('')
  const [deptFilter, setDeptFilter] = useState('')
  const [page, setPage] = useState(0)

  const allRows = useMemo(
    () => [...sessionAuditEvents, ...buildDatasetAuditRows(dataset, approvedIds)],
    [approvedIds, dataset, sessionAuditEvents]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()

    return allRows.filter(row => {
      if (deptFilter && row.deptSlug !== deptFilter) return false
      if (!q) return true

      return `${row.actorName} ${row.title} ${row.deptName} ${row.resultLabel}`
        .toLowerCase()
        .includes(q)
    })
  }, [allRows, deptFilter, query])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages - 1)
  const slice = filtered.slice(currentPage * PAGE_SIZE, currentPage * PAGE_SIZE + PAGE_SIZE)

  const handleQuery = (next: string) => {
    setQuery(next)
    setPage(0)
  }

  const handleDept = (next: string) => {
    setDeptFilter(next)
    setPage(0)
  }

  const handleExportCsv = () => {
    const header = ['Time', 'Actor', 'Role kind', 'Event', 'Department', 'Result']

    const lines = filtered.map(row =>
      [
        row.time,
        row.actorName,
        dataset.roleKindLabel[row.actorKind],
        row.title,
        row.deptName,
        row.resultLabel
      ]
        .map(escapeCsvCell)
        .join(',')
    )

    const csv = [header.join(','), ...lines].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')

    link.href = url
    link.download = dataset.exportFilename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    showToast(`Exported ${filtered.length} rows to ${dataset.exportFilename}.`)
  }

  return (
    <div className="bfs-view">
      <PageHeader
        title="Audit Logs"
        description={dataset.copy.audit.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={handleExportCsv}>
              <Download aria-hidden="true" />
              Export
            </button>
          </div>
        }
      />

      <section className="bfs-card overflow-hidden">
        <div className="bfs-tools bfs-tools-in">
          <SearchField value={query} onChange={handleQuery} placeholder="Filter the log" />
          <label className="bfs-sel">
            <span className="bfs-sr">Department</span>
            <select value={deptFilter} onChange={event => handleDept(event.target.value)}>
              <option value="">All departments</option>
              {dataset.runs.map(run => (
                <option key={run.slug} value={run.slug}>
                  {run.department}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </label>
        </div>

        {slice.length === 0 ? (
          <EmptyNotice text="Nothing matches that." />
        ) : (
          <div className="bfs-tbl" style={{ '--c': '.5fr 1.4fr 2fr 1.1fr auto' } as CSSProperties}>
            <div className="bfs-tr bfs-th">
              <span>Time</span>
              <span>Who</span>
              <span>What happened</span>
              <span>Department</span>
              <span>Result</span>
            </div>
            {slice.map(row => (
              <div key={row.id} className="bfs-tr">
                <span className="bfs-x bfs-tn">{row.time}</span>
                <div className="bfs-who">
                  <span className="bfs-ic bfs-ic-soft">
                    <RunIcon name={row.actorIcon} />
                  </span>
                  <span className="bfs-mid">
                    <b>{row.actorName}</b>
                    <span>{dataset.roleKindLabel[row.actorKind]}</span>
                  </span>
                </div>
                <span className="bfs-x bfs-x-keep">{row.title}</span>
                <span className="bfs-x flex items-center gap-1.5">
                  <i
                    className="bfs-hue"
                    style={{ background: dataset.deptHues[row.deptSlug] ?? dataset.canvasTheme.olive }}
                    aria-hidden="true"
                  />
                  {row.deptName}
                </span>
                <BadgePill tone={row.resultTone}>{row.resultLabel}</BadgePill>
              </div>
            ))}
          </div>
        )}

        <footer className="bfs-pg">
          <span>
            {filtered.length > 0
              ? `Showing ${currentPage * PAGE_SIZE + 1} to ${Math.min(
                  filtered.length,
                  currentPage * PAGE_SIZE + PAGE_SIZE
                )} of ${filtered.length}`
              : ''}
          </span>
          {totalPages > 1 && (
            <div>
              {Array.from({ length: totalPages }, (_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Page ${idx + 1}`}
                  aria-current={idx === currentPage ? 'page' : undefined}
                  onClick={() => setPage(idx)}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          )}
        </footer>
      </section>
    </div>
  )
}
