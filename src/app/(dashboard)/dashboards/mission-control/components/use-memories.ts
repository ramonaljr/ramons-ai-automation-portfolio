'use client'

import { useEffect, useState } from 'react'

import { parseMemories, type Memory, type MemoryKind } from '@/lib/mission-control/memories'
import { getSupabase } from '@/lib/supabase'

async function ownerToken() {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  if (!token) throw new Error('Not signed in')

  return token
}

// Proposed and active agent memories. Reloads when refreshKey changes, which callers tie to the
// mission data so a newly proposed memory appears with its step.
export function useMemories(refreshKey: string) {
  const [loaded, setLoaded] = useState<{ key: string; memories: Memory[]; available: boolean } | null>(null)
  const [reloads, setReloads] = useState(0)
  const key = `${refreshKey}:${reloads}`

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const token = await ownerToken()

        const response = await fetch('/api/mission-control/memories', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok) throw new Error('Memories unavailable')
        const data = (await response.json()) as { memories?: unknown; available?: boolean }

        if (active) setLoaded({ key, memories: parseMemories(data.memories), available: data.available !== false })
      } catch {
        if (active) setLoaded({ key, memories: [], available: false })
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [key])

  useEffect(() => {
    const onChanged = () => setReloads(count => count + 1)

    window.addEventListener('mc-memories-changed', onChanged)

    return () => window.removeEventListener('mc-memories-changed', onChanged)
  }, [])

  return {
    memories: loaded?.memories ?? [],
    available: loaded?.available ?? true,
    loading: loaded === null,
    reload: () => setReloads(count => count + 1)
  }
}

async function send(body: object): Promise<{ ok: boolean; error?: string }> {
  try {
    const token = await ownerToken()

    const response = await fetch('/api/mission-control/memories', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

    if (response.ok) {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('mc-memories-changed'))

      return { ok: true }
    }

    const data = (await response.json().catch(() => ({}))) as { error?: string }

    return { ok: false, error: data.error ?? 'The memory could not be saved.' }
  } catch {
    return { ok: false, error: 'The memory could not be saved.' }
  }
}

export const addMemory = (engagementId: string | null, kind: MemoryKind, content: string) =>
  send({ action: 'add', engagementId, kind, content })

export const updateMemory = (id: string, content: string) => send({ action: 'update', id, content })

export const archiveMemory = (id: string) => send({ action: 'archive', id })
