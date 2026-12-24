/**
 * One recorded run of a department: its AI agents and automations, and what the page shows at each step.
 *
 * The hand-offs, checks and seconds come from a real run of the n8n workflow.
 * The customer and the company are made up, and the page says so.
 */
export const ICON_NAMES = [
  'user',
  'clipboard',
  'search',
  'pen',
  'calculator',
  'shield',
  'approve',
  'mail',
  'file',
  'package',
  'bell',
  'calendar',
  'schedule'
] as const

export type IconName = (typeof ICON_NAMES)[number]

/** One box on the map. */
export type Place = {
  id: string
  name: string
  does: string
  kind: 'source' | 'ai' | 'automation' | 'person' | 'app'
  icon: IconName
}

export type HandOffCheck = { label: string; ok: boolean; note?: string }

export type HandOff = {
  from: string
  to: string
  title: string
  detail: string

  /** `rejected`: sent back. `waiting`: needs the person. */
  status: 'done' | 'rejected' | 'waiting'

  /** Seconds since the request came in. Left out for the person's own step. */
  at?: number
  checks?: HandOffCheck[]
}

export type AgentRun = {
  slug: string
  department: string
  title: string

  /** For the department's card. */
  icon: IconName
  company: string

  /** Set while the steps are placeholders. A draft must never be published. */
  draft?: boolean

  /** ISO date of the recorded run. */
  ranOn: string

  /** In map order. */
  places: Place[]

  /** The button text while the run waits for the person. */
  approve: string

  /** The run must show work being sent back and fixed. */
  mustSendBack?: boolean
  request: { name: string; message: string }
  steps: HandOff[]
  reply: { subject: string; body: string }
}

/** The map has two rows of four. */
const MAX_PLACES = 8
const EMAIL = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi

/** Everything that would make a recorded run wrong or unsafe to publish. Empty means it is fine. */
export function runProblems(run: AgentRun): string[] {
  const { places, steps } = run
  const problems: string[] = []
  const byId = new Map(places.map(place => [place.id, place]))

  if (run.draft) problems.push('This is a placeholder, not a real run')

  if (places.length > MAX_PLACES) problems.push(`The run has more than ${MAX_PLACES} places`)

  for (const [i, { id }] of places.entries()) {
    if (places.findIndex(place => place.id === id) !== i) problems.push(`Two places share the id "${id}"`)
  }

  for (const [i, step] of steps.entries()) {
    for (const id of [step.from, step.to]) {
      if (!byId.has(id)) problems.push(`Step ${i + 1} names an unknown place "${id}"`)
    }
  }

  if (places[0]?.kind !== 'source') problems.push('The first place must be the source')
  if (byId.get(steps[0]?.from)?.kind !== 'source') problems.push('The run must start at the source')
  if (byId.get(steps.at(-1)?.to ?? '')?.kind !== 'app') problems.push('The last step must end at an app')

  for (const { id, name, kind } of places) {
    if ((kind === 'ai' || kind === 'automation') && !steps.some(step => step.from === id)) {
      problems.push(`${name} never hands anything on`)
    }
  }

  if (run.mustSendBack && !steps.some(step => step.status === 'rejected')) problems.push('No hand-off was sent back')

  for (const [i, step] of steps.entries()) {
    if (step.status !== 'rejected') {
      if (step.checks?.some(check => !check.ok)) problems.push('A step with a failed check is not marked as sent back')

      continue
    }

    if (!step.checks?.some(check => !check.ok)) problems.push('A step was sent back without a failed check')

    if (!steps.slice(i + 1).some(later => later.from === step.to)) {
      problems.push('Work was sent back and never handed on again')
    }
  }

  const waiting = steps.findIndex(step => step.status === 'waiting')

  if (waiting !== steps.length - 2 || byId.get(steps[waiting]?.to)?.kind !== 'person') {
    problems.push('The person must approve right before the last step')
  }

  const times = steps.flatMap(step => (step.at === undefined ? [] : [step.at]))

  if (times.some((time, i) => i > 0 && time < times[i - 1])) problems.push('The times go backwards')

  const emails = JSON.stringify(run).match(EMAIL) ?? []

  if (emails.some(email => !email.endsWith('example.com'))) problems.push('A real email address is in the run')

  return problems
}

/** The roles are the boxes that do work: AI agents and automations. */
export function countRoles(runs: AgentRun[]) {
  const places = runs.flatMap(run => run.places)
  const count = (kind: Place['kind']) => places.filter(place => place.kind === kind).length

  return { ai: count('ai'), automation: count('automation') }
}

/** What a screen reader says for a department's card. */
export function openLabel(run: AgentRun) {
  const { ai, automation } = countRoles([run])
  const many = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
  const title = run.title.charAt(0).toLowerCase() + run.title.slice(1)

  return `Open ${run.department}: ${title}, ${many(ai, 'AI agent')}, ${many(automation, 'automation')}`
}

export type PlaceState = 'idle' | 'active' | 'rejected' | 'waiting' | 'done'

/** How each box on the map looks once the run has reached `index`. A box with no entry is idle. */
export function placeStates(run: AgentRun, index: number): Partial<Record<string, PlaceState>> {
  const states: Partial<Record<string, PlaceState>> = {}

  for (const step of run.steps.slice(0, index)) {
    states[step.from] = 'done'
    states[step.to] = 'done'
  }

  const step = run.steps[index]
  const last = index === run.steps.length - 1

  states[step.from] = 'done'
  states[step.to] = last ? 'done' : step.status === 'done' ? 'active' : step.status

  return states
}
