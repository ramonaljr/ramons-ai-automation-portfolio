/**
 * Client Onboarding deterministic rules for Alder & Finch Accounting (Philippines).
 * Covers arrival day parsing, Philippine TIN format check, 12% VAT engagement fee math,
 * onboarding retainer calculation, conflict-of-interest & KYC checks, and proposal
 * Peso/percentage verification. Plain JavaScript, no AI.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIN = /^\d{3}-\d{3}-\d{3}-\d{3}$/
const PESO = /-?(?:₱|PHP\s*)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi
const PERCENT = /-?(\d+(?:\.\d+)?)\s*%/g

const text = value => String(value ?? '').trim()
const normalizeName = value =>
  text(value)
    .toLowerCase()
    .replace(/\b(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|opc)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const roundPercent = value => Math.round((Number(value) + Number.EPSILON) * 10) / 10

export const pesoText = value => {
  const rounded = roundMoney(value)
  const hasCentavos = !Number.isInteger(rounded)

  return (
    '₱' +
    rounded.toLocaleString('en-US', {
      minimumFractionDigits: hasCentavos ? 2 : 0,
      maximumFractionDigits: hasCentavos ? 2 : 0
    })
  )
}

const dated = (value, where) => {
  const clean = text(value)

  if (!DATE.test(clean)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + value)

  const parsed = new Date(clean + 'T00:00:00Z')

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== clean) {
    throw new Error(where + ' has a date that is not real: ' + value)
  }

  return clean
}

const whole = (value, min, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isInteger(number) || number < min) {
    throw new Error(what + ' is not a whole number of ' + min + ' or more')
  }

  return number
}

const nonNegativeAmount = (value, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isFinite(number) || number < 0) {
    throw new Error(what + ' is not a valid non-negative amount')
  }

  return roundMoney(number)
}

/** Extracts the calendar date YYYY-MM-DD from an ISO timestamp. */
export function arrivalDay(submittedAt) {
  const day = text(submittedAt).slice(0, 10)

  if (!DATE.test(day)) throw new Error('The date the onboarding form arrived is missing')

  return dated(day, 'The arrival date')
}

export function normalizeTin(tin) {
  return text(tin).replace(/\s+/g, '')
}

export function isValidTin(tin) {
  return TIN.test(normalizeTin(tin))
}

/**
 * Computes VAT-exclusive subtotal, 12% Philippine VAT, gross total, and onboarding retainer.
 * Refuses unknown services, invalid quantities, or invalid VAT/retainer rates.
 */
export function computeFeeAndVat(requestedServices, rateCard, { vatRate = 0.12, retainerRate = 0.5 } = {}) {
  if (!Array.isArray(requestedServices) || requestedServices.length === 0) {
    throw new Error('At least one accounting service must be requested')
  }

  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 0.5) {
    throw new Error('The VAT rate must be between 0 and 0.5')
  }

  if (!Number.isFinite(retainerRate) || retainerRate <= 0 || retainerRate > 1) {
    throw new Error('The retainer rate must be above 0 and no more than 1')
  }

  const rates = new Map()

  for (const row of rateCard ?? []) {
    const service = text(row.service)

    if (!service) continue

    rates.set(service, {
      unitPrice: nonNegativeAmount(row.unitPrice, 'The rate for ' + service),
      billingCycle: text(row.billingCycle) || 'custom'
    })
  }

  const lines = []
  let subtotalExVat = 0

  for (const row of requestedServices) {
    const service = text(row.service)

    if (!service || !rates.has(service)) {
      throw new Error('No fee rate is listed for ' + (service || 'an unnamed service'))
    }

    const qty = whole(row.qty, 1, 'The quantity for ' + service)
    const { unitPrice, billingCycle } = rates.get(service)
    const lineTotalExVat = roundMoney(qty * unitPrice)

    lines.push({ service, qty, billingCycle, unitPrice, lineTotalExVat })
    subtotalExVat = roundMoney(subtotalExVat + lineTotalExVat)
  }

  const vatAmount = roundMoney(subtotalExVat * vatRate)
  const grossTotal = roundMoney(subtotalExVat + vatAmount)
  const retainerAmount = roundMoney(grossTotal * retainerRate)
  const balanceAfterRetainer = roundMoney(grossTotal - retainerAmount)

  return {
    lines,
    subtotalExVat,
    vatRate,
    vatRatePercent: roundPercent(vatRate * 100),
    vatAmount,
    grossTotal,
    retainerRate,
    retainerRatePercent: roundPercent(retainerRate * 100),
    retainerAmount,
    balanceAfterRetainer
  }
}

/**
 * Runs deterministic conflict-of-interest and KYC checks against the existing client roster
 * and mandatory Philippine corporate onboarding documents.
 */
