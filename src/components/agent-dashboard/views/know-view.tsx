'use client'

import { useMemo, useState } from 'react'

import { FileSpreadsheet, FileText, Play, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, KpiCard, Modal, PageHeader, PillTabs, Ring, SearchField, Sparkline } from '../ui'

type SourceFilter = 'all' | 'sheet' | 'doc'

export function KnowView() {
  const reducedMotion = Boolean(useReducedMotion())
  const dataset = useDataset()
  const { openTaskCanvas } = useDashboard()

  const [filter, setFilter] = useState<SourceFilter>('all')
  const [query, setQuery] = useState<string>('')
  const [selectedSourceId, setSelectedSourceId] = useState<string>(dataset.knowledgeSources[0]?.id ?? '')
  const [addOpen, setAddOpen] = useState(false)

  const sheetCount = dataset.knowledgeSources.filter(source => source.kind === 'sheet').length
  const docCount = dataset.knowledgeSources.filter(source => source.kind === 'doc').length

  const filteredSources = useMemo(() => {
    const q = query.trim().toLowerCase()

    return dataset.knowledgeSources.filter(source => {
      if (filter !== 'all' && source.kind !== filter) return false
      if (!q) return true

      return `${source.name} ${source.summary} ${source.usedBy}`.toLowerCase().includes(q)
    })
  }, [dataset.knowledgeSources, filter, query])

  const selectedSource = useMemo(() => {
    return (
      filteredSources.find(source => source.id === selectedSourceId) ??
      dataset.knowledgeSources.find(source => source.id === selectedSourceId) ??
      filteredSources[0] ??
      dataset.knowledgeSources[0]
    )
  }, [dataset.knowledgeSources, filteredSources, selectedSourceId])

  const enterProps = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.4, ease: [0.2, 0.8, 0.2, 1] as const }
      }

  return (
    <motion.div className="bfs-view" {...enterProps}>
      <PageHeader
        title="Knowledge Base"
        description={dataset.copy.know.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button
              type="button"
              className="bfs-btn"
              onClick={() => setAddOpen(true)}
            >
              <Plus aria-hidden="true" />
              Add source
            </button>
          </div>
        }
      />

      <div className="bfs-kpis bfs-kpis-4">
        <KpiCard
          title="Sources"
          value={dataset.knowledgeSources.length}
          detail={`${sheetCount} ${sheetCount === 1 ? 'sheet' : 'sheets'}, ${docCount} ${docCount === 1 ? 'document' : 'documents'}`}
        />
        <KpiCard
          title="Read today"
          value={dataset.copy.know.readTodayCount}
          detail={dataset.copy.know.readTodayDetail}
          visual={<Sparkline values={dataset.copy.know.readTodaySparkline} bars />}
        />
        <KpiCard
          title="Up to date"
          value="100%"
          detail="Checked this morning"
          visual={<Ring value={100} label="up to date" color={dataset.canvasTheme.olive} size={58} showPercent />}
        />
        <KpiCard
          title="Kept in"
          value={dataset.copy.know.keptInValue}
          detail={dataset.copy.know.keptInDetail}
        />
      </div>

      <div className="bfs-tools">
        <PillTabs<SourceFilter>
          options={[
            { id: 'all', label: `All ${dataset.knowledgeSources.length}` },
            { id: 'sheet', label: `Sheets ${sheetCount}` },
            { id: 'doc', label: `Documents ${docCount}` }
          ]}
          value={filter}
          onChange={setFilter}
          layoutId={`know-filter-pill-${dataset.id}`}
          ariaLabel="Filter knowledge sources"
        />
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search sources"
          ariaLabel="Search sources"
        />
      </div>

      <div className="bfs-side2">
        <div className="grid gap-4 min-w-0">
          <section className="bfs-card min-w-0">
            {filteredSources.length > 0 ? (
              <div
                className="bfs-tbl bfs-tbl-interactive"
                style={{ '--c': '2.4fr 1.2fr 1fr auto' } as React.CSSProperties}
              >
                <div className="bfs-tr bfs-th">
                  <span>Name</span>
                  <span>Used by</span>
                  <span>Last read</span>
                  <span>Status</span>
                </div>
                {filteredSources.map(source => {
                  const isSelected = selectedSource?.id === source.id

                  return (
                    <button
                      key={source.id}
                      type="button"
                      className="bfs-tr bfs-source-row text-left"
                      aria-pressed={isSelected}
                      onClick={() => setSelectedSourceId(source.id)}
                    >
                      <div className="bfs-who">
                        <span className={`bfs-ic bfs-ic-soft ${source.kind === 'sheet' ? 'bfs-ic-sheet' : 'bfs-ic-doc'}`}>
                          {source.kind === 'sheet' ? (
                            <FileSpreadsheet aria-hidden="true" />
                          ) : (
                            <FileText aria-hidden="true" />
                          )}
                        </span>
                        <span className="bfs-mid">
                          <b>{source.name}</b>
                          <span>{source.summary}</span>
                        </span>
                      </div>
                      <span className="bfs-x">{source.usedBy}</span>
                      <span className="bfs-x">{source.lastRead}</span>
                      <BadgePill tone={isSelected ? 'k' : 'g'}>{isSelected ? 'Previewing' : 'Ready'}</BadgePill>
                    </button>
                  )
                })}
              </div>
            ) : (
              <EmptyNotice text="Nothing matches that search." />
            )}
          </section>

          {selectedSource && (
            <section className="bfs-card bfs-preview-panel min-w-0" aria-live="polite">
              <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2>{selectedSource.name} preview</h2>
                  <p className="mt-0.5 text-sm text-[var(--bfs-text)]">
                    Sample rows read by {selectedSource.usedBy} ({selectedSource.kind === 'sheet' ? 'Google Sheet' : 'Google Doc'}).
                  </p>
                </div>
                <BadgePill tone="n">Sample data</BadgePill>
              </header>
              <div className="overflow-x-auto">
                <table className="bfs-preview-table w-full border-collapse text-left text-sm">
                  <thead>
                    <tr>
                      {selectedSource.previewColumns.map(col => (
                        <th key={col} scope="col">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {selectedSource.previewRows.map((row, rowIndex) => (
                      <tr key={`${selectedSource.id}-row-${rowIndex}`}>
                        {row.map((cell, cellIndex) => (
                          <td key={`${selectedSource.id}-cell-${rowIndex}-${cellIndex}`}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <section className="bfs-card min-w-0">
          <h2>{dataset.copy.know.whyTitle}</h2>
          <p className="mt-2 mb-4">
            {dataset.copy.know.whyBody}
          </p>
          <dl>
            {dataset.copy.know.whyRows.map(row => (
              <div key={row.label} className="contents">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            className="bfs-sm"
            onClick={() => openTaskCanvas(dataset.heroTaskId, 'play')}
          >
            <Play aria-hidden="true" />
            See it happen
          </button>
        </section>
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={dataset.copy.know.addModalTitle}
        description={dataset.copy.know.addModalDesc}
        footer={
          <button type="button" className="bfs-btn" onClick={() => setAddOpen(false)}>
            Got it
          </button>
        }
      >
        <div className="grid gap-3 text-sm text-[var(--bfs-text)]">
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3.5">
            <b className="text-[var(--bfs-ink)]">{dataset.copy.know.addModalSheetsTitle}</b>
            <p className="mt-1">{dataset.copy.know.addModalSheetsBody}</p>
          </div>
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3.5">
            <b className="text-[var(--bfs-ink)]">{dataset.copy.know.addModalDocsTitle}</b>
            <p className="mt-1">{dataset.copy.know.addModalDocsBody}</p>
          </div>
          <p className="text-xs">
            {dataset.copy.know.addModalFooter}
          </p>
        </div>
      </Modal>
    </motion.div>
  )
}
