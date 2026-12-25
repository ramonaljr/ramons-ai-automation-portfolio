'use client'

import { useState } from 'react'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ExternalLink, LayoutGrid, LogOut } from 'lucide-react'

import { rememberDashboard } from '@/lib/dashboard-home'
import { getSupabase } from '@/lib/supabase'

import { AppearanceControls } from '../appearance'
import { AlwaysOnSettingsPanel } from '../components/always-on-settings'
import type { McViewProps } from '../mc-view-types'
import { RoutingSettings } from '../routing-settings'
import { RuntimeLimits } from '../runtime-limits'

import './track-system.css'

export function SettingsView({ appearance, reducedMotion }: McViewProps) {
  const router = useRouter()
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
          <p>Wallpaper and glass look, runtime limits, always-on pacing, and workspace actions.</p>
        </div>
      </header>

      <article className='mc-v2-card mc-ts-settings-card' aria-labelledby='mc-ts-appearance-heading'>
        <div>
          <h2 id='mc-ts-appearance-heading'>Wallpaper &amp; glass</h2>
          <p className='mc-v2-note'>Synced live with the topbar picker and Client Desk across your devices.</p>
        </div>
        <AppearanceControls appearance={appearance} reducedMotion={reducedMotion} />
      </article>

      <RuntimeLimits />

      <AlwaysOnSettingsPanel />

      <RoutingSettings />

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
    </section>
  )
}
