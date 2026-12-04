import type { MissionControlEvent, MissionControlOverview, MissionControlTask } from './types'

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as RawRecord) : undefined
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function iso(value: unknown): string | undefined {
  if (typeof value === 'number') {
    const date = new Date(value * 1000)

    return Number.isFinite(date.getTime()) ? date.toISOString() : undefined
  }

  if (typeof value === 'string' && value) {
    const time = Date.parse(value)

    return Number.isNaN(time) ? undefined : new Date(time).toISOString()
  }

  return undefined
}

function sanitizeTask(value: unknown, laneStatus: string): MissionControlTask | undefined {
  const row = asRecord(value)

  if (!row) return undefined
  const id = asString(row.id)
  const title = asString(row.title)

  if (!id || !/^t_[a-zA-Z0-9_-]{1,64}$/.test(id) || !title) return undefined

  const status = asString(row.status)

  if (!status || status !== laneStatus) return undefined
  const parents = ids(row.parents)
  const blockKind = asString(row.block_kind)

  const blocker =
    blockKind && ['dependency', 'needs_input', 'capability', 'transient'].includes(blockKind)
      ? blockKind
      : status === 'blocked'
        ? 'blocked'
        : undefined

  const reviewRequested = status === 'review'

  return {
    id,
    title,
    ...(asString(row.body) ? { body: asString(row.body) } : {}),
    status,
    ...(asString(row.assignee) ? { assignee: asString(row.assignee) } : {}),
    ...(typeof row.priority === 'number' ? { priority: row.priority } : {}),
    ...(iso(row.created_at) ? { createdAt: iso(row.created_at) } : {}),
    ...(iso(row.updated_at) ? { updatedAt: iso(row.updated_at) } : {}),
    parents,
    children: ids(row.children),
    blockers: blocker ? [blocker] : [],
    reviewRequested
  }
}

export function normalizeBoard(body: unknown): { tasks: MissionControlTask[]; partial: boolean; assignees: string[] } {
  const root = asRecord(body)

  if (!root || !Array.isArray(root.columns) || root.columns.length === 0) {
    throw new Error('Hermes returned an unexpected board shape')
  }

  const columns = root.columns
  const tasks: MissionControlTask[] = []
  const seenTaskIds = new Set<string>()
  const seenStatuses = new Set<string>()
  let partial = false

  const allowedStatuses = new Set([
    'triage',
    'todo',
    'scheduled',
    'ready',
    'running',
    'blocked',
    'review',
    'done',
    'archived'
  ])

  for (const columnValue of columns) {
    const column = asRecord(columnValue)
    const laneStatus = asString(column?.name)

    if (
      !laneStatus ||
      !allowedStatuses.has(laneStatus) ||
      !Array.isArray(column?.tasks) ||
      seenStatuses.has(laneStatus)
    ) {
      partial = true
      continue
    }

    seenStatuses.add(laneStatus)

    for (const value of column.tasks) {
      const task = sanitizeTask(value, laneStatus)

      if (!task || seenTaskIds.has(task.id)) {
        partial = true
        continue
      }

      seenTaskIds.add(task.id)
      tasks.push(task)
    }
  }

  if (!seenStatuses.size) throw new Error('Hermes returned no readable board columns')

  return { tasks, partial, assignees: ids(root.assignees) }
}

const EVENT_SUMMARIES: Record<string, string> = {
  created: 'Task created',
  promoted: 'Task promoted',
  claimed: 'Work started',
  completed: 'Task completed',
  blocked: 'Task blocked',
  unblocked: 'Task unblocked',
  review_requested: 'Review requested',
  changes_requested: 'Changes requested',
  comment: 'Task comment added',
  commented: 'Task comment added'
}

export function normalizeTaskDetail(
  body: unknown,
  expectedTaskId: string,
  knownTaskIds: ReadonlySet<string>
):
  | {
      parents: string[]
      children: string[]
      events: MissionControlEvent[]
      historyAvailable: boolean
      updatedAt?: string
    }
  | undefined {
  const root = asRecord(body)
  const task = asRecord(root?.task)

  if (!root || !task || task.id !== expectedTaskId || !knownTaskIds.has(expectedTaskId)) return undefined

  const links = asRecord(root.links)

  const relatedIds = (value: unknown) =>
    ids(value)
      .filter(id => /^t_[a-zA-Z0-9_-]{1,64}$/.test(id) && knownTaskIds.has(id))
      .slice(0, 100)

  const parents = relatedIds(links?.parents)
  const children = relatedIds(links?.children)
  const rawEvents = Array.isArray(root.events) ? root.events : []
  const events: MissionControlEvent[] = []

  for (const rawEvent of rawEvents) {
    const event = asRecord(rawEvent)

    if (!event || String(event.task_id ?? '') !== expectedTaskId) continue
    const kind = asString(event.kind)
    const at = iso(event.created_at)
    const id = typeof event.id === 'number' || typeof event.id === 'string' ? String(event.id) : undefined

    if (!id || !/^\d{1,20}$/.test(id) || !kind || !/^[a-z][a-z0-9_]{0,63}$/.test(kind) || !at) continue
    events.push({
      id: `${expectedTaskId}:${id}`,
      taskId: expectedTaskId,
      kind,
      at,
      summary: EVENT_SUMMARIES[kind] ?? 'Task activity'
    })
  }

  events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))

  return {
    parents,
    children,
    events: events.slice(0, 8),
    historyAvailable: Array.isArray(root.events),
    ...(events[0] ? { updatedAt: events[0].at } : {})
  }
}

