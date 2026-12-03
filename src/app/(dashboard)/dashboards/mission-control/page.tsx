import type { Metadata } from 'next'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'
import { MissionControl } from './mission-control'
import './mission-control.css'

export const metadata: Metadata = { title: 'Mission Control' }

export default function MissionControlPage() {
  return (
    <DashboardAccess>
      <MissionControl />
    </DashboardAccess>
  )
}
