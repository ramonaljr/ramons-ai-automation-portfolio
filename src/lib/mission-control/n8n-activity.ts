import { webhookPathsFromWorkflows } from './actions'

/**
 * Asks n8n which workflows are switched on, so the dashboard shows a connector as On only when its
 * workflow is really active. Needs N8N_API_KEY (an n8n API key, read-only use). Without it, or when n8n
 * doesn't answer, this returns null and the dashboard says "Not verified" instead of guessing.
 *
 * The answer is cached for a minute per server instance so every dashboard poll doesn't hit n8n.
 */
const CACHE_MS = 60_000
const TIMEOUT_MS = 5_000
const MAX_PAGES = 5

let cache: { at: number; paths: Set<string> | null } | null = null

export async function activeN8nWebhookPaths(env: Record<string, string | undefined> = process.env): Promise<Set<string> | null> {
  const apiKey = env.N8N_API_KEY?.trim()

  if (!apiKey) return null
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.paths

  const base = (env.N8N_BASE_URL ?? 'https://n8n.ramonvallejera.com').replace(/\/$/, '')
  let paths: Set<string> | null = new Set<string>()

  try {
    let cursor: string | null = null

    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = new URL(`${base}/api/v1/workflows`)

      url.searchParams.set('active', 'true')
      url.searchParams.set('limit', '250')
      if (cursor) url.searchParams.set('cursor', cursor)

      const response = await fetch(url, {
        headers: { 'X-N8N-API-KEY': apiKey, Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })

      if (!response.ok) throw new Error(`n8n answered ${response.status}`)

      const body = (await response.json()) as { data?: unknown; nextCursor?: unknown }

      for (const path of webhookPathsFromWorkflows(body.data)) paths.add(path)

      cursor = typeof body.nextCursor === 'string' && body.nextCursor ? body.nextCursor : null

      if (!cursor) break
    }
  } catch {
    paths = null
  }

  cache = { at: Date.now(), paths }

  return paths
}
