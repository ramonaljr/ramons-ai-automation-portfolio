import type { Metadata } from 'next'
import { Faustina, Geist_Mono, Inter } from 'next/font/google'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'

import { MissionControl } from './mission-control'
import './mc-shell.css'
import './mc-components.css'
import './appearance.css'
import './uistacks-bridge.css'

export const metadata: Metadata = { title: 'Mission Control' }

const faustina = Faustina({ subsets: ['latin'], variable: '--font-mc-display', display: 'swap' })
const inter = Inter({ subsets: ['latin'], variable: '--font-mc-body', display: 'swap' })
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-mc-mono', display: 'swap' })

export default function MissionControlPage() {
  return (
    <DashboardAccess ownerOnly>
      <div className={`${faustina.variable} ${inter.variable} ${geistMono.variable}`}>
        <MissionControl />
      </div>
    </DashboardAccess>
  )
}
