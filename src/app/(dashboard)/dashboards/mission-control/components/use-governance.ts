'use client'

import { useEffect, useState } from 'react'

import { emptyGovernance, parseGovernance, type Governance } from '@/lib/mission-control/governance'
import { getSupabase } from '@/lib/supabase'

async function accessToken() {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  if (!token) throw new Error('Not signed in')

  return token
}

// Send one owner command. The error text is the database's plain-language reason.
export async function sendGovernanceCommand(path: string, command: unknown) {
  const token = await accessToken()

  const response = await fetch(path, {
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

// Governance for the Agents view. available is false until the governance migration exists, and the
// section then stays hidden. reload() fetches again after a command; refreshKey reloads when a mission
// changes (a refused tool call or an auto-pause may have happened).
export function useGovernance(refreshKey: string) {
  const [governance, setGovernance] = useState<Governance | null>(null)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const token = await accessToken()

        const response = await fetch('/api/mission-control/governance', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Governance unavailable')

        const data = parseGovernance(await response.json())

        if (active) setGovernance(data)
      } catch {
        if (active) setGovernance(emptyGovernance())
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [refreshKey, reloads])

  return { governance, reload: () => setReloads(count => count + 1) }
}
