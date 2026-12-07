'use client'

import { useEffect, useState } from 'react'

import {
  parseCapabilitiesOverview,
  type CapabilitiesOverview,
  type CapabilityCommand
} from '@/lib/mission-control/capabilities'
import { getSupabase } from '@/lib/supabase'

async function accessToken() {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  if (!token) throw new Error('Not signed in')

  return token
}

// Send one owner command. The error text is the database's plain-language reason.
export async function sendCapabilityCommand(command: CapabilityCommand) {
  const token = await accessToken()

  const response = await fetch('/api/mission-control/capabilities', {
    method: 'POST',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  })

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null

    throw new Error(body?.error ?? 'The change could not be saved.')
  }
}

// The capability catalog, pending task-agent requests and pool usage. available is false until the
// capabilities migration exists, and the section then stays hidden. reload() fetches again after a
// command; refreshKey reloads when a mission changes (a step closing frees a pool slot).
export function useCapabilities(refreshKey: string) {
  const [loaded, setLoaded] = useState<{ overview: CapabilitiesOverview; available: boolean } | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const token = await accessToken()

        const response = await fetch('/api/mission-control/capabilities', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Capabilities unavailable')
        const data = (await response.json()) as { available?: boolean }

        if (active) setLoaded({ overview: parseCapabilitiesOverview(data), available: data.available !== false })
      } catch {
        if (active) setLoaded({ overview: parseCapabilitiesOverview(null), available: false })
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [refreshKey, reloads])

  return {
    overview: loaded?.overview ?? null,
    available: loaded?.available ?? false,
    reload: () => setReloads(count => count + 1)
  }
}
