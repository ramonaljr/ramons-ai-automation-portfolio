/**
 * Billing, VAT exemption, HMO LOA coverage, and duplicate QBO invoice rules
 * for Kalinaw Dental & Aesthetics (BGC, Taguig, Metro Manila).
 * Plain JavaScript, deterministic math, no AI calls.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const PESO = /-?(?:₱|PHP\s*)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi
const PERCENT = /-?(\d+(?:\.\d+)?)\s*%/g

const text = value => String(value ?? '').trim()
const normalizeKey = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const roundPercent = value => Math.round((Number(value) + Number.EPSILON) * 10) / 10

const DEFAULT_HMO_CAPS = {
  MAXICARE: 5000,
  MEDICARD: 4500,
  INTELLICARE: 6000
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

const nonNegativeAmount = (value, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isFinite(number) || number < 0) {
    throw new Error(what + ' is not a valid non-negative amount')
  }

  return roundMoney(number)
}

/**
 * Computes line-level VAT treatment (essential medical/dental services are VAT-exempt
 * under NIRC Sec. 109(G); elective cosmetic aesthetics carry 12% VAT) and totals.
 */
export function calculateInvoiceLines(items, { vatRate = 0.12 } = {}) {
  if (!Number.isFinite(vatRate) || vatRate <= 0 || vatRate > 0.5) {
    throw new Error('The VAT rate must be above 0 and no more than 0.5')
  }

  const lines = []
  let baseTotal = 0
  let vatExemptBaseTotal = 0
  let vatableBaseTotal = 0
  let vatTotal = 0
  let grossTotal = 0

  for (const item of items ?? []) {
    const code = text(item.code)
    const description = text(item.description)

    if (!description) throw new Error('An invoice line is missing its description')

    const qty = Number(item.qty ?? 1)

    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error('Line ' + description + ' has an invalid quantity')
    }

    const unitPrice = nonNegativeAmount(item.unitPrice, 'Unit price for ' + description)
    const lineBase = roundMoney(unitPrice * qty)
    const vatExempt = Boolean(item.vatExempt)
    const lineVat = vatExempt ? 0 : roundMoney(lineBase * vatRate)
    const lineGross = roundMoney(lineBase + lineVat)
    const category = text(item.category || (vatExempt ? 'clinical' : 'cosmetic'))
    const hmoEligible = Boolean(item.hmoEligible)
    const philHealthEligible = Boolean(item.philHealthEligible)

    lines.push({
      ...item,
      code,
      description,
      category,
      qty,
      unitPrice,
      lineBase,
      vatExempt,
      vatRule: vatExempt ? 'VAT-exempt (NIRC Sec. 109(G))' : `${roundPercent(vatRate * 100)}% VAT (elective cosmetic)`,
      lineVat,
      lineGross,
      hmoEligible,
      philHealthEligible
    })

    baseTotal = roundMoney(baseTotal + lineBase)
    if (vatExempt) vatExemptBaseTotal = roundMoney(vatExemptBaseTotal + lineBase)
    else vatableBaseTotal = roundMoney(vatableBaseTotal + lineBase)
    vatTotal = roundMoney(vatTotal + lineVat)
    grossTotal = roundMoney(grossTotal + lineGross)
  }

  return {
    lines,
    totals: {
      lineCount: lines.length,
      baseTotal,
      vatExemptBaseTotal,
      vatableBaseTotal,
      vatTotal,
      grossTotal,
      vatRatePercent: roundPercent(vatRate * 100)
    }
  }
}

/**
 * Validates an HMO Letter of Authorization (LOA) for provider support, active status,
 * missing reference, expiry date, and remaining annual benefit cap.
 */
