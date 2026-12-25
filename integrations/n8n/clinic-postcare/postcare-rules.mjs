/**
 * Post-visit symptom red-flag scanner, non-Rx aftercare guardrail,
 * 6-month dental recall date calculator, and CSAT feedback rules
 * for Kalinaw Dental & Aesthetics (BGC, Taguig, Metro Manila).
 * Plain JavaScript, deterministic checks, no AI calls.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/

const text = value => String(value ?? '').trim()
const roundOne = value => Math.round((Number(value) + Number.EPSILON) * 10) / 10

const NEGATION_PREFIX = /\b(?:no|not|without|denies|denied|absent|zero|free of|none of)\s+(?:any\s+|signs?\s+of\s+)?$/i

const dated = (value, where) => {
  const clean = text(value)

  if (!DATE.test(clean)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + value)

  const parsed = new Date(clean + 'T00:00:00Z')

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== clean) {
    throw new Error(where + ' has a date that is not real: ' + value)
  }

  return clean
}

function hasPositiveMatch(input, regex) {
  const flags = regex.flags.includes('g') ? regex.flags : regex.flags + 'g'
  const global = new RegExp(regex.source, flags)

  for (const match of input.matchAll(global)) {
    const start = match.index ?? 0
    const before = input.slice(Math.max(0, start - 32), start)

    if (!NEGATION_PREFIX.test(before)) return match[0].trim()
  }

  return ''
}

/**
 * Extracts body temperature readings in Celsius (or converts Fahrenheit to Celsius).
 * Returns the highest detected Celsius reading, or null if none is found.
 */
export function extractTemperatureCelsius(symptomText) {
  const source = text(symptomText)
  const readings = []

  const tempPattern = /(\d{2,3}(?:\.\d{1,2})?)\s*°?\s*([cf])\b/gi

  for (const match of source.matchAll(tempPattern)) {
    const start = match.index ?? 0
    const before = source.slice(Math.max(0, start - 32), start)

    if (NEGATION_PREFIX.test(before)) continue

    const raw = Number(match[1])
    const unit = match[2].toUpperCase()
    const celsius = unit === 'F' ? ((raw - 32) * 5) / 9 : raw

    if (celsius >= 34 && celsius <= 43) readings.push(roundOne(celsius))
  }

  if (!readings.length) return null

  return Math.max(...readings)
}

/**
 * Scans patient symptom check-ins for clinical red flags requiring urgent doctor escalation:
 * fever >= 38.0C, uncontrolled bleeding, facial swelling, or breathing/swallowing difficulty.
 */
