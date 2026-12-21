'use client'

import { createContext, useCallback, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react'

import {
  EMPTY_CALL_BRIEF,
  type BriefProject,
  type BriefSavings,
  type BriefTask,
  type CallBriefState
} from '@/lib/call-brief'

const STORAGE_KEY = 'rv-call-brief-v1'

type SeedRequest = {
  people: number
  hours: number
  label: string
  version: number
}

type CallBriefStore = CallBriefState & {
  seedRequest: SeedRequest | null
}

const EMPTY_STORE: CallBriefStore = {
  ...EMPTY_CALL_BRIEF,
  seedRequest: null
}

let memoryState: CallBriefStore | null = null
const listeners = new Set<() => void>()

function readStore(): CallBriefStore {
  if (memoryState) return memoryState

  if (typeof window === 'undefined') return EMPTY_STORE

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)

    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CallBriefState>

      memoryState = {
        selectedTask: parsed.selectedTask ?? null,
        savedProjects: Array.isArray(parsed.savedProjects) ? parsed.savedProjects : [],
        savings: parsed.savings ?? null,
        seedRequest: null
      }

      return memoryState
    }
  } catch {
    // Blocked sessionStorage: keep in-memory state for this visit.
  }

  memoryState = EMPTY_STORE

  return memoryState
}

function writeStore(next: CallBriefStore) {
  memoryState = next

  if (typeof window !== 'undefined') {
    try {
      const persisted: CallBriefState = {
        selectedTask: next.selectedTask,
        savedProjects: next.savedProjects,
        savings: next.savings
      }

      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(persisted))
    } catch {
      // Ignore storage quota/privacy errors.
    }
  }

  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

type CallBriefContextValue = CallBriefStore & {
  setTask: (task: BriefTask | null) => void
  toggleProject: (project: BriefProject) => void
  removeProject: (slug: string) => void
  setSavings: (savings: BriefSavings) => void
  seedCalculator: (seed: { people: number; hours: number; label: string }) => void
  clearBrief: () => void
}

const CallBriefContext = createContext<CallBriefContextValue | null>(null)

export function CallBriefProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(subscribe, readStore, () => EMPTY_STORE)

  const setTask = useCallback((task: BriefTask | null) => {
    const current = readStore()

    writeStore({ ...current, selectedTask: task })
  }, [])

  const toggleProject = useCallback((project: BriefProject) => {
    const current = readStore()
    const exists = current.savedProjects.some(item => item.slug === project.slug)

    const savedProjects = exists
      ? current.savedProjects.filter(item => item.slug !== project.slug)
      : [...current.savedProjects, project]

    writeStore({ ...current, savedProjects })
  }, [])

  const removeProject = useCallback((slug: string) => {
    const current = readStore()

    writeStore({
      ...current,
      savedProjects: current.savedProjects.filter(item => item.slug !== slug)
    })
  }, [])

  const setSavings = useCallback((savings: BriefSavings) => {
    const current = readStore()

    writeStore({ ...current, savings })
  }, [])

  const seedCalculator = useCallback((seed: { people: number; hours: number; label: string }) => {
    const current = readStore()

    writeStore({
      ...current,
      seedRequest: {
        people: seed.people,
        hours: seed.hours,
        label: seed.label,
        version: (current.seedRequest?.version ?? 0) + 1
      }
    })
  }, [])

  const clearBrief = useCallback(() => {
    writeStore(EMPTY_STORE)
  }, [])

  const value = useMemo<CallBriefContextValue>(
    () => ({
      ...state,
      setTask,
      toggleProject,
      removeProject,
      setSavings,
      seedCalculator,
      clearBrief
    }),
    [state, setTask, toggleProject, removeProject, setSavings, seedCalculator, clearBrief]
  )

  return <CallBriefContext.Provider value={value}>{children}</CallBriefContext.Provider>
}

export function useCallBrief() {
  const ctx = useContext(CallBriefContext)

  if (!ctx) {
    return {
      ...EMPTY_STORE,
      setTask: () => undefined,
      toggleProject: () => undefined,
      removeProject: () => undefined,
      setSavings: () => undefined,
      seedCalculator: () => undefined,
      clearBrief: () => undefined
    } satisfies CallBriefContextValue
  }

  return ctx
}
