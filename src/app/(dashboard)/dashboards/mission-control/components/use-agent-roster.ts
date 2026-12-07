'use client'

import { useEffect, useState } from 'react'

import { parseAgentRoster, type AgentRosterEntry } from '@/lib/mission-control/agents'
import { getSupabase } from '@/lib/supabase'

// The registry roster. It changes rarely, so it loads once per mount. available is false until the
// registry exists, and callers then fall back to the built-in roster.
export function useAgentRoster() {
  const [loaded, setLoaded] = useState<{ agents: AgentRosterEntry[]; available: boolean } | null>(null)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        if (!token) throw new Error('Not signed in')

        const response = await fetch('/api/mission-control/agents', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Roster unavailable')
        const data = (await response.json()) as { agents?: unknown; available?: boolean }

        if (active) setLoaded({ agents: parseAgentRoster(data.agents), available: data.available !== false })
      } catch {
        if (active) setLoaded({ agents: [], available: false })
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [])

  return { agents: loaded?.agents ?? [], available: loaded?.available ?? false, loading: loaded === null }
}
