// The one place that decides whether an email draft is safe to approve. The actions API sends the result to
// the dashboard and checks it again before it claims an approval, so the card and the server always agree.

export type EmailDraftProblem = 'no_recipient' | 'unknown_recipient' | 'no_subject' | 'no_body' | 'placeholder'

export type EmailDraftCheck = {
  recipient: string | null
  subject: string
  body: string
  leadEmail: string | null
  placeholders: string[]
  problems: EmailDraftProblem[]
  ready: boolean
}

export type EmailDraftEdit = { recipient: string; subject: string; body: string }

const MAX_SUBJECT = 200
const MAX_BODY = 6_000
const email = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\]{2,}$/
const leadEmailLine = /\bemail ([^\s,;]+@[^\s,;]+\.[^\s,;]+?)[.,;]?(?=\s|$)/i

// [Your Name], [Owner's name], {{first_name}}, <Company>. A letter must follow the bracket, so "[1]" is left alone.
const placeholder = /\[[A-Za-z][^\][\n]{0,60}\]|\{\{[^{}\n]{1,60}\}\}|<[A-Z][A-Za-z' ]{2,40}>/g

export const emailDraftProblemText: Record<EmailDraftProblem, string> = {
  no_recipient: 'Add the email address this should go to.',
  unknown_recipient: 'This address is not in the lead record. Check it, then save the draft to confirm it.',
  no_subject: 'Add a subject of up to 200 characters.',
  no_body: 'Write the message.',
  placeholder: 'Replace the parts still in brackets.'
}

export function isEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && email.test(value)
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** The lead's own address, from the facts the database wrote when the mission was opened. */
export function leadEmailFromSource(source: unknown): string | null {
  if (typeof source !== 'string') return null
  const found = leadEmailLine.exec(source)?.[1]

  return isEmailAddress(found) ? found : null
}

export function findPlaceholders(...parts: string[]): string[] {
  return [...new Set(parts.flatMap(part => part.match(placeholder) ?? []))]
}

export function checkEmailDraft(
  action: { payload?: unknown; destination?: string | null },
  missionSource?: string | null
): EmailDraftCheck {
  const payload = record(action.payload)
  const leadEmail = leadEmailFromSource(missionSource)
  const confirmed = payload.ownerConfirmed === true
  const proposed = [payload.recipient, payload.to, action.destination].map(text).find(isEmailAddress) ?? null

  // An address Ramon typed wins. Otherwise the lead record wins over anything an agent wrote.
  const recipient = confirmed ? proposed : (leadEmail ?? proposed)
  const subject = text(payload.subject)
  const body = text(payload.body) || text(payload.bodyText)
  const placeholders = findPlaceholders(subject, body)
  const problems: EmailDraftProblem[] = []

  if (!recipient) problems.push('no_recipient')
  else if (!confirmed && !leadEmail && !(missionSource ?? '').toLowerCase().includes(recipient.toLowerCase())) {
    problems.push('unknown_recipient')
  }

  if (!subject || subject.length > MAX_SUBJECT || /[\r\n]/.test(subject)) problems.push('no_subject')
  if (!body || body.length > MAX_BODY) problems.push('no_body')
  if (placeholders.length) problems.push('placeholder')

  return { recipient, subject, body, leadEmail, placeholders, problems, ready: problems.length === 0 }
}

/** The payload to dispatch: exactly what the card showed, and nothing else an agent put beside it. */
export function emailDraftPayload(check: EmailDraftCheck, payload?: unknown): Record<string, unknown> {
  const { cc, threadId } = record(payload)

  return {
    recipient: check.recipient,
    subject: check.subject,
    body: check.body,
    ...(isEmailAddress(cc) ? { cc } : {}),
    ...(typeof threadId === 'string' && threadId.trim() ? { threadId: threadId.trim() } : {})
  }
}

export function parseEmailDraftEdit(value: unknown): { edit: EmailDraftEdit } | { error: string } {
  const input = record(value)
  const edit = { recipient: text(input.recipient), subject: text(input.subject), body: text(input.body) }

  if (!isEmailAddress(edit.recipient)) return { error: 'Enter a valid email address.' }

  if (!edit.subject || edit.subject.length > MAX_SUBJECT || /[\r\n]/.test(edit.subject)) {
    return { error: emailDraftProblemText.no_subject }
  }

  if (!edit.body || edit.body.length > MAX_BODY) return { error: 'Write a message of up to 6,000 characters.' }

  return { edit }
}
