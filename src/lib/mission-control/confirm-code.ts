import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Confirm codes for big approvals, such as an invoice or a contract. The server hands out a short code
 * that expires in two minutes and is tied to one approval and its revision. The page sends it back
 * with the approval; a replayed or stale request carries no valid code, so it does nothing. The code
 * is an HMAC, so nothing needs storing, and the approval itself can only happen once in the database.
 */

export const CONFIRM_TTL_MS = 2 * 60 * 1000
const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export type ConfirmParts = { owner: string; actionId: string; revision: number }

function codeFor(secret: string, parts: ConfirmParts, expiresAt: number) {
  const digest = createHmac('sha256', secret)
    .update(`confirm:v1:${parts.owner}:${parts.actionId}:${parts.revision}:${expiresAt}`)
    .digest()

  return Array.from(digest.subarray(0, 6), byte => alphabet[byte % alphabet.length]).join('')
}

export function issueConfirmCode(secret: string, parts: ConfirmParts, now = Date.now()) {
  const expiresAt = now + CONFIRM_TTL_MS

  return { code: codeFor(secret, parts, expiresAt), expiresAt }
}

export function checkConfirmCode(
  secret: string,
  parts: ConfirmParts,
  code: unknown,
  expiresAt: unknown,
  now = Date.now()
): boolean {
  if (typeof code !== 'string' || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)) return false
  if (expiresAt <= now || expiresAt - now > CONFIRM_TTL_MS) return false

  const expected = Buffer.from(codeFor(secret, parts, expiresAt))
  const given = Buffer.from(code.trim().toUpperCase())

  return given.length === expected.length && timingSafeEqual(given, expected)
}
