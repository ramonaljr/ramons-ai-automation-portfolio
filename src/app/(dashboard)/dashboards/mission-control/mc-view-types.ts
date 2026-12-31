import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { RouteOptions, View, ViewTab } from '@/lib/mission-control/views'

import type { useMissionAppearance } from './appearance'

export type McNavigateOptions = RouteOptions

export type McShellNav = {
  onNavigate: (view: View, opts?: McNavigateOptions) => void
  onOpenWorkflow: (missionId: string) => void
  onOpenNewMission: () => void
}

/** The open tab comes from the address, so Back, reload and shared links all land on it. */
export type McTabProps = {
  tab: ViewTab | null
  onTabChange: (tab: ViewTab) => void
}

export type McViewProps = McShellNav &
  McTabProps & {
    overview: MissionControlOverview | null
    connection: string
    appearance: ReturnType<typeof useMissionAppearance>['appearance']
    reducedMotion: boolean
  }
