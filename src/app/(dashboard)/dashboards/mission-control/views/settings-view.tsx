'use client'

import { Radio } from 'lucide-react'

import type { MissionControlOverview } from '@/lib/mission-control/types'

import { KnowledgeLibrary } from '../knowledge-library'
import { OperatingRhythms } from '../operating-rhythms'
import { RuntimeLimits } from '../runtime-limits'

export type SettingsViewProps = { overview: MissionControlOverview | null; connection: string }

export function SettingsView({ connection }: SettingsViewProps) {
  return (
    <>
      <RuntimeLimits />
      <OperatingRhythms />
      <KnowledgeLibrary />
      <section className='mc-panel mc-list-panel'>
        <div className='mc-panel-heading'>
          <div>
            <span>CONNECTIONS</span>
            <h3>Connections</h3>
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
      </section>
    </>
  )
}
