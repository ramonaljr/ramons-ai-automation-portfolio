import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Static allowlist of Hermes role definitions so user input never touches the filesystem path.
const ROLE_FILES = {
  'client-success': 'client-success.md',
  delivery: 'delivery.md',
  'delivery-client-ops': 'delivery.md',
  'engineering-data': 'engineering-data.md',
  finance: 'finance.md',
  'finance-back-office': 'finance.md',
  marketing: 'marketing.md',
  miku: 'miku.md',
  nash: 'nash.md',
  operations: 'operations.md',
  qa: 'qa.md',
  sales: 'sales.md',
  'sales-revenue-ops': 'sales.md',
  worker: 'worker.md'
} as const

type RoleSlug = keyof typeof ROLE_FILES

const ROLES_DIR = path.join(process.cwd(), 'integrations', 'hermes', 'mission-control', 'roles')

async function readRole(slug: RoleSlug): Promise<{ slug: RoleSlug; filename: string; content: string } | null> {
  const filename = ROLE_FILES[slug]

  try {
    const content = await readFile(path.join(ROLES_DIR, filename), 'utf8')

    return { slug, filename, content }
  } catch {
    return null
  }
}

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const requestedSlug = new URL(request.url).searchParams.get('slug')

  if (requestedSlug !== null) {
    if (!Object.hasOwn(ROLE_FILES, requestedSlug)) {
      return privateJson({ error: 'Role not found.' }, 404)
    }

    const role = await readRole(requestedSlug as RoleSlug)

    if (!role) return privateJson({ error: 'Role definition is unavailable.' }, 404)

    return privateJson({ roles: [role] })
  }

  const slugs = Object.keys(ROLE_FILES) as RoleSlug[]
  const results = await Promise.all(slugs.map(readRole))
  const roles = results.filter((role): role is { slug: RoleSlug; filename: string; content: string } => role !== null)

  return privateJson({ roles })
}
