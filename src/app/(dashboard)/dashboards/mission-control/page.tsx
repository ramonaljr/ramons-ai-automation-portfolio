import type { Metadata } from 'next'
import { Geist_Mono } from 'next/font/google'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'

import { MissionControl } from './mission-control'
import './mc-shell.css'
import './mc-components.css'
import './appearance.css'
import './uistacks-bridge.css'
import './mc-touch.css'

export const metadata: Metadata = { title: 'Mission Control' }

const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-mc-mono', display: 'swap' })

export default function MissionControlPage() {
  return (
    <DashboardAccess ownerOnly>
      <div className={geistMono.variable}>
        <MissionControl />
      </div>
    </DashboardAccess>
  )
}
