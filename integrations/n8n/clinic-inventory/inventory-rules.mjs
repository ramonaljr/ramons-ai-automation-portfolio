/**
 * Dental supply par-level reorder math, lot expiry quarantine classification,
 * and PO numeric verification rules for Kalinaw Dental & Aesthetics (BGC, Taguig).
 * Plain JavaScript, deterministic checks, no AI calls.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const PESO = /-?(?:₱|PHP\s*)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi
const MS_PER_DAY = 86400000

const text = value => String(value ?? '').trim()
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100

const parseDateMs = (value, where) => {
  const clean = text(value)

  if (!DATE.test(clean)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + value)

  const parsed = new Date(clean + 'T00:00:00Z')

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== clean) {
    throw new Error(where + ' has a date that is not real: ' + value)
  }

  return parsed.getTime()
}

const nonNegativeNumber = (value, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isFinite(number) || number < 0) {
    throw new Error(what + ' is not a valid non-negative number')
  }

  return number
}

/** Calculates exact whole calendar days from referenceDate to expiryDate (negative if expired). */
export function daysUntilExpiry(expiryDate, referenceDate) {
  const refMs = parseDateMs(referenceDate, 'Reference date')
  const expMs = parseDateMs(expiryDate, 'Expiry date')

  return Math.round((expMs - refMs) / MS_PER_DAY)
}

/**
 * Classifies a supply lot by remaining shelf life:
 * - <= 0 days: QUARANTINE (expired)
 * - 1..30 days: QUARANTINE (expiring within 30 days)
 * - 31..60 days: USE_FIRST (FEFO priority window)
 * - > 60 days: OK
 */
export function classifyExpiryStatus(days) {
  if (days <= 0) return 'QUARANTINE'
  if (days <= 30) return 'QUARANTINE'
  if (days <= 60) return 'USE_FIRST'

  return 'OK'
}

/**
 * Evaluates on-hand vs par stock and lot expiry dates as of referenceDate.
 * Supplier pricing is VAT-inclusive.
 */
export function evaluateInventory(items, referenceDate) {
  parseDateMs(referenceDate, 'Reference date')

  const evaluated = []
  let totalReorderPo = 0
  let reorderItemCount = 0
  let quarantineLots = 0
  let useFirstLots = 0

  for (const item of items ?? []) {
    const sku = text(item.sku)
    const name = text(item.name)
    const lotNumber = text(item.lotNumber)

    if (!name) throw new Error('An inventory item is missing its name')
    if (!lotNumber) throw new Error('Item ' + name + ' is missing its lotNumber')

    const onHand = nonNegativeNumber(item.onHand, 'On-hand qty for ' + name)
    const parLevel = nonNegativeNumber(item.parLevel, 'Par level for ' + name)
    const unitCost = roundMoney(nonNegativeNumber(item.unitCost, 'Unit cost for ' + name))
    const reorderQty = onHand < parLevel ? Math.ceil(parLevel - onHand) : 0
    const stockStatus = reorderQty > 0 ? 'REORDER' : 'OK'
    const linePoTotal = roundMoney(reorderQty * unitCost)

    const daysLeft = daysUntilExpiry(item.expiryDate, referenceDate)
    const expiryStatus = classifyExpiryStatus(daysLeft)
    const isExpired = daysLeft <= 0

    if (reorderQty > 0) reorderItemCount += 1
    if (expiryStatus === 'QUARANTINE') quarantineLots += 1
    if (expiryStatus === 'USE_FIRST') useFirstLots += 1
    totalReorderPo = roundMoney(totalReorderPo + linePoTotal)

    evaluated.push({
      ...item,
      sku,
      name,
      lotNumber,
      onHand,
      parLevel,
      unitCost,
      reorderQty,
      stockStatus,
      linePoTotal,
      daysUntilExpiry: daysLeft,
      isExpired,
      expiryStatus
    })
  }

  return {
    referenceDate: text(referenceDate),
    items: evaluated,
    poLines: evaluated.filter(item => item.reorderQty > 0),
    quarantineItems: evaluated.filter(item => item.expiryStatus === 'QUARANTINE'),
    useFirstItems: evaluated.filter(item => item.expiryStatus === 'USE_FIRST'),
    summary: {
      skuCount: evaluated.length,
      reorderItemCount,
      quarantineLots,
      useFirstLots,
      totalReorderPo,
      pricingBasis: 'VAT-inclusive supplier pricing'
    }
  }
}

/** Builds verified facts and numeric allowlists for the supplier PO & alert AI agents. */
export function buildInventoryFacts(evaluation) {
  const allowedPesos = [
    ...new Set([
      ...evaluation.items.flatMap(item => [item.unitCost, item.linePoTotal]),
      evaluation.summary.totalReorderPo,
      0
    ])
  ]

  return {
    facts: {
      clinic: 'Kalinaw Dental & Aesthetics',
      referenceDate: evaluation.referenceDate,
      items: evaluation.items.map(item => ({
        sku: item.sku,
        name: item.name,
        lotNumber: item.lotNumber,
        onHand: item.onHand,
        parLevel: item.parLevel,
        reorderQty: item.reorderQty,
        unitCost: item.unitCost,
        linePoTotal: item.linePoTotal,
        expiryDate: item.expiryDate,
        daysUntilExpiry: item.daysUntilExpiry,
        expiryStatus: item.expiryStatus
      })),
      summary: evaluation.summary
    },
    allowedPesos
  }
}

/** Verifies every Peso amount in AI PO/alert notes matches the computed inventory sheet. */
export function verifyInventoryNotesNumbers(notes, allowedPesos) {
  const fields = [
    notes?.headline ?? '',
    notes?.summary ?? '',
    ...(Array.isArray(notes?.poLines) ? notes.poLines : []),
    ...(Array.isArray(notes?.expiryAlerts) ? notes.expiryAlerts : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

  for (const match of combined.matchAll(PESO)) {
    const raw = match[0].trim()
    const amount = Number(match[1].replace(/,/g, ''))
    const ok = allowedPesos.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified Peso amount ' + raw + ' is not in the inventory PO sheet')
  }

  return problems.join('; ')
}
