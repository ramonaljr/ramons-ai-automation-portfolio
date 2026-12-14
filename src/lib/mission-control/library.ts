import { z } from 'zod'

import { missionAssignees } from './missions'

const departmentIds = missionAssignees.map(assignee => assignee.id) as [
  (typeof missionAssignees)[number]['id'],
  ...(typeof missionAssignees)[number]['id'][]
]

const text = {
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['sop', 'artifact']),
  content: z.string().trim().min(1).max(16000),
  departments: z.array(z.enum(departmentIds)).max(10).optional()
}

export const libraryCommandSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create'), engagementId: z.uuid().nullable(), ...text }).strict(),
  z.object({ action: z.literal('save'), id: z.uuid(), expectedVersion: z.number().int().positive(), ...text }).strict(),
  z
    .object({
      action: z.literal('restore'),
      id: z.uuid(),
      expectedVersion: z.number().int().positive(),
      version: z.number().int().positive()
    })
    .strict(),
  z.object({ action: z.literal('archive'), id: z.uuid() }).strict()
])
export type LibraryVersion = {
  version: number
  title: string
  kind: 'sop' | 'artifact'
  content: string
  createdAt: string
}
export type LibraryItem = {
  id: string
  engagementId: string | null
  departments: string[]
  currentVersion: number
  updatedAt: string
  versions: LibraryVersion[]
}
export type LibrarySnapshot = { items: LibraryItem[]; engagements: { id: string; client: string; project: string }[] }
