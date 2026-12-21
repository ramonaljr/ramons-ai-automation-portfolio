/**
 * Pure data model and formatters for the Live Automation Call Brief.
 *
 * Visitors accumulate context as they scroll: a weekly bottleneck picked in
 * Before & After, bookmarked case studies from Selected Work or case-study
 * pages, and optional hours/savings numbers from the Savings Calculator.
 * Everything stays strictly client-side in sessionStorage and resolves cleanly
 * inside ContactSection (downloadable .md brief, copy, prefilled mailto:, and
 * Calendly `a1` context).
 */

export type BriefTask = {
  key: string
  tab: string
  title: string
  perWeek: number
  unit: string
  handHoursWeek: number
  autoMinutesWeek: number
  caseStudySlug?: string
}

export type BriefProject = {
  slug: string
  title: string
  platform?: string
  outcome?: string
}

export type BriefSavings = {
  people: number
  hours: number
  rate: number
  hoursByHandMonth: number
  hoursBackMonth: number
  savedMonth: number
  savedYear: number
  customized: boolean
}

export type CallBriefState = {
  selectedTask: BriefTask | null
  savedProjects: BriefProject[]
  savings: BriefSavings | null
}

export const EMPTY_CALL_BRIEF: CallBriefState = {
  selectedTask: null,
  savedProjects: [],
  savings: null
}

export const TASK_TO_CASE_STUDY: Record<string, { slug: string; suggestedPeople: number; suggestedHours: number }> = {
  invoices: { slug: 'ai-invoice-processing-approval', suggestedPeople: 2, suggestedHours: 9 },
  leads: { slug: 'solar-lead-scoring-follow-up', suggestedPeople: 2, suggestedHours: 7 },
  support: { slug: 'ai-customer-support-agent', suggestedPeople: 3, suggestedHours: 9 },
  reminders: { slug: 'ai-unpaid-invoice-reminders', suggestedPeople: 1, suggestedHours: 9 },
  onboarding: { slug: 'hotel-employee-onboarding', suggestedPeople: 1, suggestedHours: 4 },
  filing: { slug: 'gmail-attachment-filing', suggestedPeople: 2, suggestedHours: 5 }
}

const fmtCurrency = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export function countBriefItems(state: CallBriefState): number {
  return (state.selectedTask ? 1 : 0) + state.savedProjects.length + (state.savings?.customized ? 1 : 0)
}

export function isProjectInBrief(state: CallBriefState, slug: string): boolean {
  return state.savedProjects.some(project => project.slug === slug)
}

export function formatCallBriefMarkdown(state: CallBriefState): string {
  const lines: string[] = [
    '# Automation Call Brief',
    '',
    'Prepared from ramonvallejerajr.com for a free 30-minute discovery call.',
    ''
  ]

  if (state.selectedTask) {
    const task = state.selectedTask

    lines.push('## Selected Weekly Bottleneck')
    lines.push(`- **Task:** ${task.title} (${task.perWeek} ${task.unit}/week)`)
    lines.push(`- **Estimated by hand:** ${task.handHoursWeek.toFixed(1)} h/week`)
    lines.push(`- **With automation:** ${Math.round(task.autoMinutesWeek)} min/week of human review`)

    if (task.caseStudySlug) {
      lines.push(`- **Related build:** /case-study/${task.caseStudySlug}`)
    }

    lines.push('- *Note: Before/After timings are illustrative; the audit times your real steps.*')
    lines.push('')
  }

  if (state.savings?.customized) {
    const s = state.savings

    lines.push('## Planning Estimate (Savings Calculator)')
    lines.push(`- **Team setup:** ${s.people} ${s.people === 1 ? 'person' : 'people'} x ${s.hours} h/week at ${fmtCurrency(s.rate)}/hour`)
    lines.push(`- **Time spent today:** ~${Math.round(s.hoursByHandMonth)} h/month`)
    lines.push(`- **Estimated time back:** ~${Math.round(s.hoursBackMonth)} h/month`)
    lines.push(`- **Estimated savings:** ~${fmtCurrency(s.savedMonth)}/month (~${fmtCurrency(s.savedYear)}/year)`)
    lines.push(
      '- *Note: Assumes 60% of the task can be automated. This is a planning figure, not a promise; the audit measures the real share.*'
    )
    lines.push('')
  }

  if (state.savedProjects.length > 0) {
    lines.push('## Bookmarked Reference Systems')

    for (const project of state.savedProjects) {
      const meta = [project.platform, project.outcome].filter(Boolean).join(' · ')

      lines.push(`- **${project.title}**${meta ? ` (${meta})` : ''} — /case-study/${project.slug}`)
    }

    lines.push('')
  }

  lines.push('## Agenda for the 30-Minute Call')
  lines.push('1. Walk through how this task runs today, step by step.')
  lines.push('2. Check edge cases, approvals, and which parts stay with a person.')
  lines.push('3. Agree whether it is worth automating, on which platform, and next steps.')

  return lines.join('\n')
}

export function formatCallBriefShortNote(state: CallBriefState, maxLen = 420): string {
  const parts: string[] = []

  if (state.selectedTask) {
    parts.push(`Bottleneck: ${state.selectedTask.title} (${state.selectedTask.perWeek} ${state.selectedTask.unit}/wk)`)
  }

  if (state.savings?.customized) {
    parts.push(
      `Estimate: ${state.savings.people} ppl x ${state.savings.hours} h/wk at ${fmtCurrency(state.savings.rate)}/hr (~${Math.round(state.savings.hoursBackMonth)} h/mo back, 60% planning assumption)`
    )
  }

  if (state.savedProjects.length > 0) {
    parts.push(`Refs: ${state.savedProjects.map(p => p.title).join(', ')}`)
  }

  const joined = parts.join(' | ')

  return joined.length <= maxLen ? joined : `${joined.slice(0, maxLen - 3)}...`
}

export function buildBriefMailto(email: string, state: CallBriefState): string {
  if (countBriefItems(state) === 0) return `mailto:${email}`

  const subject = state.selectedTask
    ? `Automation call brief: ${state.selectedTask.title}`
    : 'Automation call brief'

  // Keep body comfortably under cross-platform mailto URL limits (~1800 chars).
  const fullBody = formatCallBriefMarkdown(state)
  const body = fullBody.length > 1500 ? formatCallBriefShortNote(state, 1400) : fullBody
  const params = new URLSearchParams({ subject, body })

  return `mailto:${email}?${params.toString()}`
}

export function buildCalendlyPrefillUrl(baseUrl: string, host: string, state: CallBriefState): string {
  const url = new URL(baseUrl)

  const params = new URLSearchParams({
    embed_domain: host,
    embed_type: 'Inline',
    hide_gdpr_banner: '1',
    hide_landing_page_details: '1',
    background_color: 'ffffff',
    text_color: '161c24',
    primary_color: 'af3622'
  })

  const note = formatCallBriefShortNote(state, 380)

  if (note) params.set('a1', note)
  url.search = params.toString()

  return url.toString()
}
