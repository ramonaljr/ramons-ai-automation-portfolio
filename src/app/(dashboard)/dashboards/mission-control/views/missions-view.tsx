'use client'

import { KickoffApproval } from '../kickoff-approval'
import { LiveMissions } from '../live-missions'
import { MissionApprovals } from '../mission-approvals'

export function MissionsView() {
  return (
    <>
      <LiveMissions view='missions' />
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
    </>
  )
}
