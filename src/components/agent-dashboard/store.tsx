'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import {
  ALL_VIEWS,
  APPROVAL_TASK_IDS,
  AUTOMATION_META,
  INITIAL_APPROVED_IDS,
  INITIAL_CHAT_THREADS,
  INITIAL_KANBAN_TASKS,
  INITIAL_NOTIFICATIONS,
  INITIAL_SETTINGS,
  INITIAL_TEAM_MEMBERS,
  INTEGRATIONS,
  STAGE1_RUNS,
  TASK_RUNS,
  findRole,
  getTaskById,
  resolveTaskId
} from './data'
import type {
  AuditRow,
  ChatThread,
  DashboardSettings,
  DashboardStoreValue,
  DashboardView,
  KanbanTask,
  NewRequestInput,
  NotificationItem,
  TaskStartMode,
  TeamMember
} from './types'

const STORAGE_KEY = 'bfs-demo-v2'

const DEPT_DEFAULT_HANDLER: Record<string, string> = {
  sales: 'Lead',
  operations: 'Crew notes',
  finance: 'Deposit invoice',
  marketing: 'Content writer',
  'customer-care': 'Support replies'
}

function deptDisplayName(slug: string): string {
  return STAGE1_RUNS.find(run => run.slug === slug)?.department ?? 'Sales'
}

function normalizeDeptSlug(slug: string): string {
  if (slug === 'care') return 'customer-care'

  return STAGE1_RUNS.some(run => run.slug === slug) ? slug : 'sales'
}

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

function parseHash(rawHash: string): ParsedHash | null {
  const hash = rawHash.replace(/^#/, '').trim()

  if (!hash) return null

  if (hash.startsWith('task:')) {
    const parts = hash.slice(5).split(':')
    const taskId = parts[0]
    const mode = isValidMode(parts[1]) ? parts[1] : 'play'

    if (getTaskById(taskId)) return { kind: 'task', taskId, mode }

    return null
  }

  if (STAGE1_RUNS.some(run => run.slug === hash)) {
    return { kind: 'swarm', deptSlug: hash }
  }

  if (isValidView(hash)) {
    return { kind: 'view', view: hash }
  }

  return null
}

function writeHash(hash: string) {
  if (typeof window === 'undefined') return
  const next = `#${hash}`

  if (window.location.hash !== next) {
    window.history.replaceState(null, '', next)
  }
}

function formatNowTime(): string {
  const now = new Date()
  const hours = now.getHours()
  const mins = String(now.getMinutes()).padStart(2, '0')

  return `${hours}:${mins}`
}

function defaultAutomationLastRun(): Record<string, string> {
  return Object.fromEntries(Object.entries(AUTOMATION_META).map(([name, meta]) => [name, meta.lastRun]))
}

function sanitizeHelperAccess(access: string): string {
  if (/full access|approve/i.test(access)) return 'View Sales and Operations'

  return access.trim() || 'View Sales only'
}

const AVATAR_COLORS = ['#d0ee7e', '#f7c3ab', '#f3dc9b', '#cfd9b0', '#dcd9d0']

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
}

