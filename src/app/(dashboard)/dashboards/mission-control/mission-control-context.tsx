'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import type { ConnectorLightState, MissionAction } from '@/lib/mission-control/actions'
import { parseAgentRoster, type AgentRosterEntry } from '@/lib/mission-control/agents'
import { resolveRuntimeState, type RuntimeConnectionState } from '@/lib/mission-control/connection'
import type { EmailDraftCheck } from '@/lib/mission-control/email-draft'
import type { MissionsResponse } from '@/lib/mission-control/missions'
import { buildPulse, type Pulse } from '@/lib/mission-control/pulse'
import type { HermesAssignmentAttempt, HermesWorkerDiagnostics } from '@/lib/mission-control/types'
import { getSupabase } from '@/lib/supabase'

import { postWithConfirm } from './components/confirm-code'

export type ExtendedAttempt = HermesAssignmentAttempt & {
  errorCode?: string | null
  modelServed?: string | null
}

export type ConnectorStatus = {
  actionType: string
  label: string
  app: string
  webhook: string
  enabled: boolean
  n8nActive?: boolean | null
  state?: ConnectorLightState
}

export type ExtendedMissionAction = MissionAction & {
  action_type?:
    | 'clickup_kickoff'
    | 'email_draft'
    | 'invoice_draft'
    | 'crm_update'
    | 'drive_artifact'
    | 'sheet_row'
    | 'slack_brief'
    | 'contract_send'
    | string
  payload?: Record<string, unknown> | null
  destination?: string | null
  execution_id?: string | null
  receipt?: Record<string, unknown> | null
  emailCheck?: EmailDraftCheck
}

export type ActionsInbox = {
  actions: ExtendedMissionAction[]
  enabled: boolean
  destination: string | null
  connectors?: ConnectorStatus[]
}

export type ActionDecisionInput = {
  command: 'propose' | 'approve' | 'edit' | 'reject' | 'revise' | 'expire' | 'reconcile'
  missionId: string
  actionId?: string
  title?: string
  checklist?: string[]
  reason?: string
  [key: string]: unknown
}

export type ActionDecisionResult = {
  ok: boolean
  error?: string
  data?: Record<string, unknown>
}

/**
 * Canonical owner action decision flow shared across Home, Conversations, Workflows and Notifications.
 * Wraps confirm-code handling, POST /api/mission-control/actions, mc-actions-changed broadcast, and optional refresh.
 */
export async function runActionDecision(
  input: ActionDecisionInput,
  options?: { refresh?: () => Promise<void> }
): Promise<ActionDecisionResult> {
  try {
    const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

    const result = await postWithConfirm(extra =>
      fetch('/api/mission-control/actions', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ ...input, ...extra })
      })
    )

    if (!result.ok) {
      return {
        ok: false,
        error: typeof result.data.error === 'string' ? result.data.error : 'The action did not go through.',
        data: result.data
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('mc-actions-changed'))
    }

    await options?.refresh?.()

    return { ok: true, data: result.data }
  } catch {
    return {
      ok: false,
      error: 'The approval service did not answer. Check your connection and try again.'
    }
  }
}

type MissionControlContextValue = {
  missionsData: MissionsResponse | null
  missionsError: string
  runtime: HermesWorkerDiagnostics | null
  runtimeState: RuntimeConnectionState
  runtimeUnavailable: boolean
  failingProfileCount: number
  actionsInbox: ActionsInbox | null
  pendingActionsCount: number | null

  /**
   * Everything waiting on the owner: pending, unexpired connector approvals plus submitted steps in active
   * missions. Overview, Tasks, Today and the command drawer all read this one number.
   */
  pendingDecisionsCount: number

  /** Every count on the dashboard, from one pass over the same data. */
  pulse: Pulse

  /** True while the server is pushing changes; false when the page falls back to checking every minute. */
  liveUpdates: boolean

  /** Incremented on every SSE `change` event so views can react without running their own timers. */
  liveTick: number
  selectedMissionId: string
  selectMission: (id: string) => void
  busy: boolean

  /** The command in flight, so a button can show "Accepting…" on exactly the step it was pressed for. */
  pendingCommand: { action: string; assignmentId?: string } | null
  roster: AgentRosterEntry[]
  rosterAvailable: boolean
  reloadRoster: () => Promise<void>
  refreshAll: () => Promise<void>
  submitMissionCommand: (body: object) => Promise<{ ok: boolean; error?: string; data?: MissionsResponse }>
  findLatestAttempt: (assignmentId: string) => ExtendedAttempt | null
}

