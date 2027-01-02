'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { ALL_VIEWS } from './data'
import {
  deptDisplayName,
  findDatasetRole,
  getDatasetTaskById,
  normalizeDatasetDeptSlug,
  resolveDatasetTaskId,
  useDataset
} from './dataset-context'
import type {
  AuditRow,
  ChatThread,
  DashboardSettings,
  DashboardStoreValue,
  DashboardView,
  KanbanTask,
  MemoryFact,
  NewRequestInput,
  NotificationItem,
  OwnerRuleItem,
  ProposedMemory,
  TaskStartMode,
  TeamMember
} from './types'

const DashboardContext = createContext<DashboardStoreValue | null>(null)

function isValidView(value: string): value is DashboardView {
  return ALL_VIEWS.includes(value as DashboardView)
}

function isValidMode(value: string | undefined): value is TaskStartMode {
  return value === 'play' || value === 'waiting' || value === 'step0'
}

type ParsedHash =
  | { kind: 'view'; view: DashboardView }
  | { kind: 'swarm'; deptSlug: string }
  | { kind: 'task'; taskId: string; mode: TaskStartMode }

function isAllowedParentOrigin(origin: string): boolean {
  if (typeof window !== 'undefined' && origin === window.location.origin) return true

  if (
    origin === 'https://raijuu.ai' ||
    origin === 'https://www.raijuu.ai' ||
    origin === 'https://ramonvallejera.com' ||
    origin === 'https://www.ramonvallejera.com'
  ) {
    return true
  }

  if (/^https:\/\/raijuu-ai-automation(?:-[a-z0-9-]+)?\.vercel\.app$/i.test(origin)) return true
  if (/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)) return true

  return false
}

