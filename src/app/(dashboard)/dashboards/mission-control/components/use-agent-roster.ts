'use client'

import { useEffect, useState } from 'react'

import type { ProvisioningPack } from '@/lib/mission-control/agent-pack'
import {
  parseAgentRoster,
  type AgentRosterEntry,
  type AgentTransitionCommand,
  type AgentOnboardingCommand
} from '@/lib/mission-control/agents'
import { getSupabase } from '@/lib/supabase'

async function accessToken() {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token

  if (!token) throw new Error('Not signed in')

  return token
}

// Send one lifecycle command. The error text is the plain-language reason from the server.
export async function sendAgentTransition(command: AgentTransitionCommand) {
  const token = await accessToken()

  const response = await fetch('/api/mission-control/agents', {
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

async function postJson<T>(path: string, command: unknown, failure: string): Promise<T> {
  const token = await accessToken()

  const response = await fetch(path, {
    method: 'POST',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command)
  })

  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null

  if (!response.ok || !body) throw new Error(body?.error ?? failure)

  return body
}

// Save a draft, submit it for onboarding, or activate it. Returns the agent the database answered with.
export async function sendOnboardingCommand(command: AgentOnboardingCommand) {
  const body = await postJson<{ agent: { id: string; status: string } }>(
    '/api/mission-control/agents/onboarding',
    command,
    'The change could not be saved.'
  )

  return body.agent
}

export type PackDraft = {
  slug: string
  displayName: string
  department: string
  instructions: string
  toolAllowlist: string[]
  modelTier: 'fast' | 'reasoning'
  dailyTokenBudget: number | null
  dailyCostBudgetUsd: number | null
}

// Generate the provisioning pack for a saved agent. No side effects; the saved draft comes back too.
export function requestPack(agentId: string) {
  return postJson<{ pack: ProvisioningPack; draft: PackDraft }>(
    '/api/mission-control/agents/pack',
    { agentId },
    'The pack could not be generated.'
  )
}

// The registry roster. It changes rarely, so it loads once per mount and again when reload() runs.
// available is false until the registry exists, and callers then fall back to the built-in roster.
export function useAgentRoster() {
  const [loaded, setLoaded] = useState<{ agents: AgentRosterEntry[]; available: boolean } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const token = await accessToken()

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
  }, [reloadKey])

  return {
    agents: loaded?.agents ?? [],
    available: loaded?.available ?? false,
    loading: loaded === null,
    reload: () => setReloadKey(key => key + 1)
  }
}
