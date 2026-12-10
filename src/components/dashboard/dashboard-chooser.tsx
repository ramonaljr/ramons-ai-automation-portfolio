'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'

import { rememberDashboard } from '@/lib/dashboard-home'
import { getSupabase } from '@/lib/supabase'

import { DashboardAccess } from './dashboard-access'

const cardStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  padding: 24,
  borderRadius: 16,
  border: '1px solid var(--chooser-border)',
  background: 'var(--chooser-surface)',
  color: 'var(--chooser-ink)',
  textDecoration: 'none',
  minHeight: 164
}

export function DashboardChooser() {
  const router = useRouter()

  async function handleSignOut() {
    await getSupabase()?.auth.signOut()
    router.replace('/login')
  }

  return (
    <DashboardAccess>
      <style>{`
        .chooser-shell {
          --chooser-bg: #f6f2ec;
          --chooser-surface: #fffcf7;
          --chooser-border: rgba(36, 27, 20, 0.14);
          --chooser-ink: #241b14;
          --chooser-muted: #5f5146;
          --chooser-accent: #af3622;
        }
        @media (prefers-color-scheme: dark) {
          .chooser-shell {
            --chooser-bg: #17120e;
            --chooser-surface: #211a14;
            --chooser-border: rgba(246, 242, 236, 0.14);
            --chooser-ink: #f6f2ec;
            --chooser-muted: #c2b5a8;
            --chooser-accent: #df5b44;
          }
        }
      `}</style>
      <main
        className='chooser-shell'
        style={{
          minHeight: '100dvh',
          padding: 'clamp(24px, 7vw, 88px)',
          background: 'var(--chooser-bg)',
          color: 'var(--chooser-ink)'
        }}
      >
        <div style={{ maxWidth: 1020, margin: '0 auto' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 16,
              flexWrap: 'wrap'
            }}
          >
            <div>
              <p
                style={{
                  margin: '0 0 8px',
                  fontSize: 13,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'var(--chooser-muted)'
                }}
              >
                Private Workspaces
              </p>
              <h1 style={{ margin: '0 0 28px', fontSize: 'clamp(28px, 4vw, 40px)', lineHeight: 1.15 }}>
                Choose a dashboard
              </h1>
            </div>
            <button
              type='button'
              onClick={() => void handleSignOut()}
              style={{
                minHeight: 40,
                padding: '8px 16px',
                borderRadius: 999,
                border: '1px solid var(--chooser-border)',
                background: 'var(--chooser-surface)',
                color: 'var(--chooser-ink)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Sign out
            </button>
          </div>

          <nav
            aria-label='Dashboards'
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))',
              gap: 18
            }}
          >
            <a href='/dashboard' style={cardStyle} onClick={() => rememberDashboard('client-desk')}>
              <div>
                <span style={{ display: 'block', marginBottom: 8, fontSize: 22, fontWeight: 650 }}>Client Desk</span>
                <span style={{ color: 'var(--chooser-muted)', fontSize: 14 }}>
                  Client engagements, Playbook, ROI calculator, and Ideas
                </span>
              </div>
              <span style={{ display: 'block', marginTop: 22, color: 'var(--chooser-accent)', fontWeight: 600 }}>
                Open Client Desk →
              </span>
            </a>

            <Link
              href='/dashboards/mission-control'
              style={cardStyle}
              onClick={() => rememberDashboard('mission-control')}
            >
              <div>
                <span style={{ display: 'block', marginBottom: 8, fontSize: 22, fontWeight: 650 }}>
                  Mission Control
                </span>
                <span style={{ color: 'var(--chooser-muted)', fontSize: 14 }}>
                  Private AI organization and business operations
                </span>
              </div>
              <span style={{ display: 'block', marginTop: 22, color: 'var(--chooser-accent)', fontWeight: 600 }}>
                Open Mission Control →
              </span>
            </Link>

            <Link href='/dashboards/pipeline' style={cardStyle} onClick={() => rememberDashboard('pipeline')}>
              <div>
                <span style={{ display: 'block', marginBottom: 8, fontSize: 22, fontWeight: 650 }}>
                  Leads & Pipeline
                </span>
                <span style={{ color: 'var(--chooser-muted)', fontSize: 14 }}>
                  Leads inbox, outreach tracker, daily scorecard and Upwork log
                </span>
              </div>
              <span style={{ display: 'block', marginTop: 22, color: 'var(--chooser-accent)', fontWeight: 600 }}>
                Open Pipeline →
              </span>
            </Link>
          </nav>
        </div>
      </main>
    </DashboardAccess>
  )
}
