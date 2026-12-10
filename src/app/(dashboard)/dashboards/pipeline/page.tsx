import type { Metadata } from 'next'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'

import { ClientPipeline } from './client-pipeline'
import './pipeline.css'

export const metadata: Metadata = { title: 'Client Desk · Pipeline' }

export default function PipelinePage() {
  return (
    <DashboardAccess ownerOnly>
      <ClientPipeline />
    </DashboardAccess>
  )
}