export function checkConflictAndKyc(request, existingClients = [], requiredKycDocs = []) {
  const companyName = text(request?.companyName)
  const tin = normalizeTin(request?.tin)

  if (!companyName) throw new Error('The prospective client company name is required')

  const tinFormatOk = isValidTin(tin)
  const normalizedTarget = normalizeName(companyName)
  const targetDirectors = new Set((request?.directors ?? []).map(name => text(name).toLowerCase()).filter(Boolean))
  const conflicts = []

  for (const client of existingClients) {
    const existingTin = normalizeTin(client.tin)
    const existingName = text(client.companyName)

    if (tin && existingTin && tin === existingTin) {
      conflicts.push({ type: 'tin_match', existingClient: existingName, detail: 'TIN matches existing client ' + existingName })
      continue
    }

    if (normalizedTarget && normalizeName(existingName) === normalizedTarget) {
      conflicts.push({ type: 'name_match', existingClient: existingName, detail: 'Company name matches existing client ' + existingName })
      continue
    }

    const sharedDirector = (client.directors ?? []).find(director => targetDirectors.has(text(director).toLowerCase()))

    if (sharedDirector) {
      conflicts.push({
        type: 'shared_director',
        existingClient: existingName,
        detail: 'Director ' + text(sharedDirector) + ' is also listed under ' + existingName
      })
    }
  }

  const submittedDocs = new Set((request?.kycDocuments ?? []).map(doc => text(doc).toLowerCase()).filter(Boolean))
  const missingDocs = requiredKycDocs.filter(doc => !submittedDocs.has(text(doc).toLowerCase()))
  const kycComplete = missingDocs.length === 0
  const hasConflicts = conflicts.length > 0

  const checks = [
    {
      label: 'Philippine TIN format valid (XXX-XXX-XXX-000)',
      ok: tinFormatOk,
      ...(tinFormatOk ? {} : { note: 'Received "' + (tin || 'blank') + '"' })
    },
    {
      label: 'No conflict of interest with existing clients',
      ok: !hasConflicts,
      ...(hasConflicts ? { note: conflicts.map(item => item.detail).join('; ') } : {})
    },
    {
      label: 'Required KYC documents complete',
      ok: kycComplete,
      ...(kycComplete ? {} : { note: 'Missing: ' + missingDocs.join(', ') })
    }
  ]

  return {
    status: tinFormatOk && !hasConflicts && kycComplete ? 'clear' : 'flagged',
    tinFormatOk,
    conflicts,
    missingDocs,
    kycComplete,
    checks
  }
}

/** Builds exact facts and numeric allowlists for the proposal writer AI agent. */
export function buildOnboardingFacts({ request, feeSummary, conflictResult }) {
  const facts = {
    firm: 'Alder & Finch Accounting',
    location: 'Makati, Metro Manila',
    companyName: text(request.companyName),
    tin: normalizeTin(request.tin),
    secNumber: text(request.secNumber),
    entityType: text(request.entityType),
    vatRegistered: Boolean(request.vatRegistered),
    contactName: text(request.contactName),
    services: feeSummary.lines,
    subtotalExVat: feeSummary.subtotalExVat,
    vatRatePercent: feeSummary.vatRatePercent,
    vatAmount: feeSummary.vatAmount,
    grossTotal: feeSummary.grossTotal,
    retainerRatePercent: feeSummary.retainerRatePercent,
    retainerAmount: feeSummary.retainerAmount,
    balanceAfterRetainer: feeSummary.balanceAfterRetainer,
    conflictStatus: conflictResult.status,
    kycComplete: conflictResult.kycComplete,
    missingDocs: conflictResult.missingDocs
  }

  const allowedPesos = [
    ...new Set([
      ...feeSummary.lines.flatMap(line => [roundMoney(line.unitPrice), roundMoney(line.lineTotalExVat)]),
      facts.subtotalExVat,
      facts.vatAmount,
      facts.grossTotal,
      facts.retainerAmount,
      facts.balanceAfterRetainer
    ])
  ]

  const allowedPercents = [...new Set([facts.vatRatePercent, facts.retainerRatePercent])]

  return { facts, allowedPesos, allowedPercents }
}

/**
 * Verifies every Philippine Peso amount and percentage in the AI proposal draft matches
 * the deterministic fee & VAT calculations. Returns '' when clean.
 */
export function verifyProposalNumbers(proposal, allowedPesos, allowedPercents = []) {
  const fields = [
    proposal?.subject ?? '',
    proposal?.body ?? '',
    ...(Array.isArray(proposal?.highlights) ? proposal.highlights : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

  for (const match of combined.matchAll(PESO)) {
    const raw = match[0].trim()
    const amount = Number(match[1].replace(/,/g, ''))
    const ok = allowedPesos.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified Peso amount ' + raw + ' does not match the fee schedule')
  }

  for (const match of combined.matchAll(PERCENT)) {
    const raw = match[0].trim()
    const pct = Number(match[1])
    const ok = allowedPercents.some(allowed => Math.abs(Math.abs(allowed) - pct) <= 0.1)

    if (!ok) problems.push('Unverified percentage ' + raw + ' does not match the fee schedule')
  }

  return problems.join('; ')
}
