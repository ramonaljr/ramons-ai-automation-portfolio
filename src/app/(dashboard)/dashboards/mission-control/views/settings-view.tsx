'use client'

import { useState } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, LayoutGrid, Lock, LogOut, ShieldCheck } from 'lucide-react'

import { rememberDashboard } from '@/lib/dashboard-home'
import { tabFor, type TabOf } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import { AppearanceControls } from '../appearance'
import { AlwaysOnSettingsPanel } from '../components/always-on-settings'
import { McPillTabs } from '../components/tokari-ui'
import type { McViewProps } from '../mc-view-types'
import { RoutingSettings } from '../routing-settings'
import { RuntimeLimits } from '../runtime-limits'

import './setup-views.css'
import './track-system.css'

const LOCKED_GUARDRAILS = [
  {
    title: 'Owner-only approval gate',
    detail: 'All outbound connectors require explicit approval on /api/mission-control/actions/authorize before dispatch.'
  },
  {
    title: 'Confirm codes for high-risk actions',
    detail: 'QuickBooks invoices and PandaDoc e-signature sends require a short-lived confirm code.'
  },
  {
    title: 'Zero unverified shell or credential exposure',
    detail: 'Role briefs, n8n workflow feeds, and runtime diagnostics are scrubbed and strictly allowlisted server-side.'
  },
  {
    title: 'Read-only default tool policy',
    detail: 'Agents operate with inference_only or explicit per-agent tool allowlists verified by Hermes --check.'
  },
  {
    title: 'Immutable audit trail',
    detail: 'Every mission transition, kill switch engagement, approval, and review sign-off records an actor and timestamp.'
  }
] as const

export function SettingsView({ appearance, reducedMotion, tab: openTab, onTabChange }: McViewProps) {
  const router = useRouter()
  const tab = tabFor('settings', openTab)
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    await getSupabase()?.auth.signOut()
    router.replace('/login')
  }

  return (
    <section className='mc-v2-page' aria-label='Settings'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>System</span>
          <h1>Settings</h1>
          <p>Wallpaper and glass look, runtime limits, always-on pacing, safety guardrails, and workspace actions.</p>
        </div>
      </header>

      <McPillTabs<TabOf<'settings'>>
        layoutId='mc-settings-tab'
        ariaLabel='Settings sections'
        value={tab}
        onChange={onTabChange}
        tabs={[
          { id: 'appearance', label: 'Appearance' },
          { id: 'runtime', label: 'Runtime & Limits' },
          { id: 'always-on', label: 'Always-On & Routing' },
          { id: 'safety', label: 'Safety & Workspace' }
        ]}
      />

      {tab === 'appearance' && (
        <article className='mc-v2-card mc-ts-settings-card' aria-labelledby='mc-ts-appearance-heading'>
          <div>
            <h2 id='mc-ts-appearance-heading'>Wallpaper &amp; glass</h2>
            <p className='mc-v2-note'>Synced live with the topbar picker and Client Desk across your devices.</p>
          </div>
          <AppearanceControls appearance={appearance} reducedMotion={reducedMotion} />
        </article>
      )}

      {tab === 'runtime' && <RuntimeLimits />}

      {tab === 'always-on' && (
        <div className='mc-v2-page'>
          <AlwaysOnSettingsPanel />
          <RoutingSettings />
        </div>
      )}

      {tab === 'safety' && (
        <div className='mc-v2-page'>
          <article className='mc-v2-card' aria-labelledby='mc-ts-guardrails-heading'>
            <div className='mc-v2-card-head'>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <ShieldCheck size={18} aria-hidden='true' />
                <div>
                  <h2 id='mc-ts-guardrails-heading'>Safety Guardrails (Locked)</h2>
                  <p className='mc-v2-note'>Server-enforced protections that cannot be disabled from the dashboard UI.</p>
                </div>
              </div>
              <span className='mc-v2-pill' data-tone='good'>
                <Lock size={11} aria-hidden='true' /> Locked
              </span>
            </div>

            <div className='mc-v2-grid-2'>
              {LOCKED_GUARDRAILS.map(item => (
                <div key={item.title} className='mc-setup-conn-card'>
                  <strong>{item.title}</strong>
                  <p className='mc-v2-note'>{item.detail}</p>
                </div>
              ))}
            </div>
          </article>

          <article className='mc-v2-card' aria-labelledby='mc-ts-workspace-heading'>
            <div>
              <h2 id='mc-ts-workspace-heading'>Workspace actions</h2>
              <p className='mc-v2-note'>Switch dashboards or end your current session on this browser.</p>
            </div>

            <div className='mc-ts-workspace-links'>
              <a href='/dashboard' className='mc-v2-btn' onClick={() => rememberDashboard('client-desk')}>
                <ExternalLink size={14} aria-hidden='true' />
                Open Client Desk
              </a>
              <Link href='/dashboards' className='mc-v2-btn'>
                <LayoutGrid size={14} aria-hidden='true' />
                All dashboards
              </Link>
              <button
                type='button'
                className='mc-v2-btn is-danger'
                disabled={signingOut}
                onClick={() => void handleSignOut()}
              >
                <LogOut size={14} aria-hidden='true' />
                {signingOut ? 'Signing out...' : 'Sign out'}
              </button>
            </div>
          </article>
        </div>
      )}
    </section>
  )
}