export function validateLoa(loa, serviceDate, providerCaps = DEFAULT_HMO_CAPS) {
  const visitDate = dated(serviceDate, 'Service date')

  if (!loa || typeof loa !== 'object') {
    return { valid: false, reason: 'Missing HMO LOA record', availableCap: 0, annualCap: 0 }
  }

  const loaNumber = text(loa.loaNumber)

  if (!loaNumber) {
    return { valid: false, reason: 'Missing LOA reference number', availableCap: 0, annualCap: 0 }
  }

  const providerRaw = text(loa.provider)
  const providerKey = providerRaw.toUpperCase()
  const capMap = new Map(
    Object.entries(providerCaps ?? DEFAULT_HMO_CAPS).map(([key, value]) => [key.toUpperCase(), nonNegativeAmount(value, key + ' cap')])
  )

  if (!providerKey || !capMap.has(providerKey)) {
    return { valid: false, reason: 'Unsupported HMO provider: ' + (providerRaw || 'unknown'), loaNumber, availableCap: 0, annualCap: 0 }
  }

  const status = text(loa.status || 'active').toLowerCase()

  if (status !== 'active' && status !== 'approved') {
    return { valid: false, reason: `LOA ${loaNumber} is not active (status: ${status})`, loaNumber, provider: providerRaw, availableCap: 0, annualCap: 0 }
  }

  if (!text(loa.validUntil)) {
    return { valid: false, reason: `LOA ${loaNumber} is missing its expiry date`, loaNumber, provider: providerRaw, availableCap: 0, annualCap: 0 }
  }

  const validUntil = dated(loa.validUntil, 'LOA ' + loaNumber + ' validUntil')

  if (validUntil < visitDate) {
    return {
      valid: false,
      reason: `LOA ${loaNumber} expired on ${validUntil} before service date ${visitDate}`,
      loaNumber,
      provider: providerRaw,
      validUntil,
      availableCap: 0,
      annualCap: 0
    }
  }

  const defaultCap = capMap.get(providerKey)
  const annualCap = loa.annualCap !== undefined ? nonNegativeAmount(loa.annualCap, 'Annual cap for ' + loaNumber) : defaultCap
  const usedBeforeVisit = nonNegativeAmount(loa.usedBeforeVisit ?? 0, 'Used benefit for ' + loaNumber)
  const availableCap = roundMoney(Math.max(0, annualCap - usedBeforeVisit))

  return {
    valid: true,
    reason: '',
    loaNumber,
    provider: providerRaw,
    memberId: text(loa.memberId),
    validUntil,
    annualCap,
    usedBeforeVisit,
    availableCap
  }
}

/**
 * Applies a validated HMO LOA against eligible non-cosmetic dental lines.
 * Cosmetic exclusions and non-PhilHealth elective procedures always stay on patient balance.
 */
export function applyHmoCoverage(invoiceResult, loa, serviceDate, providerCaps = DEFAULT_HMO_CAPS) {
  const loaCheck = validateLoa(loa, serviceDate, providerCaps)
  let remainingCap = loaCheck.valid ? loaCheck.availableCap : 0
  let hmoCoveredTotal = 0
  let patientBalance = 0

  const coveredLines = (invoiceResult?.lines ?? []).map(line => {
    const eligible = loaCheck.valid && Boolean(line.hmoEligible) && line.category !== 'cosmetic'
    const hmoCovered = eligible ? roundMoney(Math.min(line.lineGross, remainingCap)) : 0
    const patientDue = roundMoney(line.lineGross - hmoCovered)
    const exclusionReason = !line.hmoEligible
      ? 'Excluded: elective cosmetic aesthetics (not covered by HMO or PhilHealth)'
      : !loaCheck.valid
        ? `Not covered: ${loaCheck.reason}`
        : hmoCovered < line.lineGross
          ? 'Partial cap reached; remainder billed to patient'
          : ''

    remainingCap = roundMoney(remainingCap - hmoCovered)
    hmoCoveredTotal = roundMoney(hmoCoveredTotal + hmoCovered)
    patientBalance = roundMoney(patientBalance + patientDue)

    return {
      ...line,
      hmoCovered,
      patientDue,
      exclusionReason
    }
  })

  return {
    loa: {
      ...loaCheck,
      coveredThisVisit: hmoCoveredTotal,
      capRemainingAfterVisit: roundMoney(remainingCap)
    },
    lines: coveredLines,
    totals: {
      ...invoiceResult.totals,
      hmoCoveredTotal,
      patientBalance,
      philHealthCoveredTotal: 0
    }
  }
}

/**
 * Detects duplicate QuickBooks Online invoices by exact invoice number,
 * exact patient + invoice number, or same patient + visit date + gross amount.
 */
