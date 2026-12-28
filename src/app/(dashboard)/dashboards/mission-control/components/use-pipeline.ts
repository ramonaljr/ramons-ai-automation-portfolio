'use client'

import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'

import {
  deskSummary,
  manilaToday,
  type ClientDeskCommand,
  type ClientDeskSnapshot,
  type DeskSummary
} from '@/lib/client-desk/pipeline'
import { getSupabase } from '@/lib/supabase'

type PipelineStoreState = {
  snapshot: ClientDeskSnapshot | null
  error: string
  loading: boolean
  busy: boolean
}

export type PipelineCommandResult = {
  ok: boolean
  error?: string
  snapshot?: ClientDeskSnapshot
}

export type UsePipelineSnapshotReturn = {
  snapshot: ClientDeskSnapshot | null
  error: string
  loading: boolean
  busy: boolean
  refresh: () => Promise<void>
  runCommand: (command: ClientDeskCommand) => Promise<PipelineCommandResult>
  summary: DeskSummary | null
}

const serverState: PipelineStoreState = {
  snapshot: null,
  error: '',
  loading: true,
  busy: false
}

let store: PipelineStoreState = serverState
let started = false
let loadedAt = 0
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function emit(patch: Partial<PipelineStoreState>) {
  store = { ...store, ...patch }
  listeners.forEach(listener => listener())
}

/** Publishes a fresh Client Desk snapshot so Home, Analytics, Notifications, and topbar Search stay in sync. */
export function publishPipelineSnapshot(snapshot: ClientDeskSnapshot) {
  started = true
  loadedAt = Date.now()
  emit({ snapshot, error: '', loading: false, busy: false })
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

async function getBearerHeaders(json = false): Promise<Record<string, string>> {
  const session = await getSupabase()?.auth.getSession()
  const token = session?.data.session?.access_token
  const headers: Record<string, string> = {}

  if (token) headers.Authorization = `Bearer ${token}`
  if (json) headers['Content-Type'] = 'application/json'

  return headers
}

async function loadPipeline(): Promise<void> {
  if (inflight) return inflight

  emit({ loading: store.snapshot === null })

  inflight = (async () => {
    try {
      const headers = await getBearerHeaders(false)

      const response = await fetch('/api/client-desk', {
        headers,
        cache: 'no-store'
      })

      if (response.status === 401) {
        emit({ snapshot: null, error: 'Sign in to view pipeline data.', loading: false })

        return
      }

      const payload = (await response.json().catch(() => null)) as ClientDeskSnapshot | { error?: string } | null

      if (!response.ok) {
        const message =
          payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
            ? payload.error
            : 'Pipeline data is unavailable right now.'

        emit({ error: message, loading: false })

        return
      }

      emit({ snapshot: payload as ClientDeskSnapshot, error: '', loading: false })
      loadedAt = Date.now()
    } catch {
      emit({
        error: store.snapshot ? 'Could not refresh pipeline data.' : 'Pipeline data is unavailable right now.',
        loading: false
      })
    } finally {
      inflight = null
    }
  })()

  return inflight
}

async function executeCommand(command: ClientDeskCommand): Promise<PipelineCommandResult> {
  emit({ busy: true, error: '' })

  try {
    const headers = await getBearerHeaders(true)

    const response = await fetch('/api/client-desk', {
      method: 'POST',
      headers,
      cache: 'no-store',
      body: JSON.stringify(command)
    })

    const payload = (await response.json().catch(() => null)) as ClientDeskSnapshot | { error?: string } | null

    if (!response.ok) {
      const message =
        payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : 'Could not save that change. Try again.'

      emit({ error: message, busy: false })

      return { ok: false, error: message }
    }

    const next = payload as ClientDeskSnapshot

    loadedAt = Date.now()
    emit({ snapshot: next, error: '', busy: false, loading: false })

    return { ok: true, snapshot: next }
  } catch {
    const message = 'Network error. Could not save that change.'

    emit({ error: message, busy: false })

    return { ok: false, error: message }
  }
}

export function usePipelineSnapshot(): UsePipelineSnapshotReturn {
  const state = useSyncExternalStore(
    subscribe,
    () => store,
    () => serverState
  )

  useEffect(() => {
    if (!started || Date.now() - loadedAt > 60_000) {
      started = true
      void loadPipeline()
    }
  }, [])

  const refresh = useCallback(() => loadPipeline(), [])
  const runCommand = useCallback((command: ClientDeskCommand) => executeCommand(command), [])

  const summary = useMemo(() => {
    if (!state.snapshot) return null

    return deskSummary(state.snapshot, manilaToday())
  }, [state.snapshot])

  return {
    snapshot: state.snapshot,
    error: state.error,
    loading: state.loading,
    busy: state.busy,
    refresh,
    runCommand,
    summary
  }
}
