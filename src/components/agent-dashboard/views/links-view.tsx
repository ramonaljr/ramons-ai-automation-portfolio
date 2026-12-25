'use client'

import { useMemo, useState } from 'react'

import { Plug, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { INTEGRATIONS } from '../data'
import { useDashboard } from '../store'
import { BadgePill, EmptyNotice, Modal, PageHeader, PillTabs, SearchField, UiIcon } from '../ui'

type LinkFilter = 'all' | 'on' | 'msg' | 'data' | 'run'

const UPCOMING_CONNECTORS = [
  { name: 'Buffer', scope: 'Finished solar install posts (Marketing)', status: 'Ready in sample' },
  { name: 'QuickBooks', scope: 'Solar deposit & balance invoices (Finance)', status: 'Ready in sample' },
  { name: 'WhatsApp', scope: 'Homeowner battery & warranty questions (Customer care)', status: 'Ready in sample' }
]

export function IntegrationsView() {
  const { connectedIntegrations, connectIntegration, showToast } = useDashboard()
  const [filter, setFilter] = useState<LinkFilter>('all')
  const [query, setQuery] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const reduced = useReducedMotion()

  const connectedCount = useMemo(
    () => INTEGRATIONS.filter(item => connectedIntegrations.has(item.id)).length,
    [connectedIntegrations]
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()

    return INTEGRATIONS.filter(item => {
      const isConnected = connectedIntegrations.has(item.id)

      const matchesFilter =
        filter === 'all' || (filter === 'on' ? isConnected : item.group === filter)

      if (!matchesFilter) return false
      if (!q) return true

      return `${item.name} ${item.summary} ${item.group}`.toLowerCase().includes(q)
    })
  }, [connectedIntegrations, filter, query])

  const options = [
    { id: 'all' as const, label: `All ${INTEGRATIONS.length}` },
    { id: 'on' as const, label: `Connected ${connectedCount}` },
    { id: 'msg' as const, label: 'Messages' },
    { id: 'data' as const, label: 'Records' },
    { id: 'run' as const, label: 'Engine' }
  ]

  return (
    <div className="space-y-3.5">
      <PageHeader
        title="Integrations"
        description="The tools Brightfold Solar uses across Sales, Operations, Finance, Marketing, and Customer care."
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
          layoutId="bfs-links-filter"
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
                  <span className="bfs-ic" style={{ background: item.tint, color: '#252523' }}>
                    <UiIcon name={item.icon} />
                  </span>
                  {connected ? (
                    <BadgePill tone="g">Connected</BadgePill>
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
        description="In a live Brightfold Solar build, credentials live safely inside n8n and Hermes. In this sample dashboard, you can test connecting the optional channels below."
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
        <div className="space-y-2.5">
          {UPCOMING_CONNECTORS.map(connector => {
            const alreadyConnected = connectedIntegrations.has(connector.name)

            return (
              <div
                key={connector.name}
                className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--bfs-bg)] px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="bfs-ic bfs-ic-soft" aria-hidden="true">
                    <Plug />
                  </span>
                  <div className="min-w-0">
                    <b className="block text-sm text-[var(--bfs-ink)]">{connector.name}</b>
                    <span className="block text-xs text-[var(--bfs-text)]">{connector.scope}</span>
                  </div>
                </div>
                {alreadyConnected ? (
                  <BadgePill tone="g">Connected</BadgePill>
                ) : (
                  <button
                    type="button"
                    className="bfs-sm"
                    onClick={() => connectIntegration(connector.name)}
                  >
                    Connect
                  </button>
                )}
              </div>
            )
          })}
          <p className="text-xs text-[var(--bfs-text)]">
            Every connection uses least-privilege access: Gmail can only create drafts, and no connector can send messages or change prices without approval.
          </p>
        </div>
      </Modal>
    </div>
  )
}
