import type { Metadata } from 'next'

import { DashboardChooser } from '@/components/dashboard/dashboard-chooser'

export const metadata: Metadata = {
  title: 'Choose a dashboard',
  robots: { index: false, follow: false, nocache: true }
}

export default function DashboardsPage() {
  return <DashboardChooser />
}
