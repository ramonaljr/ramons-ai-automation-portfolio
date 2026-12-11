// Turns a Hermes step output into something a person can read in the Hub. Planning steps answer with a JSON
// plan ({"steps":[...]}); showing that raw is unreadable, and a model sometimes breaks the JSON slightly, so the
// titles are still pulled out for display. Only a plan that parses cleanly can be accepted later.

export type HubPlanStep = { profile: string; title: string; instructions: string }

export type HubOutputView = { kind: 'plan'; steps: HubPlanStep[]; valid: boolean } | { kind: 'text'; text: string }

const clean = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''

function strictPlan(output: string): HubPlanStep[] | null {
  try {
    const value: unknown = JSON.parse(output)

    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const steps = (value as { steps?: unknown }).steps

    if (!Array.isArray(steps) || steps.length === 0) return null
    const out: HubPlanStep[] = []

    for (const step of steps) {
      if (!step || typeof step !== 'object') return null
      const item = step as Record<string, unknown>
      const title = clean(item.title, 160)

      if (!title) return null
      out.push({ profile: clean(item.profile, 60), title, instructions: clean(item.instructions, 600) })
    }

    return out
  } catch {
    return null
  }
}

// Field by field, for output that is almost JSON. Each value runs until the next known key or the end.
function loosePlan(output: string): HubPlanStep[] {
  const steps: HubPlanStep[] = []
  const blocks = output.split(/"profile"\s*:\s*"/).slice(1)

  for (const block of blocks.slice(0, 10)) {
    const profile = block.split('"')[0] ?? ''

    const field = (key: string) => {
      const match = block.match(
        new RegExp(
          `"${key}"\\s*:\\s*"([\\s\\S]*?)(?:"\\s*,\\s*"(?:profile|title|instructions|dependsOn)"|"\\s*[}\\]]|,"dependsOn"|$)`
        )
      )

      return match ? match[1].replace(/\\"/g, '"').replace(/[",]+$/, '') : ''
    }

    const title = clean(field('title'), 160)

    if (title) steps.push({ profile: clean(profile, 60), title, instructions: clean(field('instructions'), 600) })
  }

  return steps
}

export function describeHubOutput(output: string | null | undefined): HubOutputView | null {
  const text = typeof output === 'string' ? output.trim() : ''

  if (!text) return null

  const looksLikePlan = text.startsWith('{') && /"steps"\s*:/.test(text)

  if (!looksLikePlan) return { kind: 'text', text }

  const strict = strictPlan(text)

  if (strict) return { kind: 'plan', steps: strict, valid: true }

  const loose = loosePlan(text)

  return loose.length ? { kind: 'plan', steps: loose, valid: false } : { kind: 'text', text }
}
