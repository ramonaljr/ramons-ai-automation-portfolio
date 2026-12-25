/**
 * Bookkeeping & AP/AR deterministic rules for Alder & Finch Accounting (Philippines).
 * Covers duplicate bill detection, EOPT Act (RA 11976) VAT Sales Invoice input tax check,
 * BIR ATC expanded withholding tax (EWT) math, balanced QBO journal preview (DR = CR),
 * and Peso/percentage verification of AI coding and receipt notes. Plain JavaScript, no AI.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const PESO = /-?(?:₱|PHP\s*)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi
const PERCENT = /-?(\d+(?:\.\d+)?)\s*%/g

const text = value => String(value ?? '').trim()
const normalizeKey = value => text(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100
const roundPercent = value => Math.round((Number(value) + Number.EPSILON) * 10) / 10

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
 * Separates unique incoming bills from exact duplicates (already posted or repeated in batch)
 * and near-duplicates (same vendor, date, and gross amount).
 */
export function findDuplicateBills(incomingBills, existingBills = []) {
  const seenInvoiceKeys = new Map()
  const seenAmountKeys = new Map()

  for (const row of existingBills) {
    const vendorKey = normalizeKey(row.vendor)
    const invKey = normalizeKey(row.invoiceNumber)
    const date = text(row.billDate)
    const gross = roundMoney(Number(row.grossAmount ?? 0))
    const label = text(row.billId) || text(row.invoiceNumber) || 'existing bill'

    if (vendorKey && invKey) seenInvoiceKeys.set(vendorKey + '|' + invKey, label)
    if (vendorKey && date && gross > 0) seenAmountKeys.set(vendorKey + '|' + date + '|' + gross.toFixed(2), label)
  }

  const uniqueBills = []
  const duplicates = []

  for (const bill of incomingBills ?? []) {
    const vendor = text(bill.vendor)
    const invoiceNumber = text(bill.invoiceNumber)
    const billDate = dated(bill.billDate, 'Bill ' + (invoiceNumber || vendor))
    const grossAmount = nonNegativeAmount(bill.grossAmount, 'Gross amount for ' + invoiceNumber)

    if (!vendor) throw new Error('A bill is missing its vendor name')
    if (!invoiceNumber) throw new Error('A bill from ' + vendor + ' is missing its invoice number')

    const invKey = normalizeKey(vendor) + '|' + normalizeKey(invoiceNumber)
    const amtKey = normalizeKey(vendor) + '|' + billDate + '|' + grossAmount.toFixed(2)

    if (seenInvoiceKeys.has(invKey)) {
      duplicates.push({
        ...bill,
        billDate,
        grossAmount,
        duplicateOf: seenInvoiceKeys.get(invKey),
        reason: 'Exact vendor and invoice number match'
      })
      continue
    }

    if (seenAmountKeys.has(amtKey)) {
      duplicates.push({
        ...bill,
        billDate,
        grossAmount,
        duplicateOf: seenAmountKeys.get(amtKey),
        reason: 'Same vendor, bill date, and gross amount'
      })
      continue
    }

    seenInvoiceKeys.set(invKey, invoiceNumber)
    seenAmountKeys.set(amtKey, invoiceNumber)
    uniqueBills.push({ ...bill, vendor, invoiceNumber, billDate, grossAmount })
  }

  return { uniqueBills, duplicates }
}

/**
 * Enforces EOPT Act (RA 11976) input VAT invoice validity and calculates BIR ATC withholding (EWT).
 * Non-VAT receipts earn P0 creditable input VAT; any claimed VAT on them is tracked as disallowed.
 */
