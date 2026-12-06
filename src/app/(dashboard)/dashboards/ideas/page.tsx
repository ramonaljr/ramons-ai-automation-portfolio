import type { Metadata } from 'next'
import { Faustina, Inter } from 'next/font/google'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'
import { IdeasWorkspace } from './ideas-workspace'
import './ideas.css'

const serif = Faustina({ subsets: ['latin'], variable: '--font-serif' })
const sans = Inter({ subsets: ['latin'], variable: '--font-sans' })

export const metadata: Metadata = {
  title: 'Ideas Workspace — Automation & Business Ideas',
  robots: { index: false, follow: false }
}

export default function IdeasPage() {
  return (
    <div className={`${serif.variable} ${sans.variable}`}>
      <DashboardAccess ownerOnly>
        <IdeasWorkspace />
      </DashboardAccess>
    </div>
  )
}
