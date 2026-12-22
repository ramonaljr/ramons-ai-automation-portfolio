'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { getSupabase } from '@/lib/supabase'

/** An always-on route failed; status 503 means the database update for that phase is not applied yet. */
export class AlwaysOnError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** GET (no body) or POST (body) one of the always-on routes with the owner's session, like the other panels. */
export async function requestAlwaysOn<T>(path: string, body?: object): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  })

  const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string }

  if (!response.ok) {
    throw new AlwaysOnError(
      data.error ||
        data.message ||
        (response.status === 401
          ? 'Sign in to see this.'
          : response.status === 503
            ? 'Not switched on yet.'
            : 'This is unavailable right now.'),
      response.status
    )
  }

  return data as T
}

export const isNotApplied = (cause: unknown) => cause instanceof AlwaysOnError && cause.status === 503

export type ResourceState<T> = {

  /** loading: first load; ready: data is current; unavailable: the route answered 503; error: anything else. */
  status: 'loading' | 'ready' | 'unavailable' | 'error'
  data: T | null
  error: string
}

/**
 * Loads one always-on route and reloads it when refreshKey changes (callers tie it to the mission data,
 * which the live stream keeps fresh). A failed reload keeps the last good data on screen.
 */
export function useAlwaysOnResource<T>(path: string, refreshKey: string) {
  const [state, setState] = useState<ResourceState<T>>({ status: 'loading', data: null, error: '' })
  const sequence = useRef(0)

  const load = useCallback(async () => {
    const current = ++sequence.current

    try {
      const data = await requestAlwaysOn<T>(path)

      if (current === sequence.current) setState({ status: 'ready', data, error: '' })
    } catch (cause) {
      if (current !== sequence.current) return

      if (isNotApplied(cause)) {
        setState({ status: 'unavailable', data: null, error: '' })

        return
      }

      const message = cause instanceof Error ? cause.message : 'This is unavailable right now.'

      setState(previous =>
        previous.data ? { ...previous, error: message } : { status: 'error', data: null, error: message }
      )
    }
  }, [path])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void load()
  }, [load, refreshKey])

  /** Puts a POST answer on screen at once (the routes answer with the fresh snapshot where they can). */
  const replace = useCallback((data: T) => {
    sequence.current += 1
    setState({ status: 'ready', data, error: '' })
  }, [])

  return { ...state, reload: load, replace }
}