function toRetryRequest(body: object) {
  const { missionId, assignmentId, expectedVersion, note } = body as {
    missionId: string
    assignmentId: string
    expectedVersion: number
    note?: string
  }

  return { missionId, assignmentId, expectedVersion, reason: note?.trim() || 'Retried by the owner from the dashboard.' }
}

const MissionControlContext = createContext<MissionControlContextValue | null>(null)

export function MissionControlProvider({ children }: { children: ReactNode }) {
  const [missionsData, setMissionsData] = useState<MissionsResponse | null>(null)
  const [missionsError, setMissionsError] = useState('')
  const [runtime, setRuntime] = useState<HermesWorkerDiagnostics | null>(null)
  const [runtimeUnavailable, setRuntimeUnavailable] = useState(false)
  const [actionsInbox, setActionsInbox] = useState<ActionsInbox | null>(null)
  const [pendingActionsCount, setPendingActionsCount] = useState<number | null>(null)
  const [roster, setRoster] = useState<AgentRosterEntry[]>([])
  const [rosterAvailable, setRosterAvailable] = useState(false)
  const [selectedMissionId, setSelectedMissionId] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingCommand, setPendingCommand] = useState<{ action: string; assignmentId?: string } | null>(null)

  const [liveUpdates, setLiveUpdates] = useState(false)
  const [liveTick, setLiveTick] = useState(0)
  const busyRef = useRef(false)
  const pendingRefreshRef = useRef(false)
  const requestSequence = useRef(0)
  const actionsSequence = useRef(0)
  const runtimeSequence = useRef(0)
  const rosterSequence = useRef(0)

  const getToken = useCallback(async () => {
    const session = await getSupabase()?.auth.getSession()

    return session?.data.session?.access_token
  }, [])

  const requestMissions = useCallback(
    async (body?: object) => {
      const sequence = ++requestSequence.current
      const token = await getToken()

      // Retrying a blocked step has its own owner-only endpoint, which requires a written reason.
      const retrying = Boolean(body && 'action' in body && body.action === 'retry')
      const payload = retrying && body ? toRetryRequest(body) : body

      const response = await fetch(retrying ? '/api/mission-control/missions/retry' : '/api/mission-control/missions', {
        method: body ? 'POST' : 'GET',
        cache: 'no-store',
        headers: {
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        ...(payload ? { body: JSON.stringify(payload) } : {})
      })

      const result = await response.json().catch(() => ({}))

      if (!response.ok) {
        const error = new Error(
          result.error ||
            result.message ||
            (response.status === 401 ? 'Sign in to access live missions.' : 'Live missions are unavailable.')
        ) as Error & { status?: number }

        error.status = response.status
        throw error
      }

      if (sequence === requestSequence.current) {
        setMissionsData(result)
        setMissionsError('')
      }

      return result as MissionsResponse
    },
    [getToken]
  )

  const loadActions = useCallback(async () => {
    const seq = ++actionsSequence.current

    try {
      const token = await getToken()

      const response = await fetch('/api/mission-control/actions', {
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })

      if (!response.ok) throw new Error('Unavailable')
      const result = (await response.json()) as ActionsInbox

      if (seq !== actionsSequence.current) return
      setActionsInbox(result)

      // Counted whether or not connector actions are switched on, the same way Overview lists them.
      setPendingActionsCount(buildPulse([], result.actions).approvals)
    } catch {
      if (seq !== actionsSequence.current) return
      setPendingActionsCount(null)
    }
  }, [getToken])

  const loadRuntime = useCallback(async () => {
    const seq = ++runtimeSequence.current

    try {
      const token = await getToken()

      if (!token) throw new Error('Not signed in')

      const response = await fetch('/api/mission-control/runtime', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      })

      if (!response.ok) throw new Error('Runtime unavailable')
      const data = (await response.json()) as HermesWorkerDiagnostics

      if (seq !== runtimeSequence.current) return
      setRuntime(data)
      setRuntimeUnavailable(
        data.status === 'unavailable' || data.status === 'stale' || data.status === 'not_configured'
      )
    } catch {
      if (seq !== runtimeSequence.current) return
      setRuntimeUnavailable(true)
    }
  }, [getToken])

  const loadRoster = useCallback(async () => {
    const seq = ++rosterSequence.current

    try {
      const token = await getToken()

      if (!token) throw new Error('Not signed in')

      const response = await fetch('/api/mission-control/agents', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      })

      if (!response.ok) throw new Error('Roster unavailable')
      const data = (await response.json()) as { agents?: unknown; available?: boolean }

      if (seq !== rosterSequence.current) return
      setRoster(parseAgentRoster(data.agents))
      setRosterAvailable(data.available !== false)
    } catch {
      if (seq !== rosterSequence.current) return
      setRoster([])
      setRosterAvailable(false)
    }
  }, [getToken])

  const refreshAll = useCallback(async () => {
    if (busyRef.current) {
      pendingRefreshRef.current = true

      return
    }

    await Promise.allSettled([
      requestMissions().catch(e => setMissionsError(e instanceof Error ? e.message : 'Live missions are unavailable.')),
      loadActions(),
      loadRuntime(),
      loadRoster()
    ])
  }, [loadActions, loadRoster, loadRuntime, requestMissions])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read after mount, so the server and first client render match
    setSelectedMissionId(new URLSearchParams(window.location.search).get('mission') || '')
    void refreshAll()

    // The server pushes a change event when anything on the dashboard changes. If the stream can't be
    // reached, the page checks once a minute instead until the stream comes back. The stream pauses while
    // the tab is hidden and stops retrying on HTTP 401 (expired session).
    let unmounted = false
    let sessionExpired = false
    let streamController: AbortController | null = null
    let fallback: number | null = null
    let signature = ''
    let failures = 0

    const startFallback = () => {
      if (unmounted || sessionExpired || document.visibilityState === 'hidden') return
      setLiveUpdates(false)
      fallback ??= window.setInterval(() => void refreshAll(), 60_000)
    }

    const stopFallback = () => {
      if (fallback !== null) window.clearInterval(fallback)
      fallback = null
    }

    const stopStream = () => {
      if (streamController) {
        streamController.abort()
        streamController = null
      }

      stopFallback()
    }

    const startStream = () => {
      if (unmounted || sessionExpired || document.visibilityState === 'hidden') return
      stopStream()
      const controller = new AbortController()

      streamController = controller

      const listen = async () => {
        while (!controller.signal.aborted && !unmounted && !sessionExpired) {
          try {
            const token = await getToken()

            if (!token) throw new Error('Not signed in')

            const response = await fetch(`/api/mission-control/live${signature ? `?since=${signature}` : ''}`, {
              cache: 'no-store',
              headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
              signal: controller.signal
            })

            if (response.status === 401) {
              sessionExpired = true
              stopFallback()
              setLiveUpdates(false)
              setMissionsError('Sign in to access live missions.')

              return
            }

            if (!response.ok || !response.body) throw new Error('Live updates unavailable')
            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''

            stopFallback()
            setLiveUpdates(true)
            failures = 0

            for (;;) {
              const { value, done } = await reader.read()

              if (done) break
              buffer += decoder.decode(value, { stream: true })
              let split = buffer.indexOf('\n\n')

              while (split !== -1) {
                const block = buffer.slice(0, split)

                buffer = buffer.slice(split + 2)
                split = buffer.indexOf('\n\n')
                const event = /^event: (.+)$/m.exec(block)?.[1]
                const data = /^data: (.+)$/m.exec(block)?.[1]
                let parsed: { signature?: string | null } = {}

                if (data) {
                  try {
                    const candidate = JSON.parse(data)

                    if (candidate && typeof candidate === 'object') parsed = candidate as { signature?: string | null }
                  } catch {
                    continue
                  }
                }

                if (parsed.signature) signature = parsed.signature

                if (event === 'change') {
                  setLiveTick(tick => tick + 1)
                  void refreshAll()
                }

                if (event === 'error') throw new Error('Live updates unavailable')
              }
            }
          } catch {
            if (controller.signal.aborted || unmounted || sessionExpired) return
            failures += 1
            startFallback()
            await new Promise<void>(resolve => {
              const timer = window.setTimeout(resolve, Math.min(60_000, 5_000 * failures))

              controller.signal.addEventListener(
                'abort',
                () => {
                  window.clearTimeout(timer)
                  resolve()
                },
                { once: true }
              )
            })
          }
        }
      }

      void listen()
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopStream()
        setLiveUpdates(false)
      } else if (!unmounted && !sessionExpired) {
        void refreshAll()
        startStream()
      }
    }

    if (document.visibilityState !== 'hidden') {
      startStream()
    }

    const onChanged = () => {
      setLiveTick(tick => tick + 1)
      void refreshAll()
    }

    const onSelected = (event: Event) => setSelectedMissionId(String((event as CustomEvent<unknown>).detail ?? ''))

    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('mc-actions-changed', onChanged)
    window.addEventListener('mc-missions-changed', onChanged)
    window.addEventListener('mc-mission-selected', onSelected)

    return () => {
      unmounted = true
      stopStream()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('mc-actions-changed', onChanged)
      window.removeEventListener('mc-missions-changed', onChanged)
      window.removeEventListener('mc-mission-selected', onSelected)
    }
  }, [getToken, refreshAll])

  const selectMission = useCallback((id: string) => {
    setSelectedMissionId(id)
    const url = new URL(window.location.href)

    if (id) url.searchParams.set('mission', id)
    else url.searchParams.delete('mission')
    window.history.replaceState(null, '', url)
    window.dispatchEvent(new CustomEvent('mc-mission-selected', { detail: id }))
  }, [])

  const submitMissionCommand = useCallback(
    async (body: object): Promise<{ ok: boolean; error?: string; data?: MissionsResponse }> => {
      if (busyRef.current) return { ok: false, error: 'Another action is in progress.' }
      busyRef.current = true
      setBusy(true)
      setPendingCommand({
        action: 'action' in body ? String(body.action) : 'command',
        assignmentId: 'assignmentId' in body ? String(body.assignmentId) : undefined
      })

      try {
        const data = await requestMissions(body)

        // Release busyRef before broadcasting so listeners calling refreshAll() are not dropped.
        busyRef.current = false
        pendingRefreshRef.current = false
        window.dispatchEvent(new Event('mc-missions-changed'))

        return { ok: true, data }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Action failed.'

        return { ok: false, error: msg }
      } finally {
        busyRef.current = false
        setBusy(false)
        setPendingCommand(null)

        if (pendingRefreshRef.current) {
          pendingRefreshRef.current = false
          void refreshAll()
        }
      }
    },
    [refreshAll, requestMissions]
  )

  const findLatestAttempt = useCallback(
    (assignmentId: string): ExtendedAttempt | null => {
      if (!runtime?.profiles) return null

      const matches: ExtendedAttempt[] = []

      for (const profile of runtime.profiles) {
        for (const attempt of profile.active) {
          if (attempt.assignmentId === assignmentId) matches.push(attempt as ExtendedAttempt)
        }

        if (profile.latest && profile.latest.assignmentId === assignmentId) {
          matches.push(profile.latest as ExtendedAttempt)
        }
      }

      if (!matches.length) return null

      matches.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())

      return matches[0]
    },
    [runtime]
  )

  const runtimeState = useMemo(
    () => resolveRuntimeState(runtime, runtimeUnavailable),
    [runtime, runtimeUnavailable]
  )

  const failingProfileCount = useMemo(
    () =>
      (runtime?.profiles ?? []).filter(
        profile => profile.lastCheck === 'unavailable' || profile.lastCheck === 'tools_enabled'
      ).length,
    [runtime]
  )

  const pulse = useMemo(
    () => buildPulse(missionsData?.missions ?? [], actionsInbox?.actions ?? null),
    [missionsData, actionsInbox]
  )

  const pendingDecisionsCount = pulse.decisions

  return (
    <MissionControlContext.Provider
      value={{
        missionsData,
        missionsError,
        runtime,
        runtimeState,
        runtimeUnavailable,
        failingProfileCount,
        actionsInbox,
        pendingActionsCount,
        pendingDecisionsCount,
        pulse,
        liveUpdates,
        liveTick,
        selectedMissionId,
        selectMission,
        busy,
        pendingCommand,
        roster,
        rosterAvailable,
        reloadRoster: loadRoster,
        refreshAll,
        submitMissionCommand,
        findLatestAttempt
      }}
    >
      {children}
    </MissionControlContext.Provider>
  )
}

export function useMissionControl() {
  const ctx = useContext(MissionControlContext)

  if (!ctx) throw new Error('useMissionControl must be used inside MissionControlProvider')

  return ctx
}

export function useActionDecision() {
  const { refreshAll } = useMissionControl()

  return useCallback(
    (input: ActionDecisionInput) => runActionDecision(input, { refresh: refreshAll }),
    [refreshAll]
  )
}
