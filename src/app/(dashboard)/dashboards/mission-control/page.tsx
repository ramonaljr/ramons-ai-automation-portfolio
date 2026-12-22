import type { Metadata } from 'next'
import { Faustina, Inter } from 'next/font/google'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'
import { MissionControl } from './mission-control'
import './mission-control.css'
import './live-missions.css'
import './command-deck.css'
import './agentos-overview.css'
import './agentos-ops.css'
import './agentos-studio.css'
import './appearance.css'
import './hover.css'
import './readability.css'
import './calm.css'

export const metadata: Metadata = { title: 'Mission Control' }

const faustina = Faustina({ subsets: ['latin'], variable: '--font-mc-display', display: 'swap' })
const inter = Inter({ subsets: ['latin'], variable: '--font-mc-body', display: 'swap' })

export default function MissionControlPage() {
  return (
    <DashboardAccess ownerOnly>
      <div className={`${faustina.variable} ${inter.variable}`}>
        <MissionControl />
      </div>
    </DashboardAccess>
  )
}
