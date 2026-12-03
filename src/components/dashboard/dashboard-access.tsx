'use client'

import { useEffect, useState, type ReactNode } from 'react'

import { getSupabase } from '@/lib/supabase'

/** Keep private dashboard UI hidden until the existing Supabase session is confirmed. */
export function DashboardAccess({ children }: { children: ReactNode }) {
  const [allowed, setAllowed] = useState(false)

  useEffect(() => {
    let active = true
    const supabase = getSupabase()

    if (!supabase) {
      window.location.replace('/login')

      return
    }

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      if (data.session) setAllowed(true)
      else window.location.replace('/login')
    })

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) setAllowed(true)
      else window.location.replace('/login')
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  if (!allowed) return <main aria-busy='true' aria-label='Checking sign-in' />

  return <>{children}</>
}
