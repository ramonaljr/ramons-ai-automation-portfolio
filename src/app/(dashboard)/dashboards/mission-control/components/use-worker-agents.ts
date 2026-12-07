'use client'

import { useEffect, useState } from 'react'

import { parseWorkerAgentsOverview, type WorkerAgentsOverview } from '@/lib/mission-control/worker-agents'
import { getSupabase } from '@/lib/supabase'

// Nash and Miku with their inbox counts and triggers. Loads once per mount; available is false until
// the worker-agent migration exists, and the section then stays hidden.
export function useWorkerAgents(refreshKey: string) {
  const [loaded, setLoaded] = useState<{ overview: WorkerAgentsOverview; available: boolean } | null>(null)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        if (!token) throw new Error('Not signed in')

        const response = await fetch('/api/mission-control/agents/workers', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Worker agents unavailable')
        const data = (await response.json()) as { available?: boolean }

        if (active) setLoaded({ overview: parseWorkerAgentsOverview(data), available: data.available !== false })
      } catch {
        if (active) setLoaded({ overview: parseWorkerAgentsOverview(null), available: false })
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [refreshKey])

  return { overview: loaded?.overview ?? null, available: loaded?.available ?? false }
}
