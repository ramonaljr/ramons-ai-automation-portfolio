'use client'

import { useMemo, useState } from 'react'

import { FileSpreadsheet, FileText, Play, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { KNOWLEDGE_SOURCES } from '../data'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, KpiCard, Modal, PageHeader, PillTabs, Ring, SearchField, Sparkline } from '../ui'

type SourceFilter = 'all' | 'sheet' | 'doc'

export function KnowView() {
  const reducedMotion = Boolean(useReducedMotion())
  const { openTaskCanvas } = useDashboard()

  const [filter, setFilter] = useState<SourceFilter>('all')
  const [query, setQuery] = useState<string>('')
  const [selectedSourceId, setSelectedSourceId] = useState<string>(KNOWLEDGE_SOURCES[0]?.id ?? '')
  const [addOpen, setAddOpen] = useState(false)

  const sheetCount = KNOWLEDGE_SOURCES.filter(source => source.kind === 'sheet').length
  const docCount = KNOWLEDGE_SOURCES.filter(source => source.kind === 'doc').length

  const filteredSources = useMemo(() => {
    const q = query.trim().toLowerCase()

    return KNOWLEDGE_SOURCES.filter(source => {
      if (filter !== 'all' && source.kind !== filter) return false
      if (!q) return true

      return `${source.name} ${source.summary} ${source.usedBy}`.toLowerCase().includes(q)
    })
  }, [filter, query])

  const selectedSource = useMemo(() => {
    return (
      filteredSources.find(source => source.id === selectedSourceId) ??
      KNOWLEDGE_SOURCES.find(source => source.id === selectedSourceId) ??
      filteredSources[0] ??
      KNOWLEDGE_SOURCES[0]
    )
  }, [filteredSources, selectedSourceId])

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
        description="The facts your Brightfold Solar roles may use. If it is not in here, they may not promise it."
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
          value={KNOWLEDGE_SOURCES.length}
          detail={`${sheetCount} sheets, ${docCount} documents`}
        />
        <KpiCard
          title="Read today"
          value={41}
          detail="By Brightfold Solar roles"
          visual={<Sparkline values={[3, 5, 4, 7, 6, 9, 7]} bars />}
        />
        <KpiCard
          title="Up to date"
          value="100%"
          detail="Checked this morning"
          visual={<Ring value={100} label="up to date" color="#93a955" size={58} showPercent />}
        />
        <KpiCard title="Kept in" value="Google" detail="Sheets and Docs" />
      </div>

      <div className="bfs-tools">
        <PillTabs<SourceFilter>
          options={[
            { id: 'all', label: `All ${KNOWLEDGE_SOURCES.length}` },
            { id: 'sheet', label: `Sheets ${sheetCount}` },
            { id: 'doc', label: `Documents ${docCount}` }
          ]}
          value={filter}
          onChange={setFilter}
          layoutId="know-filter-pill"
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
          <h2>Why this matters</h2>
          <p className="mt-2 mb-4">
            Dana mentioned $8,200 for the 10 kWh battery while our price list says $9,800. Checking sent back
            unsupported claims twice, and Price check flagged the stray $8,200 figure before you reviewed the draft in
            Slack.
          </p>
          <dl>
            <dt>Checked against</dt>
            <dd>Price list</dd>
            <dt>Caught by</dt>
            <dd>Checking &amp; Price check</dd>
            <dt>Reached Dana</dt>
            <dd>No</dd>
          </dl>
          <button
            type="button"
            className="bfs-sm"
            onClick={() => openTaskCanvas('sales-dana', 'play')}
          >
            <Play aria-hidden="true" />
            See it happen
          </button>
        </section>
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a knowledge source"
        description="In a live Brightfold Solar workspace, approved facts stay in Google Sheets and Google Docs so your team can update a price or rule once."
        footer={
          <button type="button" className="bfs-btn" onClick={() => setAddOpen(false)}>
            Got it
          </button>
        }
      >
        <div className="grid gap-3 text-sm text-[var(--bfs-text)]">
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3.5">
            <b className="text-[var(--bfs-ink)]">Google Sheets (fixed facts)</b>
            <p className="mt-1">Solar price lists, panel and battery stock, electrical permit lead times, and crew site visit slots are read directly by n8n automations.</p>
          </div>
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3.5">
            <b className="text-[var(--bfs-ink)]">Google Docs (plain guidance)</b>
            <p className="mt-1">Solar and battery warranty terms and plain-English writing guides give AI agents clear limits on what they may promise.</p>
          </div>
          <p className="text-xs">
            Sample dashboard only. No Google Drive account is connected here.
          </p>
        </div>
      </Modal>
    </motion.div>
  )
}
