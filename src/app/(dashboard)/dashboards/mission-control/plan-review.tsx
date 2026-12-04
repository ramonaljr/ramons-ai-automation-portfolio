'use client'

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

export function PlanReview({ summary, busy, onAccept }: { summary: string; busy: boolean; onAccept: () => void }) {
  const steps = parsePlan(summary)

  if (!steps)
    return (
      <p className='mc-live-alert' role='alert'>
        The proposed plan has an invalid format or unsupported profile. Return it to Nash with feedback; it cannot be
        accepted.
      </p>
    )

  return (
    <div>
      <p>
        <strong>Review Nash’s proposed internal plan</strong>
      </p>
      <ol>
        {steps.map((step, index) => (
          <li key={index}>
            <strong>{step.title}</strong> · {step.profile}
            <p>{step.instructions}</p>
            <p>Depends on: {step.dependsOn.length ? step.dependsOn.join(', ') : 'Nash’s accepted plan'}</p>
          </li>
        ))}
      </ol>
      <p className='mc-note'>
        Accepting creates these internal assignments and a final Miku report. External actions are not authorized.
      </p>
      <button type='button' disabled={busy} onClick={onAccept}>
        Accept plan and create assignments
      </button>
    </div>
  )
}
