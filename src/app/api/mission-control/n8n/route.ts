import { webhookPathsFromWorkflows } from '@/lib/mission-control/actions'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { scrubText } from '@/lib/security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CACHE_MS = 60_000
const TIMEOUT_MS = 5_000

export type SanitizedN8nWorkflow = {
  id: string
  name: string
  active: boolean
  updatedAt: string | null
  webhookPaths: string[]
}

export type SanitizedN8nExecution = {
  id: string
  workflowId: string | null
  status: string
  startedAt: string | null
  stoppedAt: string | null
  error: string | null
}

type N8nSnapshotPayload = {
  configured: true
  available: boolean
  workflows: SanitizedN8nWorkflow[]
  executions: SanitizedN8nExecution[]
}

let cache: { at: number; payload: N8nSnapshotPayload } | null = null

function extractErrorSummary(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>

  const directError = record.error
  const data = record.data && typeof record.data === 'object' ? (record.data as Record<string, unknown>) : null

  const resultData =
    data?.resultData && typeof data.resultData === 'object' ? (data.resultData as Record<string, unknown>) : null

  const nestedError = resultData?.error

  const message =
    (typeof directError === 'string' && directError) ||
    (directError && typeof directError === 'object' && typeof (directError as Record<string, unknown>).message === 'string'
      ? String((directError as Record<string, unknown>).message)
      : '') ||
    (typeof nestedError === 'string' && nestedError) ||
    (nestedError && typeof nestedError === 'object' && typeof (nestedError as Record<string, unknown>).message === 'string'
      ? String((nestedError as Record<string, unknown>).message)
      : '')

  const trimmed = message.trim()

  return trimmed ? scrubText(trimmed, 240) : null
}

function sanitizeWorkflow(item: unknown): SanitizedN8nWorkflow | null {
  if (!item || typeof item !== 'object') return null
  const wf = item as Record<string, unknown>
  const id = typeof wf.id === 'string' || typeof wf.id === 'number' ? String(wf.id) : ''

  if (!id) return null

  return {
    id,
    name: typeof wf.name === 'string' ? scrubText(wf.name, 160) : 'Untitled workflow',
    active: wf.active === true,
    updatedAt: typeof wf.updatedAt === 'string' ? wf.updatedAt : null,
    webhookPaths: Array.from(webhookPathsFromWorkflows([wf]))
  }
}

function sanitizeExecution(item: unknown): SanitizedN8nExecution | null {
  if (!item || typeof item !== 'object') return null
  const ex = item as Record<string, unknown>
  const id = typeof ex.id === 'string' || typeof ex.id === 'number' ? String(ex.id) : ''

  if (!id) return null

  const workflowId =
    typeof ex.workflowId === 'string' || typeof ex.workflowId === 'number' ? String(ex.workflowId) : null

  return {
    id,
    workflowId,
    status: typeof ex.status === 'string' ? ex.status : ex.finished === true ? 'success' : 'unknown',
    startedAt: typeof ex.startedAt === 'string' ? ex.startedAt : null,
    stoppedAt: typeof ex.stoppedAt === 'string' ? ex.stoppedAt : null,
    error: extractErrorSummary(ex)
  }
}

// Owner-only sanitized read of n8n workflows and the last 20 executions. Credentials, nodes and raw
// execution payloads are never returned to the browser.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const apiKey = process.env.N8N_API_KEY?.trim()

  if (!apiKey) {
    return privateJson({ configured: false, workflows: [], executions: [] })
  }

  if (cache && Date.now() - cache.at < CACHE_MS) {
    return privateJson(cache.payload)
  }

  const base = (process.env.N8N_BASE_URL ?? 'https://n8n.ramonvallejera.com').replace(/\/+$/, '')
  const headers = { 'X-N8N-API-KEY': apiKey, Accept: 'application/json' }

  let payload: N8nSnapshotPayload

  try {
    const [wfRes, exRes] = await Promise.all([
      fetch(`${base}/api/v1/workflows?limit=250`, {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS)
      }),
      fetch(`${base}/api/v1/executions?limit=20`, {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
    ])

    if (!wfRes.ok || !exRes.ok) throw new Error('n8n request failed')

    const [wfBody, exBody] = (await Promise.all([wfRes.json(), exRes.json()])) as [
      { data?: unknown },
      { data?: unknown }
    ]

    const workflows = Array.isArray(wfBody.data)
      ? wfBody.data.map(sanitizeWorkflow).filter((wf): wf is SanitizedN8nWorkflow => wf !== null)
      : []

    const executions = Array.isArray(exBody.data)
      ? exBody.data.slice(0, 20).map(sanitizeExecution).filter((ex): ex is SanitizedN8nExecution => ex !== null)
      : []

    payload = { configured: true, available: true, workflows, executions }
  } catch {
    payload = { configured: true, available: false, workflows: [], executions: [] }
  }

  cache = { at: Date.now(), payload }

  return privateJson(payload)
}
