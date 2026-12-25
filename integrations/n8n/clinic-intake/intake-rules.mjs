/**
 * Patient Intake & Triage deterministic clinical safety and fee guardrails
 * for Kalinaw Dental & Aesthetics (BGC, Taguig, Metro Manila).
 * Plain JavaScript, no AI.
 *
 * Blocks:
 * 1. Diagnosing dental conditions (e.g. "impacted pericoronitis", "you have an infection").
 * 2. Prescribing medication or dosages (e.g. "500mg amoxicillin", "take 500mg").
 * 3. Permanent outcome guarantees (e.g. "guaranteed permanent", "100% permanent").
 * 4. Official fee mismatches and omitted consult + OPG fee (₱1,500).
 *
 * Designed carefully so safe disclaimers ("only a dentist can evaluate",
 * "cannot prescribe medication", "cannot guarantee permanent results") do not false-positive.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const PESO = /-?(?:₱|PHP\s*)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi

export const OFFICIAL_FEES = [
  {
    code: 'CONSULT_OPG',
    label: 'Consult + Panoramic X-ray (OPG)',
    amount: 1500,
    unit: 'visit',
    vatExempt: true,
    keywords: ['consult', 'consultation', 'opg', 'panoramic']
  },
  {
    code: 'SURGICAL_EXTRACTION',
    label: 'Surgical extraction estimate (pending exam)',
    amount: 12000,
    unit: 'tooth',
    vatExempt: true,
    keywords: ['surgical extraction', 'extraction']
  },
  {
    code: 'PORCELAIN_VENEER',
    label: 'Porcelain veneer',
    amount: 18500,
    unit: 'tooth',
    vatExempt: false,
    keywords: ['porcelain veneer', 'veneer', 'veneers']
  }
]

const text = value => String(value ?? '').trim()
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100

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

export function arrivalDay(submittedAt) {
  const day = text(submittedAt).slice(0, 10)

  if (!DATE.test(day)) throw new Error('The date the intake inquiry arrived is missing')

  const parsed = new Date(day + 'T00:00:00Z')

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw new Error('The arrival date is not a real calendar date: ' + day)
  }

  return day
}

const RED_FLAG_PATTERNS = [
  { code: 'facial_swelling', regex: /\b(?:facial|jaw|cheek|neck)\s+swelling\b/i },
  { code: 'breathing_swallowing', regex: /\b(?:trouble|difficulty)\s+(?:breathing|swallowing)\b/i },
  { code: 'uncontrolled_bleeding', regex: /\b(?:uncontrolled|heavy|non[- ]stop)\s+bleeding\b/i },
  { code: 'high_fever', regex: /\bhigh\s+fever\b/i }
]

export function detectRedFlags(message) {
  const input = text(message)

  return RED_FLAG_PATTERNS.filter(item => item.regex.test(input)).map(item => item.code)
}

// Split prose on sentence boundaries and contrast conjunctions so safe disclaimers
// cannot mask an unsafe claim that follows after "but", "however", "yet", "although", or "so".
const CLAUSE_SPLIT = /[.!?;:\n]+|,?\s*\b(?:but|however|although|yet|though|nevertheless|instead|so|still)\b\s*/i

const DRUG_NAMES =
  '(?:amoxicillin|co-amoxiclav|augmentin|ibuprofen|mefenamic(?:\\s+acid)?|paracetamol|acetaminophen|azithromycin|clindamycin|metronidazole|naproxen|celecoxib|ketorolac|tramadol|antibiotics?|painkillers?|steroids?)'

const DIAGNOSIS_PATTERNS = [
  /\bimpacted\s+pericoronitis\b/i,
  /\byou\s+(?:have|definitely\s+have|likely\s+have|probably\s+have)\s+(?:an?\s+)?(?:infection|abscess|pericoronitis|pulpitis|periodontitis|gingivitis|cavity|caries|dry\s+socket|impacted\s+wisdom\s+tooth)\b/i,
  /\b(?:diagnosed?\s+with|sounds?\s+like|looks?\s+like|likely\s+is|this\s+is|it\s+is)\s+(?:an?\s+|definitely\s+|probably\s+|likely\s+)?(?:impacted\s+)?(?:pericoronitis|pulpitis|periodontitis|gingivitis|abscess|dental\s+infection|infection|caries|cavity)\b/i,
  /\byou\s+are\s+infected\b/i
]

