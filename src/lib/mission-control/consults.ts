export type ConsultStatus = 'open' | 'answered' | 'declined'

// One question a specialist asked another while working on a step. The answer is recorded without
// owner review; the owner can cancel an open consult.
export type Consult = {
  id: string
  missionId: string
  parentAssignmentId: string
  childAssignmentId: string
  askingProfile: string
  targetProfile: string
  question: string
  answer: string | null
  declineReason: string | null
  status: ConsultStatus
  createdAt: string
  resolvedAt: string | null
}

const statuses = new Set<string>(['open', 'answered', 'declined'])
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value)
}

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.slice(0, max) : null
}

export function parseConsults(value: unknown): Consult[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>

    if (
      !isUuid(row.id) ||
      !isUuid(row.missionId) ||
      !isUuid(row.parentAssignmentId) ||
      !isUuid(row.childAssignmentId) ||
      typeof row.askingProfile !== 'string' ||
      typeof row.targetProfile !== 'string' ||
      typeof row.question !== 'string' ||
      typeof row.status !== 'string' ||
      !statuses.has(row.status) ||
      typeof row.createdAt !== 'string'
    ) {
      return []
    }

    return [
      {
        id: row.id,
        missionId: row.missionId,
        parentAssignmentId: row.parentAssignmentId,
        childAssignmentId: row.childAssignmentId,
        askingProfile: row.askingProfile.slice(0, 64),
        targetProfile: row.targetProfile.slice(0, 64),
        question: row.question.slice(0, 1500),
        answer: text(row.answer, 16000),
        declineReason: text(row.declineReason, 500),
        status: row.status as ConsultStatus,
        createdAt: row.createdAt,
        resolvedAt: typeof row.resolvedAt === 'string' ? row.resolvedAt : null
      }
    ]
  })
}

// Agent Map edges: one per asking -> target pair, with how many consults and how many are open.
export function summarizeConsultPairs(consults: Consult[]) {
  const pairs = new Map<string, { from: string; to: string; count: number; open: number }>()

  for (const consult of consults) {
    const key = `${consult.askingProfile}->${consult.targetProfile}`
    const pair = pairs.get(key) ?? { from: consult.askingProfile, to: consult.targetProfile, count: 0, open: 0 }

    pair.count += 1
    if (consult.status === 'open') pair.open += 1
    pairs.set(key, pair)
  }

  return [...pairs.values()]
}
