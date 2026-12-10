'use client'

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

import type { MissionAction } from '@/lib/mission-control/actions'
import type { MissionsResponse } from '@/lib/mission-control/missions'
import type { HermesAssignmentAttempt, HermesWorkerDiagnostics } from '@/lib/mission-control/types'
import { getSupabase } from '@/lib/supabase'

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
}

export type ActionsInbox = {
  actions: ExtendedMissionAction[]
  enabled: boolean
  destination: string | null
  connectors?: ConnectorStatus[]
}

type MissionControlContextValue = {
  missionsData: MissionsResponse | null
  missionsError: string
  runtime: HermesWorkerDiagnostics | null
  runtimeUnavailable: boolean
  actionsInbox: ActionsInbox | null
  pendingActionsCount: number | null

  /**
   * Everything waiting on the owner: pending, unexpired connector approvals plus submitted steps in active
   * missions. Overview, Tasks, Today and the command drawer all read this one number.
   */
  pendingDecisionsCount: number
  selectedMissionId: string
  selectMission: (id: string) => void
  busy: boolean

  /** The command in flight, so a button can show "Accepting…" on exactly the step it was pressed for. */
  pendingCommand: { action: string; assignmentId?: string } | null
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
  const [selectedMissionId, setSelectedMissionId] = useState('')
  const [busy, setBusy] = useState(false)
  const [pendingCommand, setPendingCommand] = useState<{ action: string; assignmentId?: string } | null>(null)

  const busyRef = useRef(false)
  const requestSequence = useRef(0)
  const pendingCreate = useRef<object | null>(null)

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
    try {
      const token = await getToken()

      const response = await fetch('/api/mission-control/actions', {
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })

      if (!response.ok) throw new Error('Unavailable')
      const result = (await response.json()) as ActionsInbox

      setActionsInbox(result)

      // Counted whether or not connector actions are switched on, the same way Overview lists them.
      setPendingActionsCount(
        result.actions.filter(a => a.status === 'pending' && new Date(a.expires_at).getTime() > Date.now()).length
      )
    } catch {
      setPendingActionsCount(null)
    }
  }, [getToken])

  const loadRuntime = useCallback(async () => {
    try {
      const token = await getToken()

      if (!token) throw new Error('Not signed in')

      const response = await fetch('/api/mission-control/runtime', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` }
      })

      if (!response.ok) throw new Error('Runtime unavailable')
      const data = (await response.json()) as HermesWorkerDiagnostics

      setRuntime(data)
      setRuntimeUnavailable(data.status === 'unavailable')
    } catch {
      setRuntimeUnavailable(true)
    }
  }, [getToken])

  const refreshAll = useCallback(async () => {
    if (busyRef.current) return
    await Promise.allSettled([
      requestMissions().catch(e => setMissionsError(e instanceof Error ? e.message : 'Live missions are unavailable.')),
      loadActions(),
      loadRuntime()
    ])
  }, [loadActions, loadRuntime, requestMissions])

  useEffect(() => {
    setSelectedMissionId(new URLSearchParams(window.location.search).get('mission') || '')
    void refreshAll()

    const timer = window.setInterval(() => void refreshAll(), 30_000)

    const onChanged = () => void refreshAll()
    const onSelected = (event: Event) => setSelectedMissionId(String((event as CustomEvent<unknown>).detail ?? ''))

    window.addEventListener('mc-actions-changed', onChanged)
    window.addEventListener('mc-missions-changed', onChanged)
    window.addEventListener('mc-mission-selected', onSelected)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('mc-actions-changed', onChanged)
      window.removeEventListener('mc-missions-changed', onChanged)
      window.removeEventListener('mc-mission-selected', onSelected)
    }
  }, [refreshAll])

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
        const creating = 'action' in body && body.action === 'create'
        const command = creating ? (pendingCreate.current ||= body) : body
        const data = await requestMissions(command)

        if (creating) {
          pendingCreate.current = null
        }

        window.dispatchEvent(new Event('mc-missions-changed'))

        return { ok: true, data }
      } catch (e) {
        if (
          'action' in body &&
          body.action === 'create' &&
          e instanceof Error &&
          'status' in e &&
          typeof e.status === 'number' &&
          e.status >= 400 &&
          e.status < 500
        ) {
          pendingCreate.current = null
        }

        const msg =
          (e instanceof Error ? e.message : 'Action failed.') +
          (pendingCreate.current ? ' Retrying creation will use the original request and values.' : '')

        setMissionsError(msg)

        return { ok: false, error: msg }
      } finally {
        busyRef.current = false
        setBusy(false)
        setPendingCommand(null)
      }
    },
    [requestMissions]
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

  const reviewStepsCount = (missionsData?.missions ?? [])
    .filter(mission => mission.lifecycle === 'active')
    .reduce((sum, mission) => sum + mission.assignments.filter(a => a.status === 'submitted').length, 0)

  const pendingDecisionsCount = (pendingActionsCount ?? 0) + reviewStepsCount

  return (
    <MissionControlContext.Provider
      value={{
        missionsData,
        missionsError,
        runtime,
        runtimeUnavailable,
        actionsInbox,
        pendingActionsCount,
        pendingDecisionsCount,
        selectedMissionId,
        selectMission,
        busy,
        pendingCommand,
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