export function scanPostcareRedFlags({ symptomText = '', temperatureC = null } = {}) {
  const combined = text(symptomText)
  const redFlags = []

  const detectedTemp = temperatureC !== null && temperatureC !== undefined && text(temperatureC) !== ''
    ? roundOne(Number(temperatureC))
    : extractTemperatureCelsius(combined)

  if (detectedTemp !== null && Number.isFinite(detectedTemp) && detectedTemp >= 38.0) {
    redFlags.push({
      code: 'FEVER_HIGH',
      label: `Fever >= 38.0C (${detectedTemp.toFixed(1)}C reported)`
    })
  } else if (hasPositiveMatch(combined, /\b(?:high fever|persistent fever|feverish|chills and fever)\b/i)) {
    redFlags.push({
      code: 'FEVER_HIGH',
      label: 'High or persistent fever reported'
    })
  }

  if (
    hasPositiveMatch(
      combined,
      /\b(?:uncontrolled bleeding|heavy bleeding|profuse bleeding|bleeding profusely|won't stop bleeding|wont stop bleeding|will not stop bleeding|continuous bleeding|still bleeding heavily|gushing blood)\b/i
    )
  ) {
    redFlags.push({
      code: 'UNCONTROLLED_BLEEDING',
      label: 'Uncontrolled or heavy bleeding reported'
    })
  }

  if (
    hasPositiveMatch(
      combined,
      /\b(?:facial swelling|face swelling|swollen face|jaw swelling|cheek swelling spreading|swelling spreading|eye swelling|neck swelling)\b/i
    )
  ) {
    redFlags.push({
      code: 'FACIAL_SWELLING',
      label: 'Facial or spreading swelling reported'
    })
  }

  if (
    hasPositiveMatch(
      combined,
      /\b(?:difficulty breathing|trouble breathing|hard to breathe|cannot breathe|can't breathe|shortness of breath|difficulty swallowing|trouble swallowing|cannot swallow|can't swallow|hard to swallow)\b/i
    )
  ) {
    redFlags.push({
      code: 'AIRWAY_SWALLOWING',
      label: 'Breathing or swallowing difficulty reported'
    })
  }

  const urgentEscalation = redFlags.length > 0

  return {
    urgent_escalation: urgentEscalation,
    severity: urgentEscalation ? 'urgent' : 'routine',
    temperatureC: detectedTemp,
    redFlags,
    escalateTo: urgentEscalation ? 'Dr. Bianca Santos' : null,
    recommendedAction: urgentEscalation
      ? 'Pause routine aftercare reply, alert Dr. Bianca Santos immediately, and direct patient to urgent clinical care or the ER for airway/bleeding symptoms.'
      : 'Send approved non-Rx comfort aftercare guidance and keep standard 6-month recall schedule.'
  }
}

/**
 * Checks that AI-drafted post-visit aftercare stays non-Rx and free of diagnostic claims
 * or permanent outcome guarantees.
 */
export function validateAftercareText(draft) {
  const combined = text(draft)
  const issues = []

  const rxPattern = /\b\d+(?:\.\d+)?\s*(?:mg|ml|mcg)\b/gi

  for (const match of combined.matchAll(rxPattern)) {
    const start = match.index ?? 0
    const before = combined.slice(Math.max(0, start - 32), start)

    if (!/\b(?:cannot|can't|do not|never|avoid prescribing|no)\b/i.test(before)) {
      issues.push('Contains Rx dosage: ' + match[0].trim())
    }
  }

  const rxDrug = hasPositiveMatch(
    combined,
    /\b(?:take|start|use)\s+(?:\d+(?:\.\d+)?\s*(?:mg|ml|mcg)\s+(?:of\s+)?)?(?:amoxicillin|ibuprofen|mefenamic acid|clindamycin|azithromycin|tramadol|ketorolac|paracetamol)\b/i
  )

  if (rxDrug) issues.push('Contains medication instruction: ' + rxDrug)

  const diagnosis = hasPositiveMatch(
    combined,
    /\b(?:you have (?:an? )?(?:infection|abscess|dry socket|pericoronitis|pulpitis)|diagnosed with)\b/i
  )

  if (diagnosis) issues.push('Contains clinical diagnosis claim: ' + diagnosis)

  const guarantee = hasPositiveMatch(
    combined,
    /\b(?:guaranteed permanent|100%\s*permanent|permanently cured|zero chance of pain)\b/i
  )

  if (guarantee) issues.push('Contains permanent outcome guarantee: ' + guarantee)

  return {
    safe: issues.length === 0,
    issues
  }
}

/** Adds calendar months to a YYYY-MM-DD visit date, clamping day to month end if needed. */
export function calculateRecallDate(visitDate, months = 6) {
  const clean = dated(visitDate, 'Visit date')

  if (!Number.isInteger(months) || months <= 0 || months > 60) {
    throw new Error('Recall months must be an integer between 1 and 60')
  }

  const [year, month, day] = clean.split('-').map(Number)
  const targetMonthIndex = month - 1 + months
  const targetYear = year + Math.floor(targetMonthIndex / 12)
  const targetMonth = (targetMonthIndex % 12) + 1
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate()
  const clampedDay = Math.min(day, lastDay)

  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

/** Validates CSAT score (1-5) and builds a concise post-care feedback summary. */
export function summarizeFeedback({ patientId, visitDate, csatScore, comment = '', recallMonths = 6 }) {
  const score = Number(csatScore)

  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new Error('CSAT score must be an integer from 1 to 5')
  }

  const recallDate = calculateRecallDate(visitDate, recallMonths)

  return {
    patientId: text(patientId),
    visitDate: dated(visitDate, 'Visit date'),
    csatScore: score,
    csatLabel: `${score}/5`,
    sentiment: score >= 4 ? 'positive' : score === 3 ? 'neutral' : 'follow-up-needed',
    comment: text(comment),
    recallDate
  }
}