function writeHash(hash: string) {
  if (typeof window === 'undefined') return
  const clean = hash.replace(/^#/, '')
  const next = `#${clean}`

  if (window.location.hash !== next) {
    window.history.replaceState(null, '', next)
  }

  try {
    if (window.self !== window.top) {
      window.parent.postMessage({ type: 'bfs:hash', hash: clean }, '*')
    }
  } catch {
    // Ignore cross-origin parent frame access errors.
  }
}

function formatNowTime(): string {
  const now = new Date()
  const hours = now.getHours()
  const mins = String(now.getMinutes()).padStart(2, '0')

  return `${hours}:${mins}`
}

function sanitizeHelperAccess(access: string, fallback: string): string {
  if (/full access|approve/i.test(access)) return fallback

  return access.trim() || fallback
}

type PersistedState = {
  approvedIds?: string[]
  readNoteIds?: string[]
  notifications?: NotificationItem[]
  queuedTasks?: KanbanTask[]
  chatThreads?: ChatThread[]
  takeoverChatIds?: string[]
  pausedAutos?: string[]
  automationLastRun?: Record<string, string>
  connectedIntegrations?: string[]
  teamMembers?: TeamMember[]
  settings?: DashboardSettings
  sessionAuditEvents?: AuditRow[]
  ownerRules?: OwnerRuleItem[]
  learnedMemories?: MemoryFact[]
  proposedMemories?: ProposedMemory[]
  pausedSchedules?: string[]
  scheduleLastRun?: Record<string, string>
  emergencyPaused?: boolean
  governanceState?: Record<string, boolean>
  promptNotes?: Record<string, string>
}

function readPersisted(storageKey: string): PersistedState | null {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(storageKey)

    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown

    if (typeof parsed !== 'object' || parsed === null) return null

    return parsed as PersistedState
  } catch {
    return null
  }
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const dataset = useDataset()

  const defaultAutomationLastRun = useCallback((): Record<string, string> => {
    return Object.fromEntries(Object.entries(dataset.automationMeta).map(([name, meta]) => [name, meta.lastRun]))
  }, [dataset.automationMeta])

  const defaultConnectedIds = useCallback((): Set<string> => {
    return new Set(dataset.integrations.filter(item => item.defaultConnected).map(item => item.id))
  }, [dataset.integrations])

  const parseHash = useCallback(
    (rawHash: string): ParsedHash | null => {
      const hash = rawHash.replace(/^#/, '').trim()

      if (!hash) return null

      if (hash.startsWith('task:')) {
        const parts = hash.slice(5).split(':')
        const taskId = parts[0]
        const mode = isValidMode(parts[1]) ? parts[1] : 'play'

        if (getDatasetTaskById(dataset, taskId)) return { kind: 'task', taskId, mode }

        return null
      }

      if (dataset.runs.some(run => run.slug === hash)) {
        return { kind: 'swarm', deptSlug: hash }
      }

      if (isValidView(hash)) {
        return { kind: 'view', view: hash }
      }

      return null
    },
    [dataset]
  )

  const [view, setView] = useState<DashboardView>('home')
  const [flowDepartment, setFlowDepartment] = useState<string>(dataset.defaultDeptSlug)
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const [taskStartMode, setTaskStartMode] = useState<TaskStartMode>('play')

  const [approvedIds, setApprovedIds] = useState<Set<string>>(() => new Set(dataset.initialApprovedIds))
  const [readNoteIds, setReadNoteIds] = useState<Set<string>>(() => new Set())
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => dataset.initialNotifications)
  const [queuedTasks, setQueuedTasks] = useState<KanbanTask[]>(() => dataset.initialKanbanTasks)
  const [chatThreads, setChatThreads] = useState<ChatThread[]>(() => dataset.initialChatThreads)
  const [activeChatId, setActiveChatId] = useState<string>(dataset.initialChatThreads[0]?.id ?? dataset.defaultChatId)
  const [takeoverChatIds, setTakeoverChatIds] = useState<Set<string>>(() => new Set())
  const [pausedAutos, setPausedAutos] = useState<Set<string>>(() => new Set())

  const [automationLastRun, setAutomationLastRun] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(dataset.automationMeta).map(([name, meta]) => [name, meta.lastRun]))
  )

  const [connectedIntegrations, setConnectedIntegrations] = useState<Set<string>>(
    () => new Set(dataset.integrations.filter(item => item.defaultConnected).map(item => item.id))
  )

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => dataset.initialTeamMembers)
  const [settings, setSettings] = useState<DashboardSettings>(() => dataset.initialSettings)
  const [sessionAuditEvents, setSessionAuditEvents] = useState<AuditRow[]>([])
  const [ownerRules, setOwnerRules] = useState<OwnerRuleItem[]>(() => dataset.brain.ownerRules)
  const [learnedMemories, setLearnedMemories] = useState<MemoryFact[]>(() => dataset.brain.learnedMemories)
  const [proposedMemories, setProposedMemories] = useState<ProposedMemory[]>(() => dataset.brain.proposedMemories)

  const [pausedSchedules, setPausedSchedules] = useState<Set<string>>(
    () => new Set(dataset.brain.schedules.filter(s => !s.activeByDefault).map(s => s.id))
  )

  const [scheduleLastRun, setScheduleLastRun] = useState<Record<string, string>>(() =>
    Object.fromEntries(dataset.brain.schedules.map(s => [s.id, s.lastRun]))
  )

  const [emergencyPaused, setEmergencyPaused] = useState(false)

  const [governanceState, setGovernanceState] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(dataset.brain.governanceSwitches.map(sw => [sw.id, sw.defaultOn]))
  )

  const [promptNotes, setPromptNotes] = useState<Record<string, string>>({})

  const [toast, setToast] = useState<string | null>(null)

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const eventCounter = useRef(0)
  const hydratedRef = useRef(false)
  const skipNextSaveRef = useRef(false)

  const clearToast = useCallback(() => {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current)
      toastTimer.current = null
    }

    setToast(null)
  }, [])

  const showToast = useCallback((message: string) => {
    if (toastTimer.current) {
      clearTimeout(toastTimer.current)
    }

    setToast(message)
    toastTimer.current = setTimeout(() => {
      setToast(null)
      toastTimer.current = null
    }, 2800)
  }, [])

  const appendAudit = useCallback((event: Omit<AuditRow, 'id' | 'time'>) => {
    eventCounter.current += 1

    const entry: AuditRow = {
      ...event,
      id: `session-${Date.now()}-${eventCounter.current}`,
      time: formatNowTime()
    }

    setSessionAuditEvents(prev => [entry, ...prev].slice(0, 60))
  }, [])

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])

  const applyParsedHash = useCallback(
    (parsed: ParsedHash) => {
      if (parsed.kind === 'task') {
        const task = getDatasetTaskById(dataset, parsed.taskId)

        if (task) {
          setFlowDepartment(task.deptSlug)
          setActiveTaskId(task.id)
          setTaskStartMode(parsed.mode)
          setView('flows')
        }

        return
      }

      if (parsed.kind === 'swarm') {
        setFlowDepartment(parsed.deptSlug)
        setActiveTaskId(null)
        setView('flows')

        return
      }

      setView(parsed.view)

      if (parsed.view === 'flows') {
        setActiveTaskId(null)
      }
    },
    [dataset]
  )

  // Hydrate persisted sample state and sync URL hash after first paint (SSR-safe).
  useEffect(() => {
    const hydrate = () => {
      const saved = readPersisted(dataset.storageKey)

      if (saved) {
        if (Array.isArray(saved.approvedIds)) setApprovedIds(new Set(saved.approvedIds))
        if (Array.isArray(saved.readNoteIds)) setReadNoteIds(new Set(saved.readNoteIds))
        if (Array.isArray(saved.notifications) && saved.notifications.length) setNotifications(saved.notifications)
        if (Array.isArray(saved.queuedTasks) && saved.queuedTasks.length) setQueuedTasks(saved.queuedTasks)
        if (Array.isArray(saved.chatThreads) && saved.chatThreads.length) setChatThreads(saved.chatThreads)
        if (Array.isArray(saved.takeoverChatIds)) setTakeoverChatIds(new Set(saved.takeoverChatIds))
        if (Array.isArray(saved.pausedAutos)) setPausedAutos(new Set(saved.pausedAutos))

        if (saved.automationLastRun && typeof saved.automationLastRun === 'object') {
          setAutomationLastRun({ ...defaultAutomationLastRun(), ...saved.automationLastRun })
        }

        if (Array.isArray(saved.connectedIntegrations)) {
          setConnectedIntegrations(new Set(saved.connectedIntegrations))
        }

        if (Array.isArray(saved.teamMembers) && saved.teamMembers.length) {
          setTeamMembers(saved.teamMembers)
        }

        if (saved.settings && typeof saved.settings === 'object') {
          setSettings({ ...dataset.initialSettings, ...saved.settings })
        }

        if (Array.isArray(saved.sessionAuditEvents)) {
          setSessionAuditEvents(saved.sessionAuditEvents)
        }

        if (Array.isArray(saved.ownerRules) && saved.ownerRules.length) {
          setOwnerRules(saved.ownerRules)
        }

        if (Array.isArray(saved.learnedMemories)) {
          setLearnedMemories(saved.learnedMemories)
        }

        if (Array.isArray(saved.proposedMemories)) {
          setProposedMemories(saved.proposedMemories)
        }

        if (Array.isArray(saved.pausedSchedules)) {
          setPausedSchedules(new Set(saved.pausedSchedules))
        }

        if (saved.scheduleLastRun && typeof saved.scheduleLastRun === 'object') {
          setScheduleLastRun({
            ...Object.fromEntries(dataset.brain.schedules.map(s => [s.id, s.lastRun])),
            ...saved.scheduleLastRun
          })
        }

        if (typeof saved.emergencyPaused === 'boolean') {
          setEmergencyPaused(saved.emergencyPaused)
        }

        if (saved.governanceState && typeof saved.governanceState === 'object') {
          setGovernanceState({
            ...Object.fromEntries(dataset.brain.governanceSwitches.map(sw => [sw.id, sw.defaultOn])),
            ...saved.governanceState
          })
        }

        if (saved.promptNotes && typeof saved.promptNotes === 'object') {
          setPromptNotes(saved.promptNotes)
        }
      }

      hydratedRef.current = true

      const parsed = parseHash(window.location.hash)

      if (parsed) {
        applyParsedHash(parsed)
      }

      if (window.self !== window.top) {
        window.parent.postMessage({ type: 'bfs:ready', protocol: 1 }, '*')
      }
    }

    const syncHashOnly = () => {
      const parsed = parseHash(window.location.hash)

      if (parsed) {
        applyParsedHash(parsed)
      }
    }

    const onMessage = (event: MessageEvent) => {
      if (!isAllowedParentOrigin(event.origin)) return
      const data = event.data

      if (
        typeof data === 'object' &&
        data !== null &&
        (data as { type?: unknown }).type === 'bfs:navigate' &&
        typeof (data as { hash?: unknown }).hash === 'string'
      ) {
        const rawHash = (data as { hash: string }).hash
        const parsed = parseHash(rawHash)

        if (parsed) {
          applyParsedHash(parsed)
          writeHash(rawHash.replace(/^#/, ''))
        }
      }
    }

    const id = window.requestAnimationFrame(hydrate)

    window.addEventListener('hashchange', syncHashOnly)
    window.addEventListener('message', onMessage)

    return () => {
      window.cancelAnimationFrame(id)
      window.removeEventListener('hashchange', syncHashOnly)
      window.removeEventListener('message', onMessage)
    }
  }, [
    applyParsedHash,
    dataset.brain.governanceSwitches,
    dataset.brain.schedules,
    dataset.initialSettings,
    dataset.storageKey,
    defaultAutomationLastRun,
    parseHash
  ])

  useEffect(() => {
    if (!hydratedRef.current || typeof window === 'undefined') return

    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false

      return
    }

    const payload: PersistedState = {
      approvedIds: [...approvedIds],
      readNoteIds: [...readNoteIds],
      notifications,
      queuedTasks,
      chatThreads,
      takeoverChatIds: [...takeoverChatIds],
      pausedAutos: [...pausedAutos],
      automationLastRun,
      connectedIntegrations: [...connectedIntegrations],
      teamMembers,
      settings,
      sessionAuditEvents,
      ownerRules,
      learnedMemories,
      proposedMemories,
      pausedSchedules: [...pausedSchedules],
      scheduleLastRun,
      emergencyPaused,
      governanceState,
      promptNotes
    }

    try {
      window.localStorage.setItem(dataset.storageKey, JSON.stringify(payload))
    } catch {
      // Ignore storage quota or private-mode failures.
    }
  }, [
    dataset.storageKey,
    approvedIds,
    readNoteIds,
    notifications,
    queuedTasks,
    chatThreads,
    takeoverChatIds,
    pausedAutos,
    automationLastRun,
    connectedIntegrations,
    teamMembers,
    settings,
    sessionAuditEvents,
    ownerRules,
    learnedMemories,
    proposedMemories,
    pausedSchedules,
    scheduleLastRun,
    emergencyPaused,
    governanceState,
    promptNotes
  ])

  const goView = useCallback((nextView: DashboardView) => {
    setView(nextView)

    if (nextView === 'flows') {
      setActiveTaskId(null)
    }

    writeHash(nextView)

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [])

  const openSwarm = useCallback(
    (deptSlug: string) => {
      const valid = dataset.runs.some(run => run.slug === deptSlug)
        ? deptSlug
        : dataset.runs[0]?.slug ?? dataset.defaultDeptSlug

      setFlowDepartment(valid)
      setActiveTaskId(null)
      setView('flows')
      writeHash(valid)

      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    },
    [dataset]
  )

  const openTaskCanvas = useCallback(
    (taskId: string, mode: TaskStartMode = 'play') => {
      const resolved = resolveDatasetTaskId(dataset, taskId)
      const task = getDatasetTaskById(dataset, resolved) ?? dataset.taskRuns[0]

      setFlowDepartment(task.deptSlug)
      setActiveTaskId(task.id)
      setTaskStartMode(mode)
      setView('flows')
      writeHash(`task:${task.id}`)

      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'auto' })
      }
    },
    [dataset]
  )

  const openChat = useCallback((chatId: string) => {
    setActiveChatId(chatId)
    setView('chat')
    writeHash('chat')

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [])

  const approveTask = useCallback(
    (taskIdOrDeptSlug: string) => {
      const resolved = resolveDatasetTaskId(dataset, taskIdOrDeptSlug)
      const task = getDatasetTaskById(dataset, resolved)
      const deptSlug = task?.deptSlug ?? dataset.defaultDeptSlug

      setApprovedIds(prev => {
        if (prev.has(resolved)) return prev
        const next = new Set(prev)

        next.add(resolved)

        return next
      })

      setQueuedTasks(prev =>
        prev.map(item =>
          item.approvalId === resolved || (item.canvasId === resolved && item.column === 'n')
            ? { ...item, column: 'd', meta: 'Approved' }
            : item
        )
      )

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Approved: ${task?.title ?? resolved}`,
        deptSlug,
        deptName: deptDisplayName(dataset, deptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
    },
    [appendAudit, dataset]
  )

  const isApproved = useCallback(
    (taskIdOrDeptSlug: string) => {
      const resolved = resolveDatasetTaskId(dataset, taskIdOrDeptSlug)

      return approvedIds.has(resolved)
    },
    [approvedIds, dataset]
  )

  const markNoteRead = useCallback((id: string) => {
    setReadNoteIds(prev => {
      if (prev.has(id)) return prev
      const next = new Set(prev)

      next.add(id)

      return next
    })
  }, [])

  const markAllNotesRead = useCallback(() => {
    setReadNoteIds(prev => {
      const next = new Set(prev)

      for (const note of notifications) {
        if (note.kind !== 'you') {
          next.add(note.id)
        }
      }

      return next
    })
    showToast('Marked as read. Approvals still wait for you.')
  }, [notifications, showToast])

  const addQueuedTask = useCallback(
    (title: string, roleName: string, deptSlug: string) => {
      const cleanTitle = title.trim()

      if (!cleanTitle) return
      eventCounter.current += 1
      const id = `k-new-${Date.now()}-${eventCounter.current}`
      const normalizedDept = normalizeDatasetDeptSlug(dataset, deptSlug)
      const canvasId = resolveDatasetTaskId(dataset, normalizedDept)
      const deptName = deptDisplayName(dataset, normalizedDept)

      setQueuedTasks(prev => [
        {
          id,
          column: 'q',
          title: cleanTitle,
          roleName,
          deptSlug: normalizedDept,
          canvasId,
          meta: 'Starts next'
        },
        ...prev
      ])

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Queued task: ${cleanTitle}`,
        deptSlug: normalizedDept,
        deptName,
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast('Added to the queue.')
    },
    [appendAudit, dataset, showToast]
  )

  const submitNewRequest = useCallback(
    ({ customer, deptSlug, message }: NewRequestInput) => {
      const cleanCustomer = customer.trim()
      const cleanMessage = message.trim()

      if (!cleanCustomer || !cleanMessage) return

      eventCounter.current += 1
      const stamp = `${Date.now()}-${eventCounter.current}`
      const normalizedDept = normalizeDatasetDeptSlug(dataset, deptSlug)
      const deptName = deptDisplayName(dataset, normalizedDept)
      const canvasId = resolveDatasetTaskId(dataset, normalizedDept)

      const handler =
        dataset.deptDefaultHandler[normalizedDept] ??
        dataset.roles.find(role => role.deptSlug === normalizedDept)?.name ??
        'Lead'

      const avatarColor = dataset.avatarColors[eventCounter.current % dataset.avatarColors.length] ?? dataset.canvasTheme.accent
      const title = `${deptName} request: ${cleanCustomer}`

      const newChat: ChatThread = {
        id: `chat-${stamp}`,
        customer: cleanCustomer,
        preview: cleanMessage,
        time: 'Just now',
        statusLabel: emergencyPaused ? 'Paused' : 'Queued',
        statusTone: emergencyPaused ? 'w' : 'k',
        deptSlug: normalizedDept,
        canvasId,
        channel: 'Sample form',
        handledBy: handler,
        avatarColor,
        messages: emergencyPaused
          ? [
              { sender: cleanCustomer, text: cleanMessage, fromCustomer: true },
              {
                sender: 'Emergency Pause',
                text: `Queued without AI drafting because Emergency Pause is active. Resume AI agents in Safety & Governance to draft a reply for ${deptName}.`,
                fromCustomer: false
              }
            ]
          : [
              { sender: cleanCustomer, text: cleanMessage, fromCustomer: true },
              {
                sender: handler,
                text: `Sample intake logged. Assigned to ${deptName} queue and waiting for its next replay step.`,
                fromCustomer: false
              }
            ]
      }

      setChatThreads(prev => [newChat, ...prev])
      setActiveChatId(newChat.id)

      setQueuedTasks(prev => [
        {
          id: `k-req-${stamp}`,
          column: 'q',
          title,
          roleName: handler,
          deptSlug: normalizedDept,
          canvasId,
          meta: 'Just now'
        },
        ...prev
      ])

      setNotifications(prev => [
        {
          id: `note-req-${stamp}`,
          deptSlug: normalizedDept,
          canvasId,
          kind: 'news',
          title: `New sample request: ${cleanCustomer}`,
          summary: cleanMessage,
          time: 'Just now'
        },
        ...prev
      ])

      appendAudit({
        actorName: cleanCustomer,
        actorKind: 'source',
        actorIcon: 'user',
        title: `Submitted request: ${title}`,
        deptSlug: normalizedDept,
        deptName,
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(
        emergencyPaused
          ? `Request queued for ${cleanCustomer} (AI drafting paused).`
          : `Sample request added for ${cleanCustomer}.`
      )
    },
    [appendAudit, dataset, emergencyPaused, showToast]
  )

  const addChatNote = useCallback(
    (chatId: string, text: string) => {
      const trimmed = text.trim()

      if (!trimmed) return

      const target = chatThreads.find(thread => thread.id === chatId)
      const deptSlug = target?.deptSlug ?? dataset.defaultDeptSlug

      setChatThreads(prev =>
        prev.map(thread =>
          thread.id === chatId
            ? {
                ...thread,
                messages: [...thread.messages, { sender: 'You, to the agent', text: trimmed, fromCustomer: false }]
              }
            : thread
        )
      )

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Added note on ${target?.customer ?? 'conversation'}`,
        deptSlug,
        deptName: deptDisplayName(dataset, deptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
    },
    [appendAudit, chatThreads, dataset]
  )

  const toggleChatTakeover = useCallback(
    (chatId: string) => {
      const target = chatThreads.find(thread => thread.id === chatId)
      const currentlyOwned = takeoverChatIds.has(chatId)
      const deptSlug = target?.deptSlug ?? dataset.defaultDeptSlug

      setTakeoverChatIds(prev => {
        const next = new Set(prev)

        if (currentlyOwned) {
          next.delete(chatId)
        } else {
          next.add(chatId)
        }

        return next
      })

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: currentlyOwned
          ? `Returned ${target?.customer ?? 'thread'} to agent`
          : `Took over ${target?.customer ?? 'thread'} personally`,
        deptSlug,
        deptName: deptDisplayName(dataset, deptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(
        currentlyOwned
          ? 'Returned to the sample agent.'
          : 'You are handling this conversation personally.'
      )
    },
    [appendAudit, chatThreads, dataset, showToast, takeoverChatIds]
  )

  const toggleAutomation = useCallback(
    (roleName: string) => {
      const role = findDatasetRole(dataset, roleName)
      const willPause = !pausedAutos.has(roleName)
      const deptSlug = role?.deptSlug ?? dataset.defaultDeptSlug

      setPausedAutos(prev => {
        const next = new Set(prev)

        if (willPause) {
          next.add(roleName)
        } else {
          next.delete(roleName)
        }

        return next
      })

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `${willPause ? 'Paused' : 'Resumed'} automation: ${roleName}`,
        deptSlug,
        deptName: role?.deptName ?? deptDisplayName(dataset, deptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
    },
    [appendAudit, dataset, pausedAutos]
  )

  const recordAutomationRun = useCallback(
    (roleName: string) => {
      const role = findDatasetRole(dataset, roleName)
      const deptSlug = role?.deptSlug ?? dataset.defaultDeptSlug

      setAutomationLastRun(prev => ({ ...prev, [roleName]: 'Just now' }))

      appendAudit({
        actorName: roleName,
        actorKind: 'automation',
        actorIcon: role?.icon ?? 'calculator',
        title: `Ran sample check: ${roleName}`,
        deptSlug,
        deptName: role?.deptName ?? deptDisplayName(dataset, deptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`Sample run finished for ${roleName}.`)
    },
    [appendAudit, dataset, showToast]
  )

  const connectIntegration = useCallback(
    (name: string) => {
      setConnectedIntegrations(prev => {
        const next = new Set(prev)

        next.add(name)

        return next
      })

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Connected sample integration: ${name}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`${name} connected in this sample only.`)
    },
    [appendAudit, dataset, showToast]
  )

  const disconnectIntegration = useCallback(
    (name: string) => {
      const target = dataset.integrations.find(item => item.id === name)

      if (!target || target.defaultConnected) {
        showToast('Core workspace integrations stay connected in this sample.')

        return
      }

      setConnectedIntegrations(prev => {
        if (!prev.has(name)) return prev
        const next = new Set(prev)

        next.delete(name)

        return next
      })

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Disconnected optional integration: ${name}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'k'
      })

      showToast(`${name} disconnected in this sample.`)
    },
    [appendAudit, dataset, showToast]
  )

  const savePromptNote = useCallback(
    (roleName: string, deptSlug: string, instructions: string) => {
      const cleanRole = roleName.trim()
      const cleanInstructions = instructions.trim()

      if (!cleanRole || !cleanInstructions) return

      setPromptNotes(prev => ({ ...prev, [cleanRole]: cleanInstructions }))
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'pen',
        title: `Saved sample prompt note for ${cleanRole}`,
        deptSlug: normalizeDatasetDeptSlug(dataset, deptSlug),
        deptName: deptDisplayName(dataset, normalizeDatasetDeptSlug(dataset, deptSlug)),
        resultLabel: 'Done',
        resultTone: 'g'
      })
      showToast(`Draft prompt note saved in this session for ${cleanRole}.`)
    },
    [appendAudit, dataset, showToast]
  )

  const inviteTeamMember = useCallback(
    (name: string, role: string, access: string) => {
      const cleanName = name.trim()

      if (!cleanName) return
      eventCounter.current += 1
      const safeAccess = sanitizeHelperAccess(access, dataset.copy.team.defaultHelperAccessFallback)

      const member: TeamMember = {
        id: `tm-${Date.now()}-${eventCounter.current}`,
        name: cleanName,
        role: role.trim() || dataset.copy.team.defaultHelperRole,
        summary: 'Sample invite sent (view-only)',
        access: safeAccess,
        lastSeen: 'Invited just now',
        group: 'guest',
        active: false,
        avatarColor: dataset.avatarColors[eventCounter.current % dataset.avatarColors.length] ?? dataset.canvasTheme.accent
      }

      setTeamMembers(prev => [...prev, member])

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Invited helper: ${cleanName} (${safeAccess})`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`Sample invite sent to ${cleanName}.`)
    },
    [appendAudit, dataset, showToast]
  )

  const updateTeamAccess = useCallback(
    (id: string, access: string) => {
      const target = teamMembers.find(member => member.id === id)

      if (!target || target.group === 'owner') {
        showToast('Approval access always stays locked to the owner.')

        return
      }

      const safeAccess = sanitizeHelperAccess(access, dataset.copy.team.defaultHelperAccessFallback)

      setTeamMembers(prev => prev.map(member => (member.id === id ? { ...member, access: safeAccess } : member)))

      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Updated access for ${target.name} to ${safeAccess}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`Access updated for ${target.name}.`)
    },
    [appendAudit, dataset, showToast, teamMembers]
  )

  const updateSettings = useCallback((partial: Partial<DashboardSettings>) => {
    setSettings(prev => ({ ...prev, ...partial }))
  }, [])

  const saveSettings = useCallback(() => {
    appendAudit({
      actorName: dataset.ownerDisplayName,
      actorKind: 'person',
      actorIcon: 'approve',
      title: `Saved sample settings for ${settings.companyName}`,
      deptSlug: dataset.defaultDeptSlug,
      deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
      resultLabel: 'Done',
      resultTone: 'g'
    })
    showToast('Settings saved in your browser for this sample.')
  }, [appendAudit, dataset, settings.companyName, showToast])

  const addOwnerRule = useCallback(
    (title: string, rule: string, category: string) => {
      const cleanTitle = title.trim()
      const cleanRule = rule.trim()

      if (!cleanTitle || !cleanRule) return

      eventCounter.current += 1
      const item: OwnerRuleItem = {
        id: `rule-${Date.now()}-${eventCounter.current}`,
        title: cleanTitle,
        rule: cleanRule,
        category: category.trim() || 'Policy'
      }

      setOwnerRules(prev => [item, ...prev])
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'shield',
        title: `Added owner rule: ${cleanTitle}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
      showToast('Owner rule saved to Brain Layer 1.')
    },
    [appendAudit, dataset, showToast]
  )

  const updateOwnerRule = useCallback(
    (id: string, rule: string) => {
      const clean = rule.trim()

      if (!clean) return

      const existing = ownerRules.find(item => item.id === id)

      if (!existing || existing.locked) {
        showToast('This safety rule stays locked.')

        return
      }

      setOwnerRules(prev => prev.map(item => (item.id === id ? { ...item, rule: clean } : item)))
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'shield',
        title: `Updated owner rule: ${existing.title}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
      showToast('Owner rule updated in Brain Layer 1.')
    },
    [appendAudit, dataset, ownerRules, showToast]
  )

  const removeOwnerRule = useCallback(
    (id: string) => {
      const existing = ownerRules.find(item => item.id === id)

      if (!existing || existing.locked) {
        showToast('Locked safety rules cannot be removed.')

        return
      }

      setOwnerRules(prev => prev.filter(item => item.id !== id))
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'shield',
        title: `Removed owner rule: ${existing.title}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'k'
      })
      showToast('Owner rule removed.')
    },
    [appendAudit, dataset, ownerRules, showToast]
  )

  const addLearnedMemory = useCallback(
    (text: string, scope: string) => {
      const clean = text.trim()

      if (!clean) return

      eventCounter.current += 1
      const item: MemoryFact = {
        id: `mem-${Date.now()}-${eventCounter.current}`,
        text: clean,
        scope: scope.trim() || 'Workspace',
        sourceRole: dataset.ownerDisplayName,
        savedAt: 'Just now',
        confidence: 'Pinned'
      }

      setLearnedMemories(prev => [item, ...prev])
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'book',
        title: `Pinned memory: ${clean.slice(0, 64)}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
      showToast('Saved to Brain Learned Memories.')
    },
    [appendAudit, dataset, showToast]
  )

  const removeLearnedMemory = useCallback(
    (id: string) => {
      const existing = learnedMemories.find(item => item.id === id)

      setLearnedMemories(prev => prev.filter(item => item.id !== id))

      if (existing) {
        appendAudit({
          actorName: dataset.ownerDisplayName,
          actorKind: 'person',
          actorIcon: 'book',
          title: `Forgot memory: ${existing.text.slice(0, 64)}`,
          deptSlug: dataset.defaultDeptSlug,
          deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
          resultLabel: 'Done',
          resultTone: 'k'
        })
      }

      showToast('Memory removed from Brain.')
    },
    [appendAudit, dataset, learnedMemories, showToast]
  )

  const approveProposedMemory = useCallback(
    (id: string) => {
      const target = proposedMemories.find(item => item.id === id)

      if (!target) return

      eventCounter.current += 1
      const promoted: MemoryFact = {
        id: `mem-${Date.now()}-${eventCounter.current}`,
        text: target.text,
        scope: target.scope,
        sourceRole: target.sourceRole,
        savedAt: 'Just now',
        confidence: 'Approved'
      }

      setProposedMemories(prev => prev.filter(item => item.id !== id))
      setLearnedMemories(prev => [promoted, ...prev])
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Promoted proposed memory: ${target.text.slice(0, 60)}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
      showToast('Proposed memory promoted to Brain.')
    },
    [appendAudit, dataset, proposedMemories, showToast]
  )

  const rejectProposedMemory = useCallback(
    (id: string) => {
      const target = proposedMemories.find(item => item.id === id)

      if (!target) return

      setProposedMemories(prev => prev.filter(item => item.id !== id))
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'shield',
        title: `Rejected proposed memory: ${target.text.slice(0, 60)}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Sent back',
        resultTone: 'k'
      })
      showToast('Proposed memory dismissed.')
    },
    [appendAudit, dataset, proposedMemories, showToast]
  )

  const toggleSchedule = useCallback(
    (id: string) => {
      const sched = dataset.brain.schedules.find(item => item.id === id)

      if (!sched) return

      const currentlyPaused = pausedSchedules.has(id)

      setPausedSchedules(prev => {
        const next = new Set(prev)

        if (next.has(id)) next.delete(id)
        else next.add(id)

        return next
      })
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'schedule',
        title: `${currentlyPaused ? 'Resumed' : 'Paused'} schedule: ${sched.name}`,
        deptSlug: sched.deptSlug,
        deptName: deptDisplayName(dataset, sched.deptSlug),
        resultLabel: 'Done',
        resultTone: currentlyPaused ? 'g' : 'k'
      })
      showToast(`${sched.name} ${currentlyPaused ? 'resumed' : 'paused'}.`)
    },
    [appendAudit, dataset, pausedSchedules, showToast]
  )

  const runScheduleNow = useCallback(
    (id: string) => {
      const sched = dataset.brain.schedules.find(item => item.id === id)

      if (!sched) return

      setScheduleLastRun(prev => ({ ...prev, [id]: 'Just now' }))
      appendAudit({
        actorName: sched.name,
        actorKind: 'automation',
        actorIcon: 'schedule',
        title: `Sample schedule ran: ${sched.name}`,
        deptSlug: sched.deptSlug,
        deptName: deptDisplayName(dataset, sched.deptSlug),
        resultLabel: 'Done',
        resultTone: 'g'
      })
      showToast(`${sched.name} ran in sample mode.`)
    },
    [appendAudit, dataset, showToast]
  )

  const toggleEmergencyPause = useCallback(() => {
    const nextState = !emergencyPaused

    setEmergencyPaused(nextState)
    appendAudit({
      actorName: dataset.ownerDisplayName,
      actorKind: 'person',
      actorIcon: 'shield',
      title: nextState ? 'Activated Emergency Pause on all AI agents' : 'Resumed AI agents from Emergency Pause',
      deptSlug: dataset.defaultDeptSlug,
      deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
      resultLabel: nextState ? 'To owner' : 'Done',
      resultTone: nextState ? 'w' : 'g'
    })
    showToast(
      nextState
        ? 'Emergency Pause active: AI agents paused, safety checks online.'
        : 'AI agents resumed.'
    )
  }, [appendAudit, dataset, emergencyPaused, showToast])

  const toggleGovernanceSwitch = useCallback(
    (id: string) => {
      const sw = dataset.brain.governanceSwitches.find(item => item.id === id)

      if (!sw) return

      if (sw.locked) {
        showToast('This safety guardrail stays locked on.')

        return
      }

      const nextOn = !governanceState[id]

      setGovernanceState(prev => ({ ...prev, [id]: nextOn }))
      appendAudit({
        actorName: dataset.ownerDisplayName,
        actorKind: 'person',
        actorIcon: 'shield',
        title: `${nextOn ? 'Enabled' : 'Disabled'} governance switch: ${sw.label}`,
        deptSlug: dataset.defaultDeptSlug,
        deptName: deptDisplayName(dataset, dataset.defaultDeptSlug),
        resultLabel: 'Done',
        resultTone: nextOn ? 'g' : 'k'
      })
      showToast(`${sw.label} turned ${nextOn ? 'on' : 'off'}.`)
    },
    [appendAudit, dataset, governanceState, showToast]
  )

  const resetDemo = useCallback(() => {
    skipNextSaveRef.current = true
    setApprovedIds(new Set(dataset.initialApprovedIds))
    setReadNoteIds(new Set())
    setNotifications(dataset.initialNotifications)
    setQueuedTasks(dataset.initialKanbanTasks)
    setChatThreads(dataset.initialChatThreads)
    setActiveChatId(dataset.initialChatThreads[0]?.id ?? dataset.defaultChatId)
    setTakeoverChatIds(new Set())
    setPausedAutos(new Set())
    setAutomationLastRun(defaultAutomationLastRun())
    setOwnerRules(dataset.brain.ownerRules)
    setLearnedMemories(dataset.brain.learnedMemories)
    setProposedMemories(dataset.brain.proposedMemories)
    setPausedSchedules(new Set(dataset.brain.schedules.filter(s => !s.activeByDefault).map(s => s.id)))
    setScheduleLastRun(Object.fromEntries(dataset.brain.schedules.map(s => [s.id, s.lastRun])))
    setEmergencyPaused(false)
    setGovernanceState(Object.fromEntries(dataset.brain.governanceSwitches.map(sw => [sw.id, sw.defaultOn])))
    setPromptNotes({})
    setConnectedIntegrations(defaultConnectedIds())
    setTeamMembers(dataset.initialTeamMembers)
    setSettings(dataset.initialSettings)
    setSessionAuditEvents([])

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(dataset.storageKey)
      } catch {
        // Ignore storage errors.
      }
    }

    showToast('Sample demo reset to its starting state.')
  }, [dataset, defaultAutomationLastRun, defaultConnectedIds, showToast])

  const pendingApprovalCount = useMemo(() => {
    return dataset.approvalTaskIds.filter(id => !approvedIds.has(id)).length
  }, [approvedIds, dataset.approvalTaskIds])

  const unreadCount = useMemo(() => {
    return notifications.filter(note => {
      if (note.kind === 'you' && note.approvalId) {
        return !approvedIds.has(note.approvalId)
      }

      return !readNoteIds.has(note.id)
    }).length
  }, [approvedIds, notifications, readNoteIds])

  const pendingProposedCount = proposedMemories.length

  const value = useMemo<DashboardStoreValue>(
    () => ({
      view,
      flowDepartment,
      activeTaskId,
      taskStartMode,
      approvedIds,
      readNoteIds,
      notifications,
      queuedTasks,
      chatThreads,
      activeChatId,
      takeoverChatIds,
      pausedAutos,
      automationLastRun,
      connectedIntegrations,
      teamMembers,
      settings,
      sessionAuditEvents,
      toast,
      unreadCount,
      pendingApprovalCount,
      ownerRules,
      learnedMemories,
      proposedMemories,
      pendingProposedCount,
      pausedSchedules,
      scheduleLastRun,
      emergencyPaused,
      governanceState,
      goView,
      openSwarm,
      openTaskCanvas,
      openChat,
      approveTask,
      isApproved,
      markNoteRead,
      markAllNotesRead,
      addQueuedTask,
      submitNewRequest,
      addChatNote,
      toggleChatTakeover,
      toggleAutomation,
      recordAutomationRun,
      connectIntegration,
      disconnectIntegration,
      promptNotes,
      savePromptNote,
      inviteTeamMember,
      updateTeamAccess,
      updateSettings,
      saveSettings,
      addOwnerRule,
      updateOwnerRule,
      removeOwnerRule,
      addLearnedMemory,
      removeLearnedMemory,
      approveProposedMemory,
      rejectProposedMemory,
      toggleSchedule,
      runScheduleNow,
      toggleEmergencyPause,
      toggleGovernanceSwitch,
      resetDemo,
      showToast,
      clearToast
    }),
    [
      view,
      flowDepartment,
      activeTaskId,
      taskStartMode,
      approvedIds,
      readNoteIds,
      notifications,
      queuedTasks,
      chatThreads,
      activeChatId,
      takeoverChatIds,
      pausedAutos,
      automationLastRun,
      connectedIntegrations,
      teamMembers,
      settings,
      sessionAuditEvents,
      toast,
      unreadCount,
      pendingApprovalCount,
      ownerRules,
      learnedMemories,
      proposedMemories,
      pendingProposedCount,
      pausedSchedules,
      scheduleLastRun,
      emergencyPaused,
      governanceState,
      goView,
      openSwarm,
      openTaskCanvas,
      openChat,
      approveTask,
      isApproved,
      markNoteRead,
      markAllNotesRead,
      addQueuedTask,
      submitNewRequest,
      addChatNote,
      toggleChatTakeover,
      toggleAutomation,
      recordAutomationRun,
      connectIntegration,
      disconnectIntegration,
      promptNotes,
      savePromptNote,
      inviteTeamMember,
      updateTeamAccess,
      updateSettings,
      saveSettings,
      addOwnerRule,
      updateOwnerRule,
      removeOwnerRule,
      addLearnedMemory,
      removeLearnedMemory,
      approveProposedMemory,
      rejectProposedMemory,
      toggleSchedule,
      runScheduleNow,
      toggleEmergencyPause,
      toggleGovernanceSwitch,
      resetDemo,
      showToast,
      clearToast
    ]
  )

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>
}

export function useDashboard(): DashboardStoreValue {
  const ctx = useContext(DashboardContext)

  if (!ctx) {
    throw new Error('useDashboard must be used within a DashboardProvider')
  }

  return ctx
}
