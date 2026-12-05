'use client'

import type { MissionControlOverview } from '@/lib/mission-control/types'

export type SettingsViewProps = { overview: MissionControlOverview | null; connection: string }

export function SettingsView({ connection }: SettingsViewProps) {
  return <p className='mc-note'>{connection}</p>
}
