'use client'

import type { MissionControlOverview } from '@/lib/mission-control/types'

export type TodayViewProps = { overview: MissionControlOverview | null; connection: string }

export function TodayView({ connection }: TodayViewProps) {
  return <p className='mc-note'>{connection}</p>
}
