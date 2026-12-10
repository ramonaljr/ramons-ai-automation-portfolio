/**
 * Small security helpers shared by the API routes.
 * - scrubText removes anything that looks like a credential, token or email address from a message
 *   before it leaves the server, so an error report can't carry a secret.
 * - eventIsFresh rejects a webhook event that is too old or claims a time in the future, so an old
 *   captured request can't be replayed as new work. Duplicate event IDs are already ignored by the
 *   database, so a retry of a fresh event stays safe.
 */

const patterns: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[private key]'],
  [/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [hidden]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[token]'],
  [/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{8,}\b/g, '[key]'],
  [/\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{16,}\b/g, '[key]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, '[key]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[key]'],
  [/\b[a-f0-9]{40,}\b/gi, '[key]'],
  [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]'],
  [/\b((?:api[_-]?key|secret|password|passwd|token|authorization)\s*[:=]\s*)["']?[^\s"',;]{6,}/gi, '$1[hidden]']
]

export function scrubText(value: string, max = 500): string {
  let text = value

  for (const [pattern, replacement] of patterns) text = text.replace(pattern, replacement)

  return text.length > max ? `${text.slice(0, max)}...` : text
}

export const EVENT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
export const EVENT_MAX_SKEW_MS = 10 * 60 * 1000

export function eventIsFresh(occurredAt: string, now = Date.now()): boolean {
  const at = Date.parse(occurredAt)

  if (Number.isNaN(at)) return false

  return at >= now - EVENT_MAX_AGE_MS && at <= now + EVENT_MAX_SKEW_MS
}
