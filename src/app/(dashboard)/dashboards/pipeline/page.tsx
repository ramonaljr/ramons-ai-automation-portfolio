import type { Metadata } from 'next'
import { Faustina, Geist_Mono, Inter } from 'next/font/google'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'

import { ClientPipeline } from './client-pipeline'
import './pipeline.css'

export const metadata: Metadata = { title: 'Client Desk · Leads & Pipeline' }

// The same three faces Client Desk loads, so this stage reads as part of the desk.
const display = Faustina({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-cd-display', display: 'swap' })
const body = Inter({ subsets: ['latin'], variable: '--font-cd-body', display: 'swap' })
const mono = Geist_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-cd-mono', display: 'swap' })

export default function PipelinePage() {
  return (
    <DashboardAccess ownerOnly>
      <div className={`${display.variable} ${body.variable} ${mono.variable}`}>
        <ClientPipeline />
      </div>
    </DashboardAccess>
  )
}
