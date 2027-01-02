'use client'

import { useMemo, useState } from 'react'

import { Plug, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, Modal, PageHeader, PillTabs, SearchField, UiIcon } from '../ui'

type LinkFilter = 'all' | 'on' | 'msg' | 'data' | 'run'

export function IntegrationsView() {
  const dataset = useDataset()
  const { connectedIntegrations, connectIntegration, disconnectIntegration, showToast } = useDashboard()
  const [filter, setFilter] = useState<LinkFilter>('all')
  const [query, setQuery] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const reduced = useReducedMotion()

  const optionalConnectors = useMemo(
    () => dataset.integrations.filter(item => !item.defaultConnected),
    [dataset.integrations]
  )

  const connectedCount = useMemo(
    () => dataset.integrations.filter(item => connectedIntegrations.has(item.id)).length,
    [connectedIntegrations, dataset.integrations]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()

    return dataset.integrations.filter(item => {
      const isConnected = connectedIntegrations.has(item.id)

      const matchesFilter =
        filter === 'all' || (filter === 'on' ? isConnected : item.group === filter)

      if (!matchesFilter) return false
      if (!q) return true

      return `${item.name} ${item.summary} ${item.group}`.toLowerCase().includes(q)
    })
  }, [connectedIntegrations, dataset.integrations, filter, query])

  const options = [
    { id: 'all' as const, label: `All ${dataset.integrations.length}` },
    { id: 'on' as const, label: `Connected ${connectedCount}` },
    { id: 'msg' as const, label: 'Messages' },
    { id: 'data' as const, label: 'Records' },
    { id: 'run' as const, label: 'Engine' }
  ]

  return (
    <div className="bfs-view">
      <PageHeader
        title="Integrations"
        description={dataset.copy.links.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={() => setAddOpen(true)}>
              <Plus aria-hidden="true" />
              Add integration
            </button>
          </div>
        }
      />

      <div className="bfs-tools">
        <PillTabs
          options={options}
          value={filter}
          onChange={setFilter}
          layoutId={`bfs-links-filter-${dataset.id}`}
          ariaLabel="Filter integrations"
        />
        <SearchField value={query} onChange={setQuery} placeholder="Search integrations" />
      </div>

      <div className="bfs-cards bfs-three">
        {filtered.length === 0 ? (
          <div className="bfs-card bfs-nil">
            <EmptyNotice text="Nothing matches that." />
          </div>
        ) : (
          filtered.map((item, idx) => {
            const connected = connectedIntegrations.has(item.id)

            return (
              <motion.section
                key={item.id}
                layout={!reduced}
                initial={reduced ? false : { opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: reduced ? 0 : idx * 0.03, ease: [0.2, 0.8, 0.2, 1] }}
                className="bfs-card bfs-app-card flex h-full flex-col gap-1.5"
              >
                <header className="mb-3 flex items-center justify-between gap-2">
                  <span className="bfs-ic" style={{ background: item.tint, color: dataset.canvasTheme.ink }}>
                    <UiIcon name={item.icon} />
                  </span>
                  {connected ? (
                    <div className="flex items-center gap-2">
                      <BadgePill tone="g">Connected</BadgePill>
                      {!item.defaultConnected && (
                        <button
                          type="button"
                          className="bfs-sm"
                          onClick={() => disconnectIntegration(item.id)}
                        >
                          Disconnect
                        </button>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="bfs-sm"
                      onClick={() => connectIntegration(item.id)}
                    >
                      Set up
                    </button>
                  )}
                </header>
                <b className="text-[1rem] text-[var(--bfs-ink)]">{item.name}</b>
                <p className="text-[0.9rem] text-[var(--bfs-text)]">{item.summary}</p>
              </motion.section>
            )
          })
        )}
      </div>

      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a connector"
        description={dataset.copy.links.addModalDesc}
        footer={
          <button
            type="button"
            className="bfs-btn"
            onClick={() => {
              setAddOpen(false)
              showToast('Credentials always stay inside n8n, never in this browser.')
            }}
          >
            Got it
          </button>
        }
      >
        <div className="max-h-[52vh] space-y-2.5 overflow-y-auto pr-1">
          {optionalConnectors.length === 0 ? (
            <div className="rounded-2xl bg-[var(--bfs-surface)] px-4 py-4 text-sm text-[var(--bfs-text)]">
              <b className="block text-[var(--bfs-ink)]">All sample integrations are already connected.</b>
              <p className="mt-1">
                Every core connector for {dataset.brandName} is active in this preview. Additional webhooks and custom API connectors are configured in n8n during live rollout.
              </p>
            </div>
          ) : (
            optionalConnectors.map(connector => {
              const alreadyConnected = connectedIntegrations.has(connector.id)

              return (
                <div
                  key={connector.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bfs-bg)] px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="bfs-ic bfs-ic-soft" aria-hidden="true">
                      <Plug />
                    </span>
                    <div className="min-w-0">
                      <b className="block text-sm text-[var(--bfs-ink)]">{connector.name}</b>
                      <span className="block text-xs text-[var(--bfs-text)]">{connector.summary}</span>
                    </div>
                  </div>
                  {alreadyConnected ? (
                    <div className="flex items-center gap-2">
                      <BadgePill tone="g">Connected</BadgePill>
                      <button
                        type="button"
                        className="bfs-sm"
                        onClick={() => disconnectIntegration(connector.id)}
                      >
                        Disconnect
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="bfs-sm"
                      onClick={() => connectIntegration(connector.id)}
                    >
                      Connect
                    </button>
                  )}
                </div>
              )
            })
          )}
          <p className="text-xs text-[var(--bfs-text)]">
            {dataset.copy.links.addModalFooter}
          </p>
        </div>
      </Modal>
    </div>
  )
}
