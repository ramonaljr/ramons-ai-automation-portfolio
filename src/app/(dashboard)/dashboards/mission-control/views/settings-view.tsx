'use client'

import { useState } from 'react'

import { Radio } from 'lucide-react'

import { connectorLight, liveConnectorCount } from '@/lib/mission-control/connector-light'
import type { MissionControlOverview } from '@/lib/mission-control/types'

import { KnowledgeLibrary } from '../knowledge-library'
import { useMissionControl } from '../mission-control-context'
import { OperatingRhythms } from '../operating-rhythms'
import { RoutingSettings } from '../routing-settings'
import { RuntimeLimits } from '../runtime-limits'

export type SettingsViewProps = { overview: MissionControlOverview | null; connection: string }
type SettingsTab = 'limits' | 'rhythms' | 'library' | 'apps'

export function SettingsView({ connection }: SettingsViewProps) {
  const { actionsInbox } = useMissionControl()
  const [tab, setTab] = useState<SettingsTab>('limits')
  const connectors = actionsInbox?.connectors ?? []
  const enabledCount = liveConnectorCount(connectors)

  return (
    <div className='mc-tabbed-view'>
      <div className='mc-subtabs' role='tablist' aria-label='Settings sections'>
        <button type='button' role='tab' aria-selected={tab === 'limits'} onClick={() => setTab('limits')}>
          Limits
        </button>
        <button type='button' role='tab' aria-selected={tab === 'rhythms'} onClick={() => setTab('rhythms')}>
          Rhythms
        </button>
        <button type='button' role='tab' aria-selected={tab === 'library'} onClick={() => setTab('library')}>
          Knowledge Library
        </button>
        <button type='button' role='tab' aria-selected={tab === 'apps'} onClick={() => setTab('apps')}>
          Connected Apps
          {connectors.length > 0 && (
            <span className='mc-subtab-badge'>
              {enabledCount}/{connectors.length}
            </span>
          )}
        </button>
      </div>

      {tab === 'limits' && (
        <>
          <RuntimeLimits />
          <RoutingSettings />
        </>
      )}
      {tab === 'rhythms' && <OperatingRhythms />}
      {tab === 'library' && <KnowledgeLibrary />}
      {tab === 'apps' && (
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
                      <span
                        className='mc-pill'
                        data-tone={connectorLight(connector).tone}
                        title={connectorLight(connector).hint}
                      >
                        {connectorLight(connector).label}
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
      )}
    </div>
  )
}
