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
            <h3>Decisions</h3>
          </div>
        </div>
        <MissionApprovals />
        <KickoffApproval />
      </section>
      <LiveMissions view='timeline' />
    </>
  )
}
