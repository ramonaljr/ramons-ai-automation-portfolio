'use client'

import type { ReactNode } from 'react'

import { Brain, Building2, CheckSquare, FileCheck2, RefreshCw, ScrollText } from 'lucide-react'

import type { MemoryLayers } from '@/lib/mission-control/always-on-types'
import type { MissionEngagement } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'

import { AgentMemoryRail } from './agent-memory'
import { useAlwaysOnResource } from './always-on-api'
import { OwnerRulesEditor } from './owner-rules-editor'

import './always-on.css'

/**
 * Displays all 5 Hermes memory layers in read order:
 * 1. ownerRules (editable via OwnerRulesEditor)
 * 2. clientIndex
 * 3. alreadyReported
 * 4. memories (learned durable facts via AgentMemoryRail)
 * 5. missionProgress
 */
export function MemoryLayersPanel({
  engagements,
  refreshKey,
  memoriesSlot
}: {
  engagements: MissionEngagement[]
  refreshKey: string
  memoriesSlot?: ReactNode
}) {
  const { status, data, error, reload } = useAlwaysOnResource<MemoryLayers>(
    '/api/mission-control/memory-layers',
    refreshKey
  )

  return (
    <div className='mc-v2-page' aria-label='Memory layers'>
      <div className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>5-layer Hermes memory</h2>
            <p className='mc-v2-note'>
              Every Hermes run reads these layers from top to bottom so your rules, client context, and recent progress stay grounded.
            </p>
          </div>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void reload()}>
            <RefreshCw size={13} aria-hidden='true' /> Refresh
          </button>
        </div>

        {status === 'error' && (
          <div className='mc-setup-alert' role='alert' style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <span>{error || 'Memory layers are unavailable right now.'}</span>
            <button type='button' className='mc-v2-btn is-sm' onClick={() => void reload()}>
              Retry
            </button>
          </div>
        )}

        {/* Layer 1: ownerRules */}
        <section className='mc-setup-layer-card' aria-label='Layer 1: Owner rules'>
          <div className='mc-setup-layer-head'>
            <span className='mc-setup-layer-num'>1</span>
            <ScrollText size={16} aria-hidden='true' />
            <div>
              <strong>ownerRules · Owner rules</strong>
              <small>Always read first, in order. Only you can edit these.</small>
            </div>
            <span className='mc-v2-pill'>{data?.rules.length ?? 0}</span>
          </div>
          <OwnerRulesEditor />
        </section>

        {/* Layer 2: clientIndex */}
        <section className='mc-setup-layer-card' aria-label='Layer 2: Client index'>
          <div className='mc-setup-layer-head'>
            <span className='mc-setup-layer-num'>2</span>
            <Building2 size={16} aria-hidden='true' />
            <div>
              <strong>clientIndex · Client &amp; project index</strong>
              <small>Active engagement references indexed for fast lookup.</small>
            </div>
            <span className='mc-v2-pill'>{data?.index.length ?? 0}</span>
          </div>
          {status === 'unavailable' ? (
            <p className='mc-v2-note'>Memory layers migration not applied yet.</p>
          ) : status === 'loading' ? (
            <p className='mc-v2-note'>Loading client index…</p>
          ) : !data || data.index.length === 0 ? (
            <p className='mc-v2-note'>No client index entries yet.</p>
          ) : (
            <ul className='mc-setup-layer-list'>
              {data.index.map((entry, idx) => (
                <li key={`${entry.engagementId ?? entry.client ?? 'idx'}-${idx}`}>
                  <strong>{entry.client || 'General'}</strong>
                  {entry.project ? ` · ${entry.project}` : ''}
                  {entry.notes && <span className='mc-v2-note'> — {entry.notes}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Layer 3: alreadyReported */}
        <section className='mc-setup-layer-card' aria-label='Layer 3: Already reported'>
          <div className='mc-setup-layer-head'>
            <span className='mc-setup-layer-num'>3</span>
            <FileCheck2 size={16} aria-hidden='true' />
            <div>
              <strong>alreadyReported · Already reported</strong>
              <small>Recent updates already delivered to prevent repeat summaries.</small>
            </div>
            <span className='mc-v2-pill'>{data?.reported.length ?? 0}</span>
          </div>
          {status === 'unavailable' ? (
            <p className='mc-v2-note'>Memory layers migration not applied yet.</p>
          ) : status === 'loading' ? (
            <p className='mc-v2-note'>Loading reported updates…</p>
          ) : !data || data.reported.length === 0 ? (
            <p className='mc-v2-note'>Nothing reported yet.</p>
          ) : (
            <ul className='mc-setup-layer-list'>
              {data.reported.slice(0, 12).map((item, idx) => (
                <li key={`${item.at}-${idx}`}>
                  <span>{item.summary}</span>
                  <small style={{ color: 'var(--mc-muted)' }}>
                    {' '}
                    · {item.channel || 'dashboard'} · {formatStamp(item.at)}
                  </small>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Layer 4: memories */}
        <section className='mc-setup-layer-card' aria-label='Layer 4: Learned memories'>
          <div className='mc-setup-layer-head'>
            <span className='mc-setup-layer-num'>4</span>
            <Brain size={16} aria-hidden='true' />
            <div>
              <strong>memories · Learned durable facts</strong>
              <small>Accepted preferences, decisions, and lessons kept across missions.</small>
            </div>
          </div>
          {memoriesSlot ?? <AgentMemoryRail engagements={engagements} refreshKey={refreshKey} />}
        </section>

        {/* Layer 5: missionProgress */}
        <section className='mc-setup-layer-card' aria-label='Layer 5: Mission progress'>
          <div className='mc-setup-layer-head'>
            <span className='mc-setup-layer-num'>5</span>
            <CheckSquare size={16} aria-hidden='true' />
            <div>
              <strong>missionProgress · Active mission progress</strong>
              <small>Checkpoints recording what is done, remaining, and next per mission.</small>
            </div>
            <span className='mc-v2-pill'>{data?.progress.length ?? 0}</span>
          </div>
          {status === 'unavailable' ? (
            <p className='mc-v2-note'>Memory layers migration not applied yet.</p>
          ) : status === 'loading' ? (
            <p className='mc-v2-note'>Loading mission progress…</p>
          ) : !data || data.progress.length === 0 ? (
            <p className='mc-v2-note'>No mission progress checkpoints recorded yet.</p>
          ) : (
            <ul className='mc-setup-layer-list'>
              {data.progress.map(item => (
                <li key={item.missionId} style={{ display: 'grid', gap: 3 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{item.missionTitle || item.missionId}</strong>
                    <small style={{ color: 'var(--mc-muted)' }}>{formatStamp(item.updatedAt)}</small>
                  </div>
                  {item.done && <span className='mc-v2-note'>Done: {item.done}</span>}
                  {item.remaining && <span className='mc-v2-note'>Remaining: {item.remaining}</span>}
                  {item.nextStep && <span className='mc-v2-note'>Next: {item.nextStep}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