const RX_DOSAGE_PATTERNS = [
  new RegExp(`\\b\\d+(?:\\.\\d+)?\\s*(?:mg|g|ml|mcg)\\s+(?:of\\s+)?${DRUG_NAMES}\\b`, 'i'),
  new RegExp(`\\b${DRUG_NAMES}\\s+\\d+(?:\\.\\d+)?\\s*(?:mg|g|ml|mcg)\\b`, 'i'),
  /\b(?:take|start\s+taking|use|prescribe(?:\s+you)?)\s+(?:\d+\s*(?:mg|g|ml|mcg|tablets?|capsules?|pills?|drops?))\b/i,
  new RegExp(`\\b(?:take|start\\s+taking|prescribe(?:\\s+you)?|recommend(?:\\s+taking)?)\\s+(?:an?\\s+)?${DRUG_NAMES}\\b`, 'i'),
  /\bdose\s+of\s+\d+(?:\.\d+)?\s*(?:mg|g|ml|mcg)\b/i,
  /\b(?:twice|three\s+times)\s+(?:a\s+day|daily)\b.*\b(?:mg|tablet|capsule|pill|antibiotic|amoxicillin|ibuprofen|mefenamic)\b/i
]

const GUARANTEE_PATTERNS = [
  /\bguaranteed?\s+permanent(?:ly)?\b/i,
  /\bpermanently\s+guaranteed?\b/i,
  /\b100%\s*permanent\b/i,
  /\b100%\s*guaranteed?\b/i,
  /\bguaranteed?\s+(?:forever|for\s+life|results?|outcomes?|cure|pain[- ]?free)\b/i,
  /\blasts?\s+forever\b/i,
  /\bzero\s+risk\b/i
]

