'use client'

import { useEffect, useState, type ReactNode } from 'react'

import { getSupabase } from '@/lib/supabase'

/** Keep private dashboard UI hidden until the existing Supabase session is confirmed. */
export function DashboardAccess({ children, ownerOnly = false }: { children: ReactNode; ownerOnly?: boolean }) {
  const [error, setError] = useState('')
  const [allowed, setAllowed] = useState(false)

  useEffect(() => {
    let active = true
    let version = 0
    let latestToken: string | null = null
    const supabase = getSupabase()

    if (!supabase) {
      window.location.replace('/login')

      return
    }

    async function verify(token?: string) {
      if (!active) return

      if (!token) {
        version++
        setAllowed(false)
        window.location.replace('/login')

        return
      }

      if (!ownerOnly) {
        setAllowed(true)

        return
      }

      if (latestToken === token) return
      latestToken = token
      const current = ++version

      setAllowed(false)

      try {
        const response = await fetch('/api/mission-control/access', {
          cache: 'no-store',
          headers: { Authorization: 'Bearer ' + token }
        })

        if (!active || current !== version) return

        if (response.ok) {
          setError('')
          setAllowed(true)

          return
        }

        if (response.status === 401) {
          window.location.replace('/login')

          return
        }

        setError(
          response.status === 403
            ? 'Mission Control is restricted to its owner.'
            : 'Owner access is temporarily unavailable.'
        )
      } catch {
        if (active && current === version) setError('Owner access is temporarily unavailable.')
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
        <a href='/dashboards'>Return to dashboards</a> · <button onClick={() => window.location.reload()}>Retry</button>
      </main>
    )
  if (!allowed) return <main aria-busy='true' aria-label='Checking sign-in' />

  return <>{children}</>
}
