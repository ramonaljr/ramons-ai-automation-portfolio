import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  checkPeriodCompleteness,
  computeWithholdingSuppliers,
  runCrossFormReconciliation,
  runPeriodEndClose
} from './period-close-rules.mjs'

const sample = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('completeness gate blocks Open period or missing payee TINs', () => {
  const openBooks = structuredClone(sample.clients.harbourline)
  openBooks.clientProfile.periodStatus = 'Open'
  openBooks.ewtLines[0].payeeTin = ''

  const check = checkPeriodCompleteness(openBooks, { period: '2026-Q3', periodType: 'quarter' })

  assert.equal(check.ready, false)
  assert.ok(check.blockers.some(b => /Ready_for_Close/.test(b)))
  assert.ok(check.blockers.some(b => /Missing or invalid payee TIN/.test(b)))
})

test('month-end close emits 1601-C + 0619-E for month 1/2 and skips 0619-E on month 3/6/9/12', () => {
  const month7 = runPeriodEndClose(sample.clients.harbourline, {
    period: '2026-07',
    periodType: 'month',
    month: '2026-07',
    monthNumber: 7,
    taxRules: sample.taxRules,
    atcRates: sample.atcRates
  })

  assert.equal(month7.ready, true)
  assert.equal(month7.birForms.withholdingComp.form, 'BIR Form 1601-C')
  assert.equal(month7.birForms.withholdingComp.totalTaxWithheld, 2600)
  assert.equal(month7.birForms.ewtSuppliers.form, 'BIR Form 0619-E')
  assert.equal(month7.birForms.ewtSuppliers.skipped, false)
  assert.equal(month7.birForms.ewtSuppliers.totalWithheld, 4000)

  const month9 = computeWithholdingSuppliers(sample.clients.harbourline.ewtLines, sample.atcRates, {
    period: '2026-09',
    periodType: 'month',
    monthNumber: 9
  })

  assert.equal(month9.skipped, true)
  assert.match(month9.skippedReason, /1601-EQ/)
})

test('quarter-end close for VAT corp (Harbourline) generates all BIR forms + FS + Notes 1-11 + tie-out', () => {
  const result = runPeriodEndClose(sample.clients.harbourline, {
    period: '2026-Q3',
    periodType: 'quarter',
    periodEnd: '2026-09-30',
    taxRules: sample.taxRules,
    atcRates: sample.atcRates
  })

  assert.equal(result.ready, true)
  assert.equal(result.allChecksPassed, true)
  assert.equal(result.birForms.withholdingComp.form, 'BIR Form 1601-C')
  assert.equal(result.birForms.withholdingComp.totalTaxWithheld, 7800)
  assert.equal(result.birForms.ewtSuppliers.form, 'BIR Form 1601-EQ + QAP')
  assert.equal(result.birForms.ewtSuppliers.totalWithheld, 19000)
  assert.equal(result.birForms.withholdingFinal.form, 'BIR Form 1601-FQ')
  assert.equal(result.birForms.withholdingFinal.totalWithheld, 10000)
  assert.equal(result.birForms.salesTax.form, 'BIR Form 2550Q')
  assert.equal(result.birForms.salesTax.netVatPayable, 156000)
  assert.equal(result.birForms.salesTax.disallowedInputVat, 4800)
  assert.equal(result.birForms.earCap.disallowed, 69000)
  assert.equal(result.birForms.incomeTax.form, 'BIR Form 1702Q')
  assert.equal(result.fsPack.notesToFs.length, 11)
  assert.equal(result.fsPack.auditReportDraft.auditReport.status, 'DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW')
})

test('quarter-end close for Non-VAT individual (Manila Bean) generates 2551Q 3%, 1601-C, and 1701Q', () => {
  const result = runPeriodEndClose(sample.clients.manilaBean, {
    period: '2026-Q3',
    periodType: 'quarter',
    periodEnd: '2026-09-30',
    taxRules: sample.taxRules,
    atcRates: sample.atcRates
  })

  assert.equal(result.ready, true)
  assert.equal(result.allChecksPassed, true)
  assert.equal(result.birForms.salesTax.form, 'BIR Form 2551Q')
  assert.equal(result.birForms.salesTax.percentageTaxDue, 13500) // 3% of 450,000
  assert.equal(result.birForms.salesTax.vatThresholdWarning, false)
  assert.equal(result.birForms.incomeTax.form, 'BIR Form 1701Q')
  assert.equal(result.birForms.incomeTax.netIncomeTaxPayable, 0) // 8% * (450k - 250k) = 16k less 16k prior paid
  assert.equal(result.fsPack.auditReportDraft.requiresAuditedFs, false)

  // Over threshold warning check
  const highSales = structuredClone(sample.clients.manilaBean)
  highSales.salesLedger[0].vatableNet = 1000000
  const over = runPeriodEndClose(highSales, {
    period: '2026-Q3',
    periodType: 'quarter',
    periodEnd: '2026-09-30',
    taxRules: sample.taxRules,
    atcRates: sample.atcRates
  })

  assert.equal(over.birForms.salesTax.vatThresholdWarning, true)
})

