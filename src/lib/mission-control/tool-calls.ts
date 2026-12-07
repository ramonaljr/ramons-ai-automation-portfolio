export type ToolCallOutcome = 'ok' | 'refused' | 'error'

export type ToolCall = {
  id: string
  profile: string
  tool: string
  argsDigest: string
  outcome: ToolCallOutcome
  detail: string | null
  createdAt: string
}

const outcomes = new Set<string>(['ok', 'refused', 'error'])
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isAssignmentId(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value)
}

export function parseToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>

    if (
      typeof row.id !== 'string' ||
      typeof row.profile !== 'string' ||
      typeof row.tool !== 'string' ||
      typeof row.argsDigest !== 'string' ||
      typeof row.outcome !== 'string' ||
      !outcomes.has(row.outcome) ||
      typeof row.createdAt !== 'string'
    ) {
      return []
    }

    return [
      {
        id: row.id,
        profile: row.profile,
        tool: row.tool,
        argsDigest: row.argsDigest,
        outcome: row.outcome as ToolCallOutcome,
        detail: typeof row.detail === 'string' ? row.detail.slice(0, 300) : null,
        createdAt: row.createdAt
      }
    ]
  })
}