export function checkEoptVatAndAtc(bills, atcTable, { vatRate = 0.12 } = {}) {
  if (!Number.isFinite(vatRate) || vatRate <= 0 || vatRate > 0.5) {
    throw new Error('The VAT rate must be above 0 and no more than 0.5')
  }

  const atcMap = new Map()

  for (const row of atcTable ?? []) {
    const code = text(row.code).toUpperCase()

    if (!code) continue

    const rate = Number(row.rate)

    if (!Number.isFinite(rate) || rate < 0 || rate > 0.5) {
      throw new Error('ATC ' + code + ' has an invalid withholding rate')
    }

    atcMap.set(code, { code, description: text(row.description), rate })
  }

  const checkedBills = []
  let totalGross = 0
  let totalNetExVat = 0
  let totalValidInputVat = 0
  let totalDisallowedInputVat = 0
  let totalEwt = 0
  let totalNetPayable = 0

  for (const bill of bills ?? []) {
    const invoiceNumber = text(bill.invoiceNumber)
    const grossAmount = nonNegativeAmount(bill.grossAmount, 'Gross amount for ' + invoiceNumber)
    const claimedInputVat = nonNegativeAmount(bill.claimedInputVat ?? 0, 'Claimed input VAT for ' + invoiceNumber)
    const atcCode = text(bill.atcCode || 'NONE').toUpperCase()

    if (!atcMap.has(atcCode)) {
      throw new Error('Unknown BIR ATC code ' + atcCode + ' on bill ' + invoiceNumber)
    }

    const atc = atcMap.get(atcCode)
    const vatInvoice = Boolean(bill.vatInvoice)
    let netExVat
    let validInputVat
    let disallowedInputVat

    if (vatInvoice) {
      netExVat = roundMoney(grossAmount / (1 + vatRate))
      validInputVat = roundMoney(grossAmount - netExVat)
      disallowedInputVat = claimedInputVat > validInputVat ? roundMoney(claimedInputVat - validInputVat) : 0
    } else {
      netExVat = grossAmount
      validInputVat = 0
      disallowedInputVat = claimedInputVat
    }

    const ewtAmount = roundMoney(netExVat * atc.rate)
    const netPayable = roundMoney(grossAmount - ewtAmount)

    checkedBills.push({
      ...bill,
      grossAmount,
      netExVat,
      claimedInputVat,
      validInputVat,
      disallowedInputVat,
      eoptCompliant: vatInvoice || claimedInputVat === 0,
      atcCode,
      atcRatePercent: roundPercent(atc.rate * 100),
      ewtAmount,
      netPayable
    })

    totalGross = roundMoney(totalGross + grossAmount)
    totalNetExVat = roundMoney(totalNetExVat + netExVat)
    totalValidInputVat = roundMoney(totalValidInputVat + validInputVat)
    totalDisallowedInputVat = roundMoney(totalDisallowedInputVat + disallowedInputVat)
    totalEwt = roundMoney(totalEwt + ewtAmount)
    totalNetPayable = roundMoney(totalNetPayable + netPayable)
  }

  return {
    checkedBills,
    totals: {
      billCount: checkedBills.length,
      totalGross,
      totalNetExVat,
      totalValidInputVat,
      totalDisallowedInputVat,
      totalEwt,
      totalNetPayable,
      vatRatePercent: roundPercent(vatRate * 100)
    }
  }
}

/**
 * Validates Chart of Accounts mappings and builds balanced double-entry journal preview lines.
 * Throws if any bill uses an unknown account code or if total debits do not equal total credits.
 */
export function buildLedgerSyncBatch(checkedBills, chartOfAccounts) {
  const accounts = new Map()

  for (const row of chartOfAccounts ?? []) {
    const code = text(row.code)

    if (code) accounts.set(code, text(row.name))
  }

  const journalLines = []
  let totalDebits = 0
  let totalCredits = 0

  for (const bill of checkedBills ?? []) {
    const accountCode = text(bill.accountCode)

    if (!accounts.has(accountCode)) {
      throw new Error('Unknown account code ' + accountCode + ' on bill ' + text(bill.invoiceNumber))
    }

    const billDebits = roundMoney(bill.netExVat + bill.validInputVat)
    const billCredits = roundMoney(bill.ewtAmount + bill.netPayable)

    if (Math.abs(billDebits - billCredits) > 0.01) {
      throw new Error('Journal out of balance on bill ' + text(bill.invoiceNumber))
    }

    journalLines.push({
      invoiceNumber: bill.invoiceNumber,
      accountCode,
      accountName: accounts.get(accountCode),
      debit: bill.netExVat,
      credit: 0
    })

    if (bill.validInputVat > 0) {
      journalLines.push({
        invoiceNumber: bill.invoiceNumber,
        accountCode: '1150',
        accountName: accounts.get('1150') || 'Creditable Input VAT',
        debit: bill.validInputVat,
        credit: 0
      })
    }

    if (bill.ewtAmount > 0) {
      journalLines.push({
        invoiceNumber: bill.invoiceNumber,
        accountCode: '2110',
        accountName: accounts.get('2110') || 'Withholding Tax Payable (EWT)',
        debit: 0,
        credit: bill.ewtAmount
      })
    }

    journalLines.push({
      invoiceNumber: bill.invoiceNumber,
      accountCode: '2010',
      accountName: accounts.get('2010') || 'Accounts Payable',
      debit: 0,
      credit: bill.netPayable
    })

    totalDebits = roundMoney(totalDebits + billDebits)
    totalCredits = roundMoney(totalCredits + billCredits)
  }

  return {
    journalLines,
    totalDebits,
    totalCredits,
    balanced: Math.abs(totalDebits - totalCredits) <= 0.01,
    difference: roundMoney(totalDebits - totalCredits)
  }
}