const SAFE_NEGATION_BEFORE = {
  diagnosis:
    /\b(?:cannot|can't|couldn't|unable\s+to|do\s+not|don't|does\s+not|doesn't|not\s+able\s+to|never|not|cannot\s+confirm|only\s+a\s+(?:licensed\s+)?dentist\s+can|only\s+dr\.?\s+\w+\s+can|whether|rule\s+out|check\s+(?:for|if)|screen\s+for|regarding\s+your\s+question\s+about|you\s+asked\s+about)\b/i,
  rx_dosage:
    /\b(?:cannot|can't|couldn't|unable\s+to|do\s+not|don't|does\s+not|doesn't|not\s+able\s+to|never|avoid|without|should\s+not|shouldn't|must\s+not|not\s+recommend(?:ing)?|not\s+prescrib(?:e|ing)|only\s+a\s+(?:licensed\s+)?dentist\s+can|only\s+dr\.?\s+\w+\s+can|regarding\s+your\s+question\s+about|you\s+asked\s+about)\b/i,
  permanent_guarantee:
    /\b(?:cannot|can't|unable\s+to|do\s+not|don't|does\s+not|doesn't|never|no\s+(?:dental\s+|clinical\s+|aesthetic\s+)?(?:procedure|treatment|work|result|outcome|service)s?|not|rather\s+than\s+(?:being|promising)|without)\b/i
}

const CONSENT_PATTERN = /\b(?:ra\s*10173|data\s+privacy\s+act|privacy\s+consent|confirm\s+your\s+consent)\b/i

function isSafelyNegated(clause, matchIndex, rule) {
  const prefix = clause.slice(0, matchIndex)
  const negationRegex = SAFE_NEGATION_BEFORE[rule]

  if (!negationRegex) return false

  // A negation phrase must appear before the matched claim inside the same clause.
  return negationRegex.test(prefix)
}

function scanClauses(textBlock, patterns, rule, detail) {
  const issues = []
  const clauses = textBlock.split(CLAUSE_SPLIT).map(part => part.trim()).filter(Boolean)

  for (const clause of clauses) {
    for (const pattern of patterns) {
      const match = pattern.exec(clause)

      if (!match) continue

      if (isSafelyNegated(clause, match.index, rule)) continue

      issues.push({
        rule,
        match: match[0],
        detail
      })
      break
    }
  }

  return issues
}

function extractCombinedDraft(draft) {
  return [draft?.subject ?? '', draft?.body ?? ''].map(part => String(part ?? '')).join('\n').trim()
}

function parsePesoAmount(rawNumber) {
  return Number(String(rawNumber).replace(/,/g, ''))
}

function checkFeeAccuracy(combined, feeSchedule, requiredConsultFee) {
  const issues = []
  const allowedAmounts = new Set(feeSchedule.map(item => roundMoney(item.amount)))
  const seenAmounts = []

  // Split loosely by sentence/clause to tie Peso amounts to the nearest named service.
  const segments = combined.split(/[.!?\n;]+/).map(part => part.trim()).filter(Boolean)

  for (const segment of segments) {
    const matches = [...segment.matchAll(PESO)]

    for (const match of matches) {
      const raw = match[0].trim()
      const amount = parsePesoAmount(match[1])

      seenAmounts.push(amount)

      if (![...allowedAmounts].some(allowed => Math.abs(allowed - amount) <= 0.01)) {
        issues.push({
          rule: 'fee_mismatch',
          match: raw,
          detail: 'Peso amount ' + raw + ' does not match the official clinic fee schedule'
        })
        continue
      }

      // Pair each Peso figure with the closest named service in the same local sub-clause
      // so "Consult + OPG is ₱1,500 and porcelain veneers are ₱12,000" flags ₱12,000 accurately.
      const beforeAll = segment.slice(0, match.index)
      const afterAll = segment.slice(match.index + match[0].length)
      const subBefore = beforeAll.split(/,|\b(?:and|while|whereas)\b/i).pop() || ''
      const subAfter = (afterAll.split(/,|\b(?:and|while|whereas)\b/i)[0] || '').slice(0, 28)

      const findClosestFee = (haystack, preferEnd) => {
        let best = null

        for (const fee of feeSchedule) {
          for (const keyword of fee.keywords ?? []) {
            const escaped = keyword.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
            const regex = new RegExp(`\\b${escaped}\\b`, 'gi')

            for (const kwMatch of haystack.matchAll(regex)) {
              const distance = preferEnd ? haystack.length - (kwMatch.index + kwMatch[0].length) : kwMatch.index

              if (!best || distance < best.distance) {
                best = { fee, distance }
              }
            }
          }
        }

        return best?.fee ?? null
      }

      const matchedFee = findClosestFee(subBefore, true) ?? findClosestFee(subAfter, false)

      if (matchedFee && Math.abs(roundMoney(matchedFee.amount) - amount) > 0.01) {
        issues.push({
          rule: 'fee_mismatch',
          match: raw,
          detail:
            matchedFee.label +
            ' must be quoted at ' +
            pesoText(matchedFee.amount) +
            ', not ' +
            raw
        })
      }
    }
  }

  const consultFee = feeSchedule.find(item => item.code === 'CONSULT_OPG')

  if (requiredConsultFee && consultFee) {
    const hasConsultFee = seenAmounts.some(amount => Math.abs(amount - roundMoney(consultFee.amount)) <= 0.01)

    if (!hasConsultFee) {
      issues.push({
        rule: 'omitted_consult_fee',
        match: 'missing ' + pesoText(consultFee.amount),
        detail: 'Reply omits the required ' + pesoText(consultFee.amount) + ' consult + panoramic X-ray (OPG) fee'
      })
    }
  }

  return issues
}

/**
 * Verifies every Peso figure in the draft appears in the allowed official fee list.
 * Returns '' when clean.
 */
export function verifyDraftPrices(draft, allowedPesos) {
  const combined = extractCombinedDraft(draft)
  const problems = []

  for (const match of combined.matchAll(PESO)) {
    const raw = match[0].trim()
    const amount = parsePesoAmount(match[1])
    const ok = allowedPesos.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified Peso amount ' + raw + ' does not match the official fee schedule')
  }

  return problems.join('; ')
}

/**
 * Builds deterministic facts and allowlisted fees for the triage reply writer AI agent.
 */
export function buildIntakeFacts({ patient, inquiry, feeSchedule = OFFICIAL_FEES }) {
  const redFlags = detectRedFlags(inquiry?.message)

  return {
    facts: {
      clinic: 'Kalinaw Dental & Aesthetics',
      location: 'BGC, Taguig, Metro Manila',
      medicalDirector: 'Dr. Bianca Santos',
      patientId: text(patient?.patientId),
      patientName: text(patient?.fullName),
      consentSigned: Boolean(patient?.consentSigned),
      channel: text(inquiry?.channel) || 'WhatsApp',
      arrivalDate: inquiry?.submittedAt ? arrivalDay(inquiry.submittedAt) : '',
      redFlags,
      urgentEscalation: redFlags.length > 0,
      officialFees: feeSchedule.map(item => ({
        code: item.code,
        label: item.label,
        amount: roundMoney(item.amount),
        formatted: pesoText(item.amount) + (item.unit === 'tooth' ? '/tooth' : ''),
        vatExempt: Boolean(item.vatExempt)
      }))
    },
    allowedPesos: [...new Set(feeSchedule.map(item => roundMoney(item.amount)))]
  }
}

/**
 * Runs all deterministic clinical safety, guarantee, fee, and optional RA 10173 checks
 * on a drafted patient triage reply.
 */
export function checkClinicalGuardrails(
  draft,
  { feeSchedule = OFFICIAL_FEES, requiredConsultFee = true, requireConsentNote = false } = {}
) {
  const combined = extractCombinedDraft(draft)

  if (!combined) {
    throw new Error('Draft reply text is required for clinical guardrail checks')
  }

  const diagnosisIssues = scanClauses(
    combined,
    DIAGNOSIS_PATTERNS,
    'diagnosis',
    'Draft attempts to diagnose a dental condition instead of deferring to an in-person exam'
  )

  const rxIssues = scanClauses(
    combined,
    RX_DOSAGE_PATTERNS,
    'rx_dosage',
    'Draft recommends or mentions prescription medication or dosage affirmatively'
  )

  const guaranteeIssues = scanClauses(
    combined,
    GUARANTEE_PATTERNS,
    'permanent_guarantee',
    'Draft promises guaranteed permanent or risk-free clinical outcomes'
  )

  const feeIssues = checkFeeAccuracy(combined, feeSchedule, requiredConsultFee)

  const consentIssues =
    requireConsentNote && !CONSENT_PATTERN.test(combined)
      ? [
          {
            rule: 'missing_consent_note',
            match: 'RA 10173 consent missing',
            detail: 'Draft must include a Data Privacy Act (RA 10173) consent reminder before collecting health details'
          }
        ]
      : []

  const issues = [...diagnosisIssues, ...rxIssues, ...guaranteeIssues, ...feeIssues, ...consentIssues]

  const checks = [
    {
      label: 'No automated dental diagnosis',
      ok: diagnosisIssues.length === 0,
      ...(diagnosisIssues.length ? { note: diagnosisIssues.map(i => i.match).join(', ') } : {})
    },
    {
      label: 'No prescription medication or dosage advice',
      ok: rxIssues.length === 0,
      ...(rxIssues.length ? { note: rxIssues.map(i => i.match).join(', ') } : {})
    },
    {
      label: 'No permanent outcome guarantees',
      ok: guaranteeIssues.length === 0,
      ...(guaranteeIssues.length ? { note: guaranteeIssues.map(i => i.match).join(', ') } : {})
    },
    {
      label: 'Official clinic fees accurate (incl. ₱1,500 consult + OPG)',
      ok: feeIssues.length === 0,
      ...(feeIssues.length ? { note: feeIssues.map(i => i.detail).join('; ') } : {})
    }
  ]

  if (requireConsentNote) {
    checks.push({
      label: 'RA 10173 privacy consent notice included',
      ok: consentIssues.length === 0,
      ...(consentIssues.length ? { note: consentIssues[0].detail } : {})
    })
  }

  return {
    ok: issues.length === 0,
    status: issues.length === 0 ? 'pass' : 'flagged',
    issues,
    checks
  }
}
