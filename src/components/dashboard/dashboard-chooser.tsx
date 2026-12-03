'use client'

import Link from 'next/link'

import { DashboardAccess } from '@/components/dashboard/dashboard-access'

const cardStyle = {
  display: 'block',
  padding: '28px',
  border: '1px solid #e6ded3',
  borderRadius: '18px',
  background: '#fff',
  color: '#241b14',
  textDecoration: 'none'
} as const

export function DashboardChooser() {
  return (
    <DashboardAccess>
      <main style={{ minHeight: '100dvh', padding: 'clamp(24px, 7vw, 88px)', background: '#f6f2ec', color: '#241b14' }}>
        <div style={{ width: 'min(880px, 100%)', margin: '0 auto' }}>
          <p style={{ margin: '0 0 10px', color: '#7a6858', letterSpacing: '.08em', textTransform: 'uppercase' }}>
            Ramon Vallejera
          </p>
          <h1 style={{ margin: '0 0 12px', fontSize: 'clamp(32px, 6vw, 52px)', lineHeight: 1.08 }}>Choose a dashboard</h1>
          <p style={{ margin: '0 0 32px', color: '#5f5146' }}>Open the workspace you want to use.</p>

          <nav aria-label='Dashboards' style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 18 }}>
            <a href='/dashboard' style={cardStyle}>
              <span style={{ display: 'block', marginBottom: 8, fontSize: 22, fontWeight: 650 }}>Existing dashboard</span>
              <span style={{ color: '#5f5146' }}>Client desk, Ideas, and existing tools</span>
              <span style={{ display: 'block', marginTop: 22, color: '#af3622', fontWeight: 600 }}>Open client desk →</span>
            </a>
            <Link href='/dashboards/mission-control' style={cardStyle}>
              <span style={{ display: 'block', marginBottom: 8, fontSize: 22, fontWeight: 650 }}>Mission Control</span>
              <span style={{ color: '#5f5146' }}>Private AI organization and business operations</span>
              <span style={{ display: 'block', marginTop: 22, color: '#af3622', fontWeight: 600 }}>Open Mission Control →</span>
            </Link>
          </nav>
        </div>
      </main>
    </DashboardAccess>
  )
}