/** Builds verified facts and numeric allowlists for the coding & receipt notes AI agent. */
export function buildBookkeepingFacts({ client, duplicateResult, eoptResult, syncBatch }) {
  const facts = {
    firm: 'Alder & Finch Accounting',
    companyName: text(client.companyName),
    period: text(client.period),
    uniqueBillCount: duplicateResult.uniqueBills.length,
    duplicateCount: duplicateResult.duplicates.length,
    duplicates: duplicateResult.duplicates.map(dup => ({
      vendor: dup.vendor,
      invoiceNumber: dup.invoiceNumber,
      grossAmount: dup.grossAmount,
      duplicateOf: dup.duplicateOf,
      reason: dup.reason
    })),
    bills: eoptResult.checkedBills.map(bill => ({
      vendor: bill.vendor,
      invoiceNumber: bill.invoiceNumber,
      docType: bill.docType,
      accountCode: bill.accountCode,
      atcCode: bill.atcCode,
      atcRatePercent: bill.atcRatePercent,
      grossAmount: bill.grossAmount,
      netExVat: bill.netExVat,
      validInputVat: bill.validInputVat,
      disallowedInputVat: bill.disallowedInputVat,
      ewtAmount: bill.ewtAmount,
      netPayable: bill.netPayable
    })),
    totals: eoptResult.totals,
    journalBalanced: syncBatch.balanced,
    totalDebits: syncBatch.totalDebits,
    totalCredits: syncBatch.totalCredits
  }

  const allowedPesos = [
    ...new Set([
      ...duplicateResult.duplicates.map(dup => roundMoney(dup.grossAmount)),
      ...eoptResult.checkedBills.flatMap(bill => [
        bill.grossAmount,
        bill.netExVat,
        bill.claimedInputVat,
        bill.validInputVat,
        bill.disallowedInputVat,
        bill.ewtAmount,
        bill.netPayable
      ]),
      eoptResult.totals.totalGross,
      eoptResult.totals.totalNetExVat,
      eoptResult.totals.totalValidInputVat,
      eoptResult.totals.totalDisallowedInputVat,
      eoptResult.totals.totalEwt,
      eoptResult.totals.totalNetPayable,
      syncBatch.totalDebits,
      syncBatch.totalCredits,
      0
    ])
  ]

  const allowedPercents = [
    ...new Set([
      eoptResult.totals.vatRatePercent,
      ...eoptResult.checkedBills.map(bill => bill.atcRatePercent)
    ])
  ]

  return { facts, allowedPesos, allowedPercents }
}

/** Verifies every Peso amount and percentage in AI coding notes matches computed bookkeeping facts. */
export function verifyCodingNotesNumbers(notes, allowedPesos, allowedPercents = []) {
  const fields = [
    notes?.headline ?? '',
    notes?.summary ?? '',
    ...(Array.isArray(notes?.codingNotes) ? notes.codingNotes : []),
    ...(Array.isArray(notes?.watchItems) ? notes.watchItems : [])
  ]
  const combined = fields.map(value => String(value ?? '')).join('\n')
  const problems = []

  for (const match of combined.matchAll(PESO)) {
    const raw = match[0].trim()
    const amount = Number(match[1].replace(/,/g, ''))
    const ok = allowedPesos.some(allowed => Math.abs(Math.abs(allowed) - amount) <= 0.01)

    if (!ok) problems.push('Unverified Peso amount ' + raw + ' is not in the bookkeeping records')
  }

  for (const match of combined.matchAll(PERCENT)) {
    const raw = match[0].trim()
    const pct = Number(match[1])
    const ok = allowedPercents.some(allowed => Math.abs(Math.abs(allowed) - pct) <= 0.1)

    if (!ok) problems.push('Unverified percentage ' + raw + ' is not in the bookkeeping records')
  }

  return problems.join('; ')
}
