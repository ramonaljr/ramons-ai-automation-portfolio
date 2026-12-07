'use client'

import { useEffect, useState } from 'react'

import { parseTokenCapital, type TokenCapital } from '@/lib/mission-control/token-capital'
import { getSupabase } from '@/lib/supabase'

// Token capital for the Agents view. Reloads when the mission data changes; available is false until the
// migration exists, and the section then stays hidden.
export function useTokenCapital(refreshKey: string) {
  const [capital, setCapital] = useState<TokenCapital | null>(null)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        if (!token) throw new Error('Not signed in')

        const response = await fetch('/api/mission-control/agents/capital?days=14', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Token capital unavailable')

        const data = parseTokenCapital(await response.json())

        if (active) setCapital(data)
      } catch {
        if (active) setCapital(parseTokenCapital(null))
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [refreshKey])

  return capital
}
