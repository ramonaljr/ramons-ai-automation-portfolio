'use client'

import { useState } from 'react'

import { missionAssignees, type MissionAssignment } from '@/lib/mission-control/missions'

import { MissionDag } from './mission-dag'

const profiles = [
  'sales-revenue-ops',
  'delivery-client-ops',
  'finance-back-office',
  'marketing',
  'client-success',
  'engineering-data',
  'qa',
  'operations'
]

type Step = { profile: string; title: string; instructions: string; dependsOn: number[] }

export function parsePlan(input: string): Step[] | null {
  try {
    const value: unknown = JSON.parse(input)

    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).join() !== 'steps')
      return null
    const steps: unknown = (value as { steps: unknown }).steps

    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 5) return null

    for (const [index, step] of steps.entries()) {
      if (
        !step ||
        typeof step !== 'object' ||
        Array.isArray(step) ||
        Object.keys(step).sort().join() !== 'dependsOn,instructions,profile,title'
      )
        return null
      if (
        !profiles.includes(step.profile) ||
        typeof step.title !== 'string' ||
        !step.title.trim() ||
        step.title.trim().length > 120 ||
        typeof step.instructions !== 'string' ||
        !step.instructions.trim() ||
        step.instructions.trim().length > 500
      )
        return null
      if (
        !Array.isArray(step.dependsOn) ||
        step.dependsOn.length > 4 ||
        new Set(step.dependsOn).size !== step.dependsOn.length ||
        !step.dependsOn.every((n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= index)
      )
        return null
    }

    return steps as Step[]
  } catch {
    return null
  }
}

type Planner = { id: string; name: string; department: string }

const plannerFor = (assignee: string): Planner =>
  assignee === 'nash'
    ? { id: 'nash', name: 'Nash', department: 'Chief of Staff' }
    : { id: 'miku', name: 'Miku', department: 'Orchestrator' }

const departmentFor = (profile: string) => missionAssignees.find(a => a.id === profile)?.department ?? profile

// Builds the proposed plan as assignments so the DAG used for live missions can preview it.
function previewAssignments(steps: Step[], kind: 'route_plan' | 'replan', planner: Planner): MissionAssignment[] {
  const base = {
    instructions: '',
    executionMode: 'worker' as const,
    version: 1,
    dueAt: null,
    artifact: null,
    handoffTo: []
  }

  const root: MissionAssignment = {
    ...base,
    id: 'plan-root',
    key: kind,
    department: planner.department,
    assignee: planner.id,
    title: kind === 'replan' ? `${planner.name}’s replan` : `${planner.name}’s proposed plan`,
    status: 'submitted',
    dependsOn: []
  }

  const nodes = steps.map(
    (step, index): MissionAssignment => ({
      ...base,
      id: `plan-${index + 1}`,
      key: `plan-${index + 1}`,
      department: departmentFor(step.profile),
      assignee: step.profile,
      title: step.title,
      status: 'waiting',
      dependsOn: step.dependsOn.length ? step.dependsOn.map(n => `plan-${n}`) : [root.id]
    })
  )

  const report: MissionAssignment = {
    ...base,
    id: 'plan-final',
    key: 'final_report',
    department: 'Orchestrator',
    assignee: 'miku',
    title: 'Final owner report',
    status: 'waiting',
    dependsOn: nodes.map(node => node.id)
  }

  return [root, ...nodes, report]
}

export function PlanReview({
  summary,
  busy,
  kind = 'route_plan',
  assignee = 'miku',
  onAccept,
  onReturn
}: {
  summary: string
  busy: boolean
  kind?: 'route_plan' | 'replan'

  /** Who planned it: Miku (Orchestrator) for new missions, Nash for missions created before the hand-off. */
  assignee?: string
  onAccept: () => void
  onReturn?: (note: string) => Promise<boolean>
}) {
  const [note, setNote] = useState('')
  const steps = parsePlan(summary)
  const planner = plannerFor(assignee)

  if (!steps)
    return (
      <p className='mc-live-alert' role='alert'>
        The proposed plan has an invalid format or unsupported profile. Return it to {planner.name} with feedback; it cannot be
        accepted.
      </p>
    )

  return (
    <div>
      <p>
        <strong>{kind === 'replan' ? `Review ${planner.name}’s revised plan` : `Review ${planner.name}’s proposed internal plan`}</strong>
      </p>
      <MissionDag assignments={previewAssignments(steps, kind, planner)} />
      <ol>
        {steps.map((step, index) => (
          <li key={index}>
            <strong>{step.title}</strong> · {step.profile}
            <p>{step.instructions}</p>
            <p>Depends on: {step.dependsOn.length ? step.dependsOn.join(', ') : `${planner.name}’s accepted plan`}</p>
          </li>
        ))}
      </ol>
      <p className='mc-note'>
        {kind === 'replan'
          ? 'Accepting replaces only the steps that have not started and closes the blocked step. Accepted and in-progress steps stay as they are.'
          : 'Accepting creates these internal assignments and a final Miku report. External actions are not authorized.'}
      </p>
      <button type='button' className='mc-btn-primary' disabled={busy} onClick={onAccept}>
        {kind === 'replan' ? 'Accept revised plan' : 'Accept plan and create assignments'}
      </button>
      {onReturn && (
        <form
          className='mc-triage-return-form'
          onSubmit={async event => {
            event.preventDefault()
            if (!note.trim()) return
            if (await onReturn(note.trim())) setNote('')
          }}
        >
          <input
            type='text'
            placeholder={`What should ${planner.name} change? (required to return)`}
            aria-label={`Reason for returning the plan to ${planner.name}`}
            value={note}
            onChange={event => setNote(event.target.value)}
            maxLength={3000}
          />
          <button type='submit' className='mc-btn-secondary' disabled={busy || !note.trim()}>
            Return to {planner.name}
          </button>
        </form>
      )}
    </div>
  )
}
