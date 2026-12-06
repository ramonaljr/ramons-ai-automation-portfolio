'use client'

import { Radio } from 'lucide-react'

import type { MissionControlOverview } from '@/lib/mission-control/types'

import { KnowledgeLibrary } from '../knowledge-library'
import { useMissionControl } from '../mission-control-context'
import { OperatingRhythms } from '../operating-rhythms'
import { RuntimeLimits } from '../runtime-limits'

export type SettingsViewProps = { overview: MissionControlOverview | null; connection: string }

export function SettingsView({ connection }: SettingsViewProps) {
  const { actionsInbox } = useMissionControl()
  const connectors = actionsInbox?.connectors ?? []

  return (
    <>
      <RuntimeLimits />
      <OperatingRhythms />
      <KnowledgeLibrary />
      <section className='mc-panel mc-list-panel'>
        <div className='mc-panel-heading'>
          <div>
            <span>CONNECTIONS</span>
            <h3>Connected Apps</h3>
          </div>
        </div>
        <div className='mc-health'>
          <span className='mc-stat-icon blue'>
            <Radio size={19} />
          </span>
          <div>
            <b>Mission Control overview</b>
            <p>{connection}</p>
          </div>
          <span className='mc-health-label'>STATUS</span>
        </div>

        <div className='mc-connectors-section'>
          {connectors.length > 0 ? (
            <div className='mc-connectors-grid'>
              {connectors.map(connector => (
                <article key={connector.actionType} className='mc-connector-card'>
                  <div className='mc-connector-head'>
                    <div>
                      <strong>{connector.app}</strong>
                      <p className='mc-connector-label'>{connector.label}</p>
                    </div>
                    <span className='mc-pill' data-tone={connector.enabled ? 'ok' : 'neutral'}>
                      {connector.enabled ? 'Enabled' : 'Not configured'}
                    </span>
                  </div>
                  <div className='mc-connector-meta'>
                    <span>Webhook</span>
                    <code className='mc-connector-webhook' title={connector.webhook}>
                      {connector.webhook}
                    </code>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className='mc-note'>No external connector status reported yet.</p>
          )}
        </div>
      </section>
    </>
  )
}