async function readJson(response: Response, limit: number): Promise<unknown> {
  if (!response.ok || !response.body) throw new Error(`Hermes returned HTTP ${response.status}`)

  if (Number(response.headers.get('content-length') ?? 0) > limit) {
    await response.body.cancel().catch(() => {})
    throw new Error('Hermes response exceeded its size limit')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let length = 0
  let text = ''

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) return JSON.parse(text + decoder.decode())
      length += value.byteLength
      if (length > limit) throw new Error('Hermes response exceeded its size limit')
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function readTaskDetail(options: {
  base: URL
  boardSlug: string
  taskId: string
  token: string
  knownTaskIds: ReadonlySet<string>
}): Promise<{ taskId: string; detail?: ReturnType<typeof normalizeTaskDetail> }> {
  const basePath = options.base.pathname.replace(/\/$/, '')

  const target = new URL(
    `${basePath}/api/plugins/kanban/tasks/${encodeURIComponent(options.taskId)}`,
    options.base.origin
  )

  target.searchParams.set('board', options.boardSlug)

  const response = await fetch(target, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${options.token}`,
      'X-Hermes-Session-Token': options.token
    },
    cache: 'no-store',
    redirect: 'manual',
    signal: AbortSignal.timeout(2_500)
  })

  const payload = await readJson(response, 256_000)

  return {
    taskId: options.taskId,
    detail: normalizeTaskDetail(payload, options.taskId, options.knownTaskIds)
  }
}

export async function readHermesOverview(options: {
  baseUrl: string
  boardSlug: string
  boardName: string
  token: string
}): Promise<MissionControlOverview> {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(options.boardSlug) || options.boardSlug === 'default') {
    throw new Error('A dedicated Hermes board slug is required')
  }

  const base = new URL(options.baseUrl)

  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('Unsupported Hermes URL')
  }

  const basePath = base.pathname.replace(/\/$/, '')
  const target = new URL(`${basePath}/api/plugins/kanban/board`, base.origin)

  target.searchParams.set('board', options.boardSlug)

  const response = await fetch(target, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${options.token}`,
      'X-Hermes-Session-Token': options.token
    },
    cache: 'no-store',
    redirect: 'manual',
    signal: AbortSignal.timeout(5_000)
  })

  const payload = await readJson(response, 2_000_000)

  const { tasks, partial, assignees } = normalizeBoard(payload)
  const knownTaskIds = new Set(tasks.map(task => task.id))

  const detailCandidates = [...tasks]
    .sort((a, b) => {
      const active =
        Number(['running', 'review', 'blocked', 'ready'].includes(b.status)) -
        Number(['running', 'review', 'blocked', 'ready'].includes(a.status))

      return (
        active ||
        (Date.parse(b.updatedAt ?? b.createdAt ?? '') || 0) - (Date.parse(a.updatedAt ?? a.createdAt ?? '') || 0)
      )
    })
    .filter(task => /^t_[a-zA-Z0-9_-]{1,64}$/.test(task.id))
    .slice(0, 6)

  const detailResults = await Promise.all(
    detailCandidates.map(task =>
      readTaskDetail({
        base,
        boardSlug: options.boardSlug,
        taskId: task.id,
        token: options.token,
        knownTaskIds
      }).catch((): Awaited<ReturnType<typeof readTaskDetail>> => ({ taskId: task.id }))
    )
  )

  const detailByTask = new Map<string, NonNullable<(typeof detailResults)[number]['detail']>>()

  for (const result of detailResults) {
    if (result.detail) detailByTask.set(result.taskId, result.detail)
  }

  for (const task of tasks) {
    const detail = detailByTask.get(task.id)

    if (!detail) {
      task.parents = task.parents.filter(id => knownTaskIds.has(id))
      task.children = task.children.filter(id => knownTaskIds.has(id))
      continue
    }

    task.parents = detail.parents
    task.children = detail.children
    if (detail.updatedAt && (!task.updatedAt || detail.updatedAt > task.updatedAt)) task.updatedAt = detail.updatedAt
  }

  const fetchedAt = new Date().toISOString()
  const histories = detailResults.filter(({ detail }) => detail?.historyAvailable).length

  const events = detailResults
    .flatMap(result => result.detail?.events ?? [])
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 30)

  return {
    status: 'connected',
    source: 'hermes',
    board: { slug: options.boardSlug, name: options.boardName },
    fetchedAt,
    stale: false,
    tasks,
    events,
    telemetry: {
      board: 'live',
      boardCoverage: partial ? 'partial' : 'complete',
      taskHistory: histories === detailCandidates.length ? 'available' : histories ? 'partial' : 'unavailable',
      runStream: 'unavailable',
      agents: [
        'nash',
        'miku',
        'sales-revenue-ops',
        'delivery-client-ops',
        'finance-back-office',
        'marketing',
        'qa',
        'engineering-data',
        'client-success',
        'operations'
      ].map(profile => {
        const assigned = tasks.filter(task => task.assignee === profile)
        const runningTaskIds = assigned.filter(task => task.status === 'running').map(task => task.id)

        const lastTaskActivityAt = assigned
          .flatMap(task => task.updatedAt ?? task.createdAt ?? [])
          .sort()
          .at(-1)

        return {
          profile,
          status: runningTaskIds.length
            ? 'working'
            : partial || (!assigned.length && !assignees.includes(profile))
              ? 'unknown'
              : 'idle',
          runningTaskIds,
          lastTaskActivityAt
        }
      }),
      detailCoverage: { requested: detailCandidates.length, received: histories }
    },
    message: partial ? 'Hermes connected. Some Kanban records could not be read.' : 'Hermes Kanban is connected.'
  }
}
