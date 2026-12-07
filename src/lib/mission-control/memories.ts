import { isUuid } from './consults'

export type MemoryKind = 'fact' | 'decision' | 'preference'
export type MemoryStatus = 'proposed' | 'active' | 'archived'

export const memoryKinds: MemoryKind[] = ['fact', 'decision', 'preference']
export const memoryMinChars = 10
export const memoryMaxChars = 500

// One durable client fact, decision or preference. Agents propose them on a draft; they become
// active only when the owner accepts the step (or the reviewer profile does, acceptedBy "auto").
// engagementId null means general: it applies to every mission.
export type Memory = {
  id: string
  engagementId: string | null
  profile: string
  kind: MemoryKind
  content: string
  status: MemoryStatus
  acceptedBy: 'owner' | 'auto' | null
  missionId: string | null
  assignmentId: string | null
  createdAt: string
  archivedAt: string | null
}

const statuses = new Set<string>(['proposed', 'active', 'archived'])
const kinds = new Set<string>(memoryKinds)

export { isUuid }

function uuidOrNull(value: unknown) {
  return isUuid(value) ? value : null
}

export function parseMemories(value: unknown): Memory[] {
  if (!Array.isArray(value)) return []

  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>

    if (
      !isUuid(row.id) ||
      typeof row.profile !== 'string' ||
      typeof row.kind !== 'string' ||
      !kinds.has(row.kind) ||
      typeof row.content !== 'string' ||
      typeof row.status !== 'string' ||
      !statuses.has(row.status) ||
      typeof row.createdAt !== 'string'
    ) {
      return []
    }

    return [
      {
        id: row.id,
        engagementId: uuidOrNull(row.engagementId),
        profile: row.profile.slice(0, 64),
        kind: row.kind as MemoryKind,
        content: row.content.slice(0, memoryMaxChars),
        status: row.status as MemoryStatus,
        acceptedBy: row.acceptedBy === 'owner' || row.acceptedBy === 'auto' ? row.acceptedBy : null,
        missionId: uuidOrNull(row.missionId),
        assignmentId: uuidOrNull(row.assignmentId),
        createdAt: row.createdAt,
        archivedAt: typeof row.archivedAt === 'string' ? row.archivedAt : null
      }
    ]
  })
}

// Trimmed text if it is 10 to 500 characters with no control characters, otherwise null.
export function cleanMemoryText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  const size = [...text].length

  if (size < memoryMinChars || size > memoryMaxChars) return null
  if (/[\u0000-\u001f\u007f]/.test(text)) return null

  return text
}

// What the Agent Memory rail shows: active memories for one engagement (and the general ones, as the
// worker does), only the general ones, or everything active. Newest first.
export function memoriesForRail(memories: Memory[], scope: string): Memory[] {
  return memories
    .filter(memory => memory.status === 'active')
    .filter(memory => {
      if (scope === 'all') return true
      if (scope === 'general') return memory.engagementId === null

      return memory.engagementId === null || memory.engagementId === scope
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
}

export function proposedForAssignment(memories: Memory[], assignmentId: string): Memory[] {
  return memories.filter(memory => memory.status === 'proposed' && memory.assignmentId === assignmentId)
}
