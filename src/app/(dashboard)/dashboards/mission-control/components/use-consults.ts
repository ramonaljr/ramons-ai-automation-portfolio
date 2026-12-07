'use client'

import { useEffect, useState } from 'react'

import { parseConsults, type Consult } from '@/lib/mission-control/consults'
import { getSupabase } from '@/lib/supabase'

async function ownerToken() {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  if (!token) throw new Error('Not signed in')

  return token
}

// Consults between agents for one mission (or all missions when missionId is null). Reloads when
// refreshKey changes, which callers tie to the mission data so the list follows the live run.
export function useConsults(missionId: string | null, refreshKey: string) {
  const [loaded, setLoaded] = useState<{ key: string; consults: Consult[] } | null>(null)
  const [reloads, setReloads] = useState(0)
  const key = `${missionId ?? 'all'}:${refreshKey}:${reloads}`

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const token = await ownerToken()
        const query = missionId ? `?missionId=${missionId}` : ''

        const response = await fetch(`/api/mission-control/consults${query}`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Consults unavailable')
        const data = (await response.json()) as { consults?: unknown }

        if (active) setLoaded({ key, consults: parseConsults(data.consults) })
      } catch {
        if (active) setLoaded({ key, consults: [] })
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [key, missionId])

  return {
    consults: loaded?.consults ?? [],
    reload: () => setReloads(count => count + 1)
  }
}

export async function cancelConsult(consultId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const token = await ownerToken()

    const response = await fetch('/api/mission-control/consults', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', consultId })
    })

    if (response.ok) return { ok: true }
    const data = (await response.json().catch(() => ({}))) as { error?: string }

    return { ok: false, error: data.error ?? 'The consult could not be cancelled.' }
  } catch {
    return { ok: false, error: 'The consult could not be cancelled.' }
  }
}
