'use client'

import { useEffect, useState, type ReactNode } from 'react'

import { getSupabase } from '@/lib/supabase'

// A page shown inside Client Desk's frame sends the whole window to sign in, not just the frame.
function toLogin() {
  try {
    if (window.top && window.top !== window && window.top.location.origin === window.location.origin) {
      window.top.location.replace('/login')

      return
    }
  } catch {
    // A frame from another site: fall back to this window.
  }

  window.location.replace('/login')
}

/** Keep private dashboard UI hidden until the existing Supabase session is confirmed. */
export function DashboardAccess({ children, ownerOnly = false }: { children: ReactNode; ownerOnly?: boolean }) {
  const [error, setError] = useState('')
  const [allowed, setAllowed] = useState(false)

  useEffect(() => {
    let active = true
    let version = 0
    let latestToken: string | null = null
    let isAllowed = false
    const supabase = getSupabase()

    if (!supabase) {
      toLogin()

      return
    }

    async function verify(token?: string) {
      if (!active) return

      if (!token) {
        version++
        isAllowed = false
        setAllowed(false)
        toLogin()

        return
      }

      if (!ownerOnly) {
        isAllowed = true
        setAllowed(true)

        return
      }

      if (latestToken === token) return
      latestToken = token
      const current = ++version

      // Keep the UI mounted across background JWT refreshes; only revoke on 401/403.
      if (!isAllowed) setAllowed(false)

      try {
        const response = await fetch('/api/mission-control/access', {
          cache: 'no-store',
          headers: { Authorization: 'Bearer ' + token }
        })

        if (!active || current !== version) return

        if (response.ok) {
          isAllowed = true
          setError('')
          setAllowed(true)

          return
        }

        if (response.status === 401) {
          isAllowed = false
          setAllowed(false)
          toLogin()

          return
        }

        if (response.status === 403) {
          isAllowed = false
          setAllowed(false)
          setError('This workspace is restricted to its owner.')

          return
        }

        if (!isAllowed) setError('Owner access is temporarily unavailable.')
      } catch {
        if (active && current === version && !isAllowed) setError('Owner access is temporarily unavailable.')
      }
    }

    void supabase.auth.getSession().then(({ data }) => verify(data.session?.access_token))

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      void verify(session?.access_token)
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [ownerOnly])

  if (error && !allowed)
    return (
      <main>
        <p role='alert'>{error}</p>
        <a href='/dashboards' target='_top'>
          Return to dashboards
        </a> · <button onClick={() => window.location.reload()}>Retry</button>
      </main>
    )
  if (!allowed) return <main aria-busy='true' aria-label='Checking sign-in' />

  return <>{children}</>
}