test('year-end close generates 1604-C/2316, 1604-E, 1702-RT, Annual FS, Notes 1-11, SMR, and Draft Audit Report', () => {
  const result = runPeriodEndClose(sample.clients.harbourline, {
    period: 'FY 2026',
    periodType: 'year',
    periodEnd: '2026-12-31',
    taxRules: sample.taxRules,
    atcRates: sample.atcRates
  })

  assert.equal(result.ready, true)
  assert.equal(result.birForms.withholdingComp.form, 'BIR Form 1604-C + Form 2316')
  assert.equal(result.birForms.withholdingComp.alphalist2316.length, 2)
  assert.equal(result.birForms.ewtSuppliers.form, 'BIR Form 1604-E')
  assert.equal(result.birForms.withholdingFinal.form, 'BIR Form 1604-F')
  assert.equal(result.birForms.incomeTax.form, 'BIR Form 1702-RT')
  assert.equal(result.fsPack.notesToFs.length, 11)
  assert.equal(result.fsPack.smr.status, 'Not yet signed or filed')
  assert.equal(result.fsPack.auditReportDraft.requiresAuditedFs, true)
  assert.equal(result.fsPack.auditReportDraft.auditReport.status, 'DRAFT_FOR_EXTERNAL_AUDITOR_CPA_REVIEW')
})

test('cross-form reconciliation catches injected revenue mismatch between 2550Q and FS Revenue', () => {
  const result = runPeriodEndClose(sample.clients.harbourline, {
    period: '2026-Q3',
    periodType: 'quarter',
    periodEnd: '2026-09-30',
    taxRules: sample.taxRules,
    atcRates: sample.atcRates
  })

  const tamperedBir = structuredClone(result.birForms)
  tamperedBir.salesTax.vatableSales = 3600000

  const checks = runCrossFormReconciliation(tamperedBir, result.fsPack)
  const salesCheck = checks.find(c => c.id === 'sales_tax_vs_fs_revenue')

  assert.equal(salesCheck.ok, false)
  assert.match(salesCheck.note, /Variance PHP 400000/)
})

test('generated Excel workbook templates are valid ZIP/OOXML with expected sheets and zero errors', () => {
  const specs = [
    {
      file: './templates/Firm_Masterlist_BIR_Rules.xlsx',
      sheets: ['Clients_Registry', 'ATC_Rates', 'Chart_of_Accounts', 'BIR_Deadlines']
    },
    {
      file: './templates/Client_Workbook_Template_FY2026.xlsx',
      sheets: [
        'Client_Profile',
        'Sales_Ledger',
        'Purchases_Expenses',
        'Payroll_Comp',
        'Final_WT_Ledger',
        'Opening_TB_Adjustments',
        'Period_Status',
        'Auto_BIR_Summary',
        'Auto_TB_and_FS',
        'Lookup_Rules'
      ]
    }
  ]

  for (const spec of specs) {
    const absPath = fileURLToPath(new URL(spec.file, import.meta.url))
    const bytes = readFileSync(absPath)

    // ZIP local file header magic bytes: PK\x03\x04
    assert.deepEqual([...bytes.subarray(0, 4)], [0x50, 0x4b, 0x03, 0x04], spec.file + ' must be a valid ZIP archive')

    const inspectJson = execFileSync(
      'python3',
      [
        '-c',
        [
          'import json, re, sys, zipfile',
          'p = sys.argv[1]',
          'with zipfile.ZipFile(p) as z:',
          '    wb = z.read("xl/workbook.xml").decode("utf-8")',
          '    names = re.findall(r\'<sheet name="([^"]+)"\', wb)',
          '    bad = []',
          '    for n in z.namelist():',
          '        if n.startswith("xl/worksheets/") and n.endswith(".xml"):',
          '            t = z.read(n).decode("utf-8")',
          '            for err in ("#REF!", "#NAME?", "#VALUE!", "\\u2014"):',
          '                if err in t:',
          '                    bad.append(n + ":" + err)',
          '    print(json.dumps({"sheets": names, "bad": bad}))'
        ].join('\n'),
        absPath
      ],
      { encoding: 'utf8' }
    )

    const parsed = JSON.parse(inspectJson)

    assert.deepEqual(parsed.sheets, spec.sheets, spec.file + ' sheets mismatch')
    assert.deepEqual(parsed.bad, [], spec.file + ' contains errors or em dashes')
  }
})
