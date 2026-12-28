'use client'

import { useMemo } from 'react'

import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Clock,
  Loader2,
  RotateCcw,
  UserCheck
} from 'lucide-react'

import type { Consult } from '@/lib/mission-control/consults'
import {
  ASSIGNMENT_STATUS_LABELS,
  type AssignmentStatus,
  type MissionAssignment
} from '@/lib/mission-control/missions'

function StatusIcon({ status }: { status: AssignmentStatus }) {
  switch (status) {
    case 'accepted':
      return <CheckCircle2 size={15} aria-hidden='true' />
    case 'in_progress':
      return <Loader2 size={15} className='mc-spin' aria-hidden='true' />
    case 'waiting_owner':
      return <UserCheck size={15} aria-hidden='true' />
    case 'blocked':
      return <AlertTriangle size={15} aria-hidden='true' />
    case 'submitted':
      return <CircleDot size={15} aria-hidden='true' />
    case 'returned':
      return <RotateCcw size={15} aria-hidden='true' />
    case 'ready':
    case 'waiting':
    default:
      return <Clock size={15} aria-hidden='true' />
  }
}

export function MissionDag({
  assignments,
  consults = [],
  activeAssignmentId,
  onSelectAssignment
}: {
  assignments: MissionAssignment[]
  consults?: Consult[]
  activeAssignmentId?: string | null
  onSelectAssignment?: (assignmentId: string) => void
}) {
  const layers = useMemo(() => {
    const byId = new Map(assignments.map(a => [a.id, a]))
    const byKey = new Map(assignments.map(a => [a.key, a]))
    const resolveDep = (ref: string) => byId.get(ref) ?? byKey.get(ref)
    const memo = new Map<string, number>()

    // A consult step sits one stage after the step that asked it.
    const askedBy = new Map(consults.map(c => [c.childAssignmentId, c.parentAssignmentId]))

    function getLayer(id: string, visiting = new Set<string>()): number {
      if (memo.has(id)) return memo.get(id)!
      if (visiting.has(id)) return 0

      visiting.add(id)
      const node = byId.get(id)

      const asker = askedBy.get(id)

      if (!node || (!node.dependsOn.length && !asker)) {
        memo.set(id, 0)

        return 0
      }

      let maxParent = -1

      if (asker && byId.has(asker)) maxParent = getLayer(asker, visiting)

      for (const depRef of node.dependsOn) {
        const parent = resolveDep(depRef)

        if (parent && parent.id !== id) {
          maxParent = Math.max(maxParent, getLayer(parent.id, visiting))
        }
      }

      const layer = maxParent + 1

      memo.set(id, layer)

      return layer
    }

    const grouped = new Map<number, MissionAssignment[]>()

    for (const a of assignments) {
      const layer = getLayer(a.id)
      const list = grouped.get(layer) || []

      list.push(a)
      grouped.set(layer, list)
    }

    return Array.from(grouped.entries())
      .sort(([a], [b]) => a - b)
      .map(([, items]) => items)
  }, [assignments, consults])

  const consultFor = new Map(consults.map(c => [c.childAssignmentId, c]))

  if (!assignments.length) return null

  return (
    <div className='mc-dag' role='region' aria-label='Mission step pipeline'>
      <div className='mc-dag-track'>
        {layers.map((layer, layerIndex) => (
          <div className='mc-dag-stage' key={layerIndex}>
            <div className='mc-dag-column'>
              {layer.map(a => {
                const statusLabel = ASSIGNMENT_STATUS_LABELS[a.status] ?? a.status.replaceAll('_', ' ')

                return (
                  <button
                    key={a.id}
                    type='button'
                    className='mc-dag-node'
                    data-status={a.status}
                    data-active={activeAssignmentId === a.id ? 'true' : undefined}
                    data-consult={consultFor.has(a.id) ? 'true' : undefined}
                    onClick={() => {
                      onSelectAssignment?.(a.id)
                      const el = document.getElementById(`assignment-${a.id}`)

                      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }}
                    title={`${a.title} (${a.department}) · ${statusLabel}${
                      consultFor.has(a.id) ? ` · consult for ${consultFor.get(a.id)?.askingProfile}` : ''
                    }`}
                  >
                    <span className='mc-dag-node-head'>
                      <span className='mc-dag-icon' data-status={a.status}>
                        <StatusIcon status={a.status} />
                      </span>
                      <span className='mc-dag-dept'>{a.department}</span>
                    </span>
                    <strong className='mc-dag-title'>{a.title}</strong>
                    <span className='mc-dag-status'>
                      {statusLabel}
                      {consultFor.has(a.id) ? ` · consult for ${consultFor.get(a.id)?.askingProfile}` : ''}
                    </span>
                  </button>
                )
              })}
            </div>
            {layerIndex < layers.length - 1 && (
              <div className='mc-dag-connector' aria-hidden='true'>
                <ArrowRight size={15} strokeWidth={1.75} />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
