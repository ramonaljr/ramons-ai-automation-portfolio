'use client'

import { useEffect, useSyncExternalStore } from 'react'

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

type CapabilitiesSnapshot = { overview: CapabilitiesOverview; available: boolean } | null

let sharedCapabilities: CapabilitiesSnapshot = null
const listeners = new Set<() => void>()
let inflight: Promise<void> | null = null
let again = false
let lastKey = ''
let loadedAt = 0

function publish(next: CapabilitiesSnapshot) {
  sharedCapabilities = next
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

export function reloadCapabilities(force = false): Promise<void> {
  if (inflight) {
    if (force) again = true

    return inflight
  }

  if (!force && Date.now() - loadedAt < 1_500) return Promise.resolve()

  inflight = (async () => {
    try {
      const token = await accessToken()

      const response = await fetch('/api/mission-control/capabilities', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      })

      if (!response.ok) throw new Error('Capabilities unavailable')
      const data = (await response.json()) as { available?: boolean }

      publish({ overview: parseCapabilitiesOverview(data), available: data.available !== false })
    } catch {
      publish({ overview: parseCapabilitiesOverview(null), available: false })
    } finally {
      loadedAt = Date.now()
      inflight = null

      if (again) {
        again = false
        void reloadCapabilities(true)
      }
    }
  })()

  return inflight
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
  const loaded = useSyncExternalStore(
    subscribe,
    () => sharedCapabilities,
    () => sharedCapabilities
  )

  useEffect(() => {
    const keyChanged = refreshKey !== lastKey

    if (keyChanged) lastKey = refreshKey
    void reloadCapabilities(keyChanged && sharedCapabilities !== null)
  }, [refreshKey])

  return {
    overview: loaded?.overview ?? null,
    available: loaded?.available ?? false,
    reload: () => void reloadCapabilities(true)
  }
}