export function findDuplicateInvoices(incomingInvoices, existingInvoices = []) {
  const seenNumbers = new Map()
  const seenPatientVisitAmt = new Map()

  for (const row of existingInvoices) {
    const invKey = normalizeKey(row.invoiceNumber || row.DocNumber)
    const patientKey = normalizeKey(row.patientId)
    const visitDate = text(row.visitDate || row.TxnDate)
    const gross = roundMoney(Number(row.grossTotal ?? row.TotalAmt ?? 0))
    const label = text(row.qboId) || text(row.invoiceNumber) || text(row.DocNumber) || 'existing QBO invoice'

    if (invKey) seenNumbers.set(invKey, label)
    if (patientKey && visitDate && gross > 0) {
      seenPatientVisitAmt.set(patientKey + '|' + visitDate + '|' + gross.toFixed(2), label)
    }
  }

  const uniqueInvoices = []
  const duplicates = []

  for (const inv of incomingInvoices ?? []) {
    const invoiceNumber = text(inv.invoiceNumber)
    const patientId = text(inv.patientId)
    const visitDate = dated(inv.visitDate, 'Invoice ' + (invoiceNumber || patientId))
    const grossTotal = nonNegativeAmount(inv.grossTotal, 'Gross total for ' + invoiceNumber)

    if (!invoiceNumber) throw new Error('An invoice is missing its invoiceNumber')
    if (!patientId) throw new Error('Invoice ' + invoiceNumber + ' is missing its patientId')

    const invKey = normalizeKey(invoiceNumber)
    const amtKey = normalizeKey(patientId) + '|' + visitDate + '|' + grossTotal.toFixed(2)

    if (seenNumbers.has(invKey)) {
      duplicates.push({
        ...inv,
        invoiceNumber,
        patientId,
        visitDate,
        grossTotal,
        duplicateOf: seenNumbers.get(invKey),
        reason: 'Exact invoice number already exists in QuickBooks Online'
      })
      continue
    }

    if (seenPatientVisitAmt.has(amtKey)) {
      duplicates.push({
        ...inv,
        invoiceNumber,
        patientId,
        visitDate,
        grossTotal,
        duplicateOf: seenPatientVisitAmt.get(amtKey),
        reason: 'Same patient, visit date, and gross amount already posted'
      })
      continue
    }

    seenNumbers.set(invKey, invoiceNumber)
    seenPatientVisitAmt.set(amtKey, invoiceNumber)
    uniqueInvoices.push({ ...inv, invoiceNumber, patientId, visitDate, grossTotal })
  }

  return { uniqueInvoices, duplicates }
}

/** Builds verified facts and numeric allowlists for the patient billing statement AI agent. */
export function buildBillingFacts({ patient, coverageResult, duplicateResult }) {
  const facts = {
    clinic: 'Kalinaw Dental & Aesthetics',
    patientName: text(patient.name),
    patientId: text(patient.patientId),
    visitDate: text(patient.visitDate),
    lines: coverageResult.lines.map(line => ({
      code: line.code,
      description: line.description,
      lineBase: line.lineBase,
      vatExempt: line.vatExempt,
      lineVat: line.lineVat,
      lineGross: line.lineGross,
      hmoCovered: line.hmoCovered,
      patientDue: line.patientDue,
      philHealthEligible: line.philHealthEligible
    })),
    loa: coverageResult.loa,
    totals: coverageResult.totals,
    duplicateCount: duplicateResult?.duplicates?.length ?? 0
  }

  const allowedPesos = [
    ...new Set([
      ...coverageResult.lines.flatMap(line => [line.unitPrice, line.lineBase, line.lineVat, line.lineGross, line.hmoCovered, line.patientDue]),
      coverageResult.totals.baseTotal,
      coverageResult.totals.vatExemptBaseTotal,
      coverageResult.totals.vatableBaseTotal,
      coverageResult.totals.vatTotal,
      coverageResult.totals.grossTotal,
      coverageResult.totals.hmoCoveredTotal,
      coverageResult.totals.patientBalance,
      coverageResult.loa.annualCap,
      coverageResult.loa.availableCap,
      coverageResult.loa.coveredThisVisit,
      coverageResult.loa.capRemainingAfterVisit,
      0
    ])
  ]

  const allowedPercents = [...new Set([coverageResult.totals.vatRatePercent])]

  return { facts, allowedPesos, allowedPercents }
}

/** Verifies every Peso amount and percentage in AI patient statement notes matches computed facts. */
export function verifyBillingStatementNumbers(statement, allowedPesos, allowedPercents = []) {
  const fields = [
    statement?.headline ?? '',
    statement?.summary ?? '',
    ...(Array.isArray(statement?.lineNotes) ? statement.lineNotes : []),
    ...(Array.isArray(statement?.disclosures) ? statement.disclosures : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

  for (const match of combined.matchAll(PESO)) {
    const raw = match[0].trim()
    const amount = Number(match[1].replace(/,/g, ''))
    const ok = allowedPesos.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified Peso amount ' + raw + ' is not in the billing records')
  }

  for (const match of combined.matchAll(PERCENT)) {
    const raw = match[0].trim()
    const pct = Number(match[1])
    const ok = allowedPercents.some(allowed => Math.abs(Math.abs(allowed) - pct) <= 0.1)

    if (!ok) problems.push('Unverified percentage ' + raw + ' is not in the billing records')
  }

  return problems.join('; ')
}