function readPersisted(): PersistedState | null {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)

    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown

    if (typeof parsed !== 'object' || parsed === null) return null

    return parsed as PersistedState
  } catch {
    return null
  }
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<DashboardView>('home')
  const [flowDepartment, setFlowDepartment] = useState<string>('sales')
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const [taskStartMode, setTaskStartMode] = useState<TaskStartMode>('play')

  const [approvedIds, setApprovedIds] = useState<Set<string>>(() => new Set(INITIAL_APPROVED_IDS))
  const [readNoteIds, setReadNoteIds] = useState<Set<string>>(() => new Set())
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => INITIAL_NOTIFICATIONS)
  const [queuedTasks, setQueuedTasks] = useState<KanbanTask[]>(() => INITIAL_KANBAN_TASKS)
  const [chatThreads, setChatThreads] = useState<ChatThread[]>(() => INITIAL_CHAT_THREADS)
  const [activeChatId, setActiveChatId] = useState<string>(INITIAL_CHAT_THREADS[0]?.id ?? 'dana-sales')
  const [takeoverChatIds, setTakeoverChatIds] = useState<Set<string>>(() => new Set())
  const [pausedAutos, setPausedAutos] = useState<Set<string>>(() => new Set())
  const [automationLastRun, setAutomationLastRun] = useState<Record<string, string>>(() => defaultAutomationLastRun())

  const [connectedIntegrations, setConnectedIntegrations] = useState<Set<string>>(
    () => new Set(INTEGRATIONS.filter(item => item.defaultConnected).map(item => item.id))
  )

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => INITIAL_TEAM_MEMBERS)
  const [settings, setSettings] = useState<DashboardSettings>(() => INITIAL_SETTINGS)
  const [sessionAuditEvents, setSessionAuditEvents] = useState<AuditRow[]>([])
  const [toast, setToast] = useState<string | null>(null)

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const eventCounter = useRef(0)
  const hydratedRef = useRef(false)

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

  const appendAudit = useCallback(
    (event: Omit<AuditRow, 'id' | 'time'>) => {
      eventCounter.current += 1

      const entry: AuditRow = {
        ...event,
        id: `session-${Date.now()}-${eventCounter.current}`,
        time: formatNowTime()
      }

      setSessionAuditEvents(prev => [entry, ...prev].slice(0, 60))
    },
    []
  )

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])

  const applyParsedHash = useCallback((parsed: ParsedHash) => {
    if (parsed.kind === 'task') {
      const task = getTaskById(parsed.taskId)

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
  }, [])

  // Hydrate persisted sample state and sync URL hash after first paint (SSR-safe).
  useEffect(() => {
    const hydrate = () => {
      const saved = readPersisted()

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
          setSettings({ ...INITIAL_SETTINGS, ...saved.settings })
        }

        if (Array.isArray(saved.sessionAuditEvents)) {
          setSessionAuditEvents(saved.sessionAuditEvents)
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
  }, [applyParsedHash])

  useEffect(() => {
    if (!hydratedRef.current || typeof window === 'undefined') return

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
      sessionAuditEvents
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Ignore storage quota or private-mode failures.
    }
  }, [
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
    sessionAuditEvents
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

  const openSwarm = useCallback((deptSlug: string) => {
    const valid = STAGE1_RUNS.some(run => run.slug === deptSlug) ? deptSlug : STAGE1_RUNS[0]?.slug ?? 'sales'

    setFlowDepartment(valid)
    setActiveTaskId(null)
    setView('flows')
    writeHash(valid)

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [])

  const openTaskCanvas = useCallback((taskId: string, mode: TaskStartMode = 'play') => {
    const resolved = resolveTaskId(taskId)
    const task = getTaskById(resolved) ?? TASK_RUNS[0]

    setFlowDepartment(task.deptSlug)
    setActiveTaskId(task.id)
    setTaskStartMode(mode)
    setView('flows')
    writeHash(`task:${task.id}`)

    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [])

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
      const resolved = resolveTaskId(taskIdOrDeptSlug)
      const task = getTaskById(resolved)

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
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Approved: ${task?.title ?? resolved}`,
        deptSlug: task?.deptSlug ?? 'sales',
        deptName: deptDisplayName(task?.deptSlug ?? 'sales'),
        resultLabel: 'Done',
        resultTone: 'g'
      })
    },
    [appendAudit]
  )

  const isApproved = useCallback(
    (taskIdOrDeptSlug: string) => {
      const resolved = resolveTaskId(taskIdOrDeptSlug)

      return approvedIds.has(resolved)
    },
    [approvedIds]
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
      const normalizedDept = normalizeDeptSlug(deptSlug)
      const canvasId = resolveTaskId(normalizedDept)
      const deptName = deptDisplayName(normalizedDept)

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
        actorName: 'You',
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
    [appendAudit, showToast]
  )

  const submitNewRequest = useCallback(
    ({ customer, deptSlug, message }: NewRequestInput) => {
      const cleanCustomer = customer.trim()
      const cleanMessage = message.trim()

      if (!cleanCustomer || !cleanMessage) return

      eventCounter.current += 1
      const stamp = `${Date.now()}-${eventCounter.current}`
      const normalizedDept = normalizeDeptSlug(deptSlug)
      const deptName = deptDisplayName(normalizedDept)
      const canvasId = resolveTaskId(normalizedDept)
      const handler = DEPT_DEFAULT_HANDLER[normalizedDept] ?? 'Lead'
      const avatarColor = AVATAR_COLORS[eventCounter.current % AVATAR_COLORS.length]
      const title = `${deptName} request: ${cleanCustomer}`

      const newChat: ChatThread = {
        id: `chat-${stamp}`,
        customer: cleanCustomer,
        preview: cleanMessage,
        time: 'Just now',
        statusLabel: 'Queued',
        statusTone: 'k',
        deptSlug: normalizedDept,
        canvasId,
        channel: 'Sample form',
        handledBy: handler,
        avatarColor,
        messages: [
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

      showToast(`Sample request added for ${cleanCustomer}.`)
    },
    [appendAudit, showToast]
  )

  const addChatNote = useCallback(
    (chatId: string, text: string) => {
      const trimmed = text.trim()

      if (!trimmed) return

      const target = chatThreads.find(thread => thread.id === chatId)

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
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Added note on ${target?.customer ?? 'conversation'}`,
        deptSlug: target?.deptSlug ?? 'sales',
        deptName: deptDisplayName(target?.deptSlug ?? 'sales'),
        resultLabel: 'Done',
        resultTone: 'g'
      })
    },
    [appendAudit, chatThreads]
  )

  const toggleChatTakeover = useCallback(
    (chatId: string) => {
      const target = chatThreads.find(thread => thread.id === chatId)
      const currentlyOwned = takeoverChatIds.has(chatId)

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
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: currentlyOwned
          ? `Returned ${target?.customer ?? 'thread'} to agent`
          : `Took over ${target?.customer ?? 'thread'} personally`,
        deptSlug: target?.deptSlug ?? 'sales',
        deptName: deptDisplayName(target?.deptSlug ?? 'sales'),
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(
        currentlyOwned
          ? 'Returned to the sample agent.'
          : 'You are handling this conversation personally.'
      )
    },
    [appendAudit, chatThreads, showToast, takeoverChatIds]
  )

  const toggleAutomation = useCallback(
    (roleName: string) => {
      const role = findRole(roleName)
      const willPause = !pausedAutos.has(roleName)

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
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: `${willPause ? 'Paused' : 'Resumed'} automation: ${roleName}`,
        deptSlug: role?.deptSlug ?? 'sales',
        deptName: role?.deptName ?? 'Sales',
        resultLabel: 'Done',
        resultTone: 'g'
      })
    },
    [appendAudit, pausedAutos]
  )

  const recordAutomationRun = useCallback(
    (roleName: string) => {
      const role = findRole(roleName)

      setAutomationLastRun(prev => ({ ...prev, [roleName]: 'Just now' }))

      appendAudit({
        actorName: roleName,
        actorKind: 'automation',
        actorIcon: role?.icon ?? 'calculator',
        title: `Ran sample check: ${roleName}`,
        deptSlug: role?.deptSlug ?? 'sales',
        deptName: role?.deptName ?? 'Sales',
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`Sample run finished for ${roleName}.`)
    },
    [appendAudit, showToast]
  )

  const connectIntegration = useCallback(
    (name: string) => {
      setConnectedIntegrations(prev => {
        const next = new Set(prev)

        next.add(name)

        return next
      })

      appendAudit({
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Connected sample integration: ${name}`,
        deptSlug: 'sales',
        deptName: 'Sales',
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`${name} connected in this sample only.`)
    },
    [appendAudit, showToast]
  )

  const inviteTeamMember = useCallback(
    (name: string, role: string, access: string) => {
      const cleanName = name.trim()

      if (!cleanName) return
      eventCounter.current += 1
      const safeAccess = sanitizeHelperAccess(access)

      const member: TeamMember = {
        id: `tm-${Date.now()}-${eventCounter.current}`,
        name: cleanName,
        role: role.trim() || 'Outside help',
        summary: 'Sample invite sent (view-only)',
        access: safeAccess,
        lastSeen: 'Invited just now',
        group: 'guest',
        active: false,
        avatarColor: AVATAR_COLORS[eventCounter.current % AVATAR_COLORS.length]
      }

      setTeamMembers(prev => [...prev, member])

      appendAudit({
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Invited helper: ${cleanName} (${safeAccess})`,
        deptSlug: 'sales',
        deptName: 'Sales',
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`Sample invite sent to ${cleanName}.`)
    },
    [appendAudit, showToast]
  )

  const updateTeamAccess = useCallback(
    (id: string, access: string) => {
      const target = teamMembers.find(member => member.id === id)

      if (!target || target.group === 'owner') {
        showToast('Approval access always stays locked to the owner.')

        return
      }

      const safeAccess = sanitizeHelperAccess(access)

      setTeamMembers(prev => prev.map(member => (member.id === id ? { ...member, access: safeAccess } : member)))

      appendAudit({
        actorName: 'You',
        actorKind: 'person',
        actorIcon: 'approve',
        title: `Updated access for ${target.name} to ${safeAccess}`,
        deptSlug: 'sales',
        deptName: 'Sales',
        resultLabel: 'Done',
        resultTone: 'g'
      })

      showToast(`Access updated for ${target.name}.`)
    },
    [appendAudit, showToast, teamMembers]
  )

  const updateSettings = useCallback((partial: Partial<DashboardSettings>) => {
    setSettings(prev => ({ ...prev, ...partial }))
  }, [])

  const saveSettings = useCallback(() => {
    appendAudit({
      actorName: 'You',
      actorKind: 'person',
      actorIcon: 'approve',
      title: `Saved sample settings for ${settings.companyName}`,
      deptSlug: 'sales',
      deptName: 'Sales',
      resultLabel: 'Done',
      resultTone: 'g'
    })
    showToast('Settings saved in your browser for this sample.')
  }, [appendAudit, settings.companyName, showToast])

  const resetDemo = useCallback(() => {
    setApprovedIds(new Set(INITIAL_APPROVED_IDS))
    setReadNoteIds(new Set())
    setNotifications(INITIAL_NOTIFICATIONS)
    setQueuedTasks(INITIAL_KANBAN_TASKS)
    setChatThreads(INITIAL_CHAT_THREADS)
    setActiveChatId(INITIAL_CHAT_THREADS[0]?.id ?? 'dana-sales')
    setTakeoverChatIds(new Set())
    setPausedAutos(new Set())
    setAutomationLastRun(defaultAutomationLastRun())
    setConnectedIntegrations(new Set(INTEGRATIONS.filter(item => item.defaultConnected).map(item => item.id)))
    setTeamMembers(INITIAL_TEAM_MEMBERS)
    setSettings(INITIAL_SETTINGS)
    setSessionAuditEvents([])

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem(STORAGE_KEY)
      } catch {
        // Ignore storage errors.
      }
    }

    showToast('Sample demo reset to its starting state.')
  }, [showToast])

  const pendingApprovalCount = useMemo(() => {
    return APPROVAL_TASK_IDS.filter(id => !approvedIds.has(id)).length
  }, [approvedIds])

  const unreadCount = useMemo(() => {
    return notifications.filter(note => {
      if (note.kind === 'you' && note.approvalId) {
        return !approvedIds.has(note.approvalId)
      }

      return !readNoteIds.has(note.id)
    }).length
  }, [approvedIds, notifications, readNoteIds])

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
      inviteTeamMember,
      updateTeamAccess,
      updateSettings,
      saveSettings,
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
      inviteTeamMember,
      updateTeamAccess,
      updateSettings,
      saveSettings,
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
