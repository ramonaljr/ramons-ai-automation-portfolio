/**
 * One recorded run of an AI agent team, and what the page shows at each step.
 *
 * The hand-offs, checks and seconds come from a real run of the n8n workflow.
 * The customer and the company are made up, and the page says so.
 */
export type AgentId = 'lead' | 'research' | 'sales' | 'checker'
export type PlaceId = AgentId | 'customer' | 'owner' | 'gmail'

export type HandOffCheck = { label: string; ok: boolean; note?: string }

export type HandOff = {
  from: PlaceId
  to: PlaceId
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
  company: string

  /** Set while the steps are placeholders. A draft must never be published. */
  draft?: boolean

  /** ISO date of the recorded run. */
  ranOn: string
  request: { name: string; message: string }
  steps: HandOff[]
  reply: { subject: string; body: string }
}

const AGENTS: AgentId[] = ['lead', 'research', 'sales', 'checker']
const EMAIL = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/gi

/** Everything that would make a recorded run wrong or unsafe to publish. Empty means it is fine. */
export function runProblems(run: AgentRun): string[] {
  const { steps } = run
  const problems: string[] = []

  if (run.draft) problems.push('This is a placeholder, not a real run')

  if (steps[0]?.from !== 'customer') problems.push('The run must start with the customer')
  if (steps.at(-1)?.to !== 'gmail') problems.push('The run must end with the saved reply')

  for (const agent of AGENTS) {
    if (!steps.some(step => step.from === agent)) problems.push(`The ${agent} agent never hands anything on`)
  }

  const sentBack = steps.findIndex(step => step.status === 'rejected')

  if (sentBack === -1) problems.push('No hand-off was sent back')
  else {
    if (!steps[sentBack].checks?.some(check => !check.ok)) problems.push('The sent-back step shows no failed check')

    if (!steps.slice(sentBack + 1).some(step => step.from === 'sales' && step.to === 'checker')) {
      problems.push('The draft was never fixed after it was sent back')
    }
  }

  const waiting = steps.findIndex(step => step.status === 'waiting')

  if (waiting !== steps.length - 2 || steps[waiting]?.to !== 'owner') {
    problems.push('The person must approve right before the reply is saved')
  }

  if (steps.some(step => step.status !== 'rejected' && step.checks?.some(check => !check.ok))) {
    problems.push('A step with a failed check is not marked as sent back')
  }

  const times = steps.flatMap(step => (step.at === undefined ? [] : [step.at]))

  if (times.some((time, i) => i > 0 && time < times[i - 1])) problems.push('The times go backwards')

  const emails = JSON.stringify(run).match(EMAIL) ?? []

  if (emails.some(email => !email.endsWith('example.com'))) problems.push('A real email address is in the run')

  return problems
}

export type PlaceState = 'idle' | 'active' | 'rejected' | 'waiting' | 'done'

/** How each box on the map looks once the run has reached `index`. */
export function placeStates(run: AgentRun, index: number): Partial<Record<PlaceId, PlaceState>> {
  const states: Partial<Record<PlaceId, PlaceState>> = {}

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
