'use client'

import { useState } from 'react'

import { KickoffApproval } from '../kickoff-approval'
import { LiveMissions } from '../live-missions'
import { MissionApprovals } from '../mission-approvals'
import { useMissionControl } from '../mission-control-context'

type MissionsTab = 'live' | 'approvals'

export function MissionsView() {
  const { pendingActionsCount } = useMissionControl()
  const [tab, setTab] = useState<MissionsTab>('live')

  return (
    <div className='mc-tabbed-view'>
      <div className='mc-subtabs' role='tablist' aria-label='Missions sections'>
        <button type='button' role='tab' aria-selected={tab === 'live'} onClick={() => setTab('live')}>
          Live Missions
        </button>
        <button type='button' role='tab' aria-selected={tab === 'approvals'} onClick={() => setTab('approvals')}>
          Approvals
          {Boolean(pendingActionsCount) && <span className='mc-subtab-badge'>{pendingActionsCount}</span>}
        </button>
      </div>

      {tab === 'live' && <LiveMissions view='missions' />}

      {tab === 'approvals' && (
        <section className='mc-deck-section'>
          <div className='mc-panel-heading'>
            <div>
              <span>EXTERNAL APPROVALS</span>
              <h3>Decisions</h3>
            </div>
          </div>
          <MissionApprovals />
          <details className='mc-legacy-disclosure'>
            <summary>Legacy v2 sample approval</summary>
            <div className='mc-legacy-disclosure-body'>
              <KickoffApproval />
            </div>
          </details>
        </section>
      )}
    </div>
  )
}
