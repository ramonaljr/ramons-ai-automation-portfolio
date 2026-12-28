import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { PipelineSubTab, View } from '@/lib/mission-control/views'

import type { useMissionAppearance } from './appearance'

export type { PipelineSubTab }

export type McNavigateOptions = {
  pipelineTab?: PipelineSubTab
  missionId?: string
  dept?: string
}

export type McShellNav = {
  onNavigate: (view: View, opts?: McNavigateOptions) => void
  onOpenWorkflow: (missionId: string) => void
  onOpenNewMission: () => void
}

export type McViewProps = McShellNav & {
  overview: MissionControlOverview | null
  connection: string
  appearance: ReturnType<typeof useMissionAppearance>['appearance']
  reducedMotion: boolean
}
