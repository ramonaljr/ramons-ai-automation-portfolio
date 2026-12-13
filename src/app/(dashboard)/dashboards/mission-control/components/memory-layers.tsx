'use client'

import { useMemo, type ReactNode } from 'react'

import { Layers } from 'lucide-react'

import type { MemoryLayers } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'

import { useAlwaysOnResource } from './always-on-api'
import { sortRules } from './always-on-format'
import { useMemories } from './use-memories'

import './always-on.css'

const SHOW = 6

function Layer({
  step,
  title,
  help,
  budget,
  count,
  children
}: {
  step: number
  title: string
  help: string
  budget: string
  count: number
  children: ReactNode
}) {
  return (
    <li className='mc-ao-layer'>
      <details>
        <summary>
          <span className='mc-ao-layer-step' aria-hidden='true'>
            {step}
          </span>
          <span className='mc-ao-layer-title'>
            <strong>{title}</strong>
            <small>{help}</small>
          </span>
          <span className='mc-pill mc-pill-subtle'>{count}</span>
        </summary>
        <div className='mc-ao-layer-body'>
          <p className='mc-ao-help'>Hermes reads up to {budget} of this layer.</p>
          {children}
        </div>
      </details>
    </li>
  )
}

/**
 * What Hermes reads before a step, in the order it reads it. The first three layers do not depend on the
 * step, so the start of every prompt stays the same between runs.
 */
export function MemoryLayersView({ refreshKey }: { refreshKey: string }) {
  const { status, data, error } = useAlwaysOnResource<MemoryLayers>('/api/mission-control/memory-layers', refreshKey)
  const { memories, available: memoriesAvailable } = useMemories(refreshKey)

  const rules = useMemo(() => sortRules(data?.rules ?? []).filter(rule => rule.enabled), [data])
  const notes = useMemo(() => memories.filter(memory => memory.status === 'active'), [memories])

  return (
    <section className='mc-brain mc-ao-layers' aria-labelledby='mc-ao-layers-title'>
      <header className='mc-brain-head'>
        <div>
          <h3 id='mc-ao-layers-title'>
            <Layers size={15} aria-hidden='true' /> Memory layers
          </h3>
          <p>What Hermes reads before each step, top to bottom. Edit your rules in Schedule, Always-on.</p>
        </div>
      </header>

      {status === 'unavailable' ? (
        <p className='mc-ao-muted'>Not switched on yet.</p>
      ) : status === 'loading' ? (
        <p className='mc-ao-muted'>Loading memory layers…</p>
      ) : status === 'error' || !data ? (
        <p className='mc-ao-muted'>{error || 'Memory layers are unavailable right now.'}</p>
      ) : (
        <ol className='mc-ao-layer-list'>
          <Layer
            step={1}
            title='Your rules'
            help='Rules only you write.'
            budget='2,000 characters'
            count={rules.length}
          >
            {rules.length === 0 ? (
              <p className='mc-ao-muted'>No rules switched on.</p>
            ) : (
              <ol className='mc-ao-plain'>
                {rules.map(rule => (
                  <li key={rule.id}>{rule.content}</li>
                ))}
              </ol>
            )}
          </Layer>

          <Layer
            step={2}
            title='Client index'
            help='Each client and project in one line.'
            budget='800 characters'
            count={data.index.length}
          >
            {data.index.length === 0 ? (
              <p className='mc-ao-muted'>No clients yet.</p>
            ) : (
              <ul className='mc-ao-plain'>
                {data.index.slice(0, SHOW * 2).map((entry, index) => (
                  <li key={entry.engagementId ?? `${entry.client}-${index}`}>
                    <strong>{entry.client || 'Client'}</strong>
                    {entry.project ? ` · ${entry.project}` : ''}
                    {entry.notes ? ` · ${entry.notes}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </Layer>

          <Layer
            step={3}
            title='Already reported'
            help='What you were told in the last 14 days, so Hermes does not repeat it.'
            budget='1,500 characters'
            count={data.reported.length}
          >
            {data.reported.length === 0 ? (
              <p className='mc-ao-muted'>Nothing reported yet.</p>
            ) : (
              <ul className='mc-ao-plain'>
                {data.reported.slice(0, SHOW).map((entry, index) => (
                  <li key={`${entry.at}-${index}`}>
                    {entry.summary}{' '}
                    <small>
                      {entry.channel ? `${entry.channel} · ` : ''}
                      {formatStamp(entry.at)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </Layer>

          <Layer
            step={4}
            title='Client notes'
            help='The Brain notes above that are active, for the client the step is about.'
            budget='4,000 characters'
            count={notes.length}
          >
            {!memoriesAvailable ? (
              <p className='mc-ao-muted'>The Brain is unavailable right now.</p>
            ) : notes.length === 0 ? (
              <p className='mc-ao-muted'>No active notes yet.</p>
            ) : (
              <ul className='mc-ao-plain'>
                {notes.slice(0, SHOW).map(memory => (
                  <li key={memory.id}>
                    {memory.content} <small>{memory.kind}</small>
                  </li>
                ))}
              </ul>
            )}
          </Layer>

          <Layer
            step={5}
            title='Mission progress'
            help='Done, remaining and next step for each open mission.'
            budget='1,500 characters'
            count={data.progress.length}
          >
            {data.progress.length === 0 ? (
              <p className='mc-ao-muted'>No progress saved yet.</p>
            ) : (
              <ul className='mc-ao-plain'>
                {data.progress.slice(0, SHOW).map(entry => (
                  <li key={entry.missionId}>
                    <strong>{entry.missionTitle || 'Mission'}</strong>
                    {entry.nextStep ? ` · next: ${entry.nextStep}` : ''}
                    {entry.remaining ? ` · remaining: ${entry.remaining}` : ''}{' '}
                    <small>{formatStamp(entry.updatedAt)}</small>
                  </li>
                ))}
              </ul>
            )}
          </Layer>
        </ol>
      )}
    </section>
  )
}
