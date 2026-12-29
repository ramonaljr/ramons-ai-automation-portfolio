import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  addBusinessDays,
  arrivalDay,
  birDeadlinesForQuarter,
  buildAdvisoryDraft,
  checkAdvisoryReply,
  checkQuerySummary,
  compareTaxRegimes,
  findClient,
  nextWeekday
} from './advisory-rules.mjs'

const sample = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))
const client = findClient(sample.clients, sample.request.clientCode)

const goodReply = {
  subject: 'Q3 EAR cap rules, BIR deadlines, and review call',
  body:
    'Hi Marco, under RR 10-2002 the EAR cap for sellers of goods is 0.50% of net sales (1.00% for services). Under the EOPT Act (RA 11976), only valid VAT Sales Invoices qualify for 12% input VAT. Please find your upcoming 2550Q, 1601-EQ, 0619-E, and 1702Q filing deadlines and proposed weekday review call below.',
  citedTopics: [
    'RR 10-2002 EAR Cap',
    'BIR Form 2550Q (VAT)',
    'BIR Form 0619-E & 1601-EQ (EWT)',
    'BIR Form 1702Q (CREATE Act RCIT / MCIT)'
  ],
  openQuestions: []
}

const goodSummary = {
  summary: 'Half of recent client queries ask about EOPT VAT Sales Invoice rules, followed by EAR meal caps and CREATE Act 1702Q RCIT vs MCIT.',
  topics: [
    { topic: 'EOPT VAT Sales Invoice rules', count: 3 },
    { topic: 'EAR meal cap (RR 10-2002)', count: 2 },
    { topic: '1702Q MSME RCIT vs MCIT', count: 1 }
  ],
  suggestedUpdates: ['Attach a one-page EOPT VAT Sales Invoice checklist to the monthly close email.']
}

test('findClient locates Harbourline Roasters Inc. regardless of case or spaces', () => {
  const found = findClient(sample.clients, ' af-2026-001 ')

  assert.equal(found.company, 'Harbourline Roasters Inc.')
  assert.equal(found.email, 'marco@example.com')
  assert.throws(() => findClient(sample.clients, 'AF-9999'), /No client found/)
})

test('arrivalDay preserves the calendar day in Manila offset', () => {
  assert.equal(arrivalDay('2026-10-06T09:30:00+08:00'), '2026-10-06')
  assert.throws(() => arrivalDay(''), /missing a YYYY-MM-DD/)
})

test('weekday scheduling skips Saturdays and Sundays', () => {
  assert.equal(nextWeekday('2026-10-25'), '2026-10-26') // Sunday -> Monday
  assert.equal(nextWeekday('2026-10-31'), '2026-11-02') // Saturday -> Monday
  assert.equal(addBusinessDays('2026-10-06', 3), '2026-10-09') // Tue -> Fri
  assert.equal(addBusinessDays('2026-10-08', 3), '2026-10-13') // Thu -> Tue
})

test('birDeadlinesForQuarter computes 2550Q, 1601-EQ, 0619-E, and 1702Q with weekend roll', () => {
  const deadlines = birDeadlinesForQuarter('2026-09-30')

  assert.deepEqual(
    deadlines.map(d => [d.form, d.dueDate]),
    [
      ['BIR Form 2550Q', '2026-10-26'],
      ['BIR Form 1601-EQ + QAP', '2026-11-02'],
      ['BIR Form 0619-E', '2026-11-10'],
      ['BIR Form 1702Q', '2026-11-30']
    ]
  )
})

test('checkAdvisoryReply passes a grounded reply and blocks invented rates or audit guarantees', () => {
  assert.equal(checkAdvisoryReply(goodReply, sample.referenceGuide, sample.allowedRatesPercent), '')

  const badRate = {
    ...goodReply,
    body: goodReply.body + ' Your special tax rate is 15% this quarter.'
  }
  assert.match(checkAdvisoryReply(badRate, sample.referenceGuide, sample.allowedRatesPercent), /Unverified tax rate mentioned: 15%/)

  const auditGuarantee = {
    ...goodReply,
    body: goodReply.body + ' We guarantee zero BIR audit and your filing is audit-proof.'
  }
  const issues = checkAdvisoryReply(auditGuarantee, sample.referenceGuide, sample.allowedRatesPercent)

  assert.match(issues, /BIR audit guarantee claim/)
  assert.match(issues, /audit-proof claim/)

  const unknownTopic = {
    ...goodReply,
    citedTopics: ['Made-up Tax Amnesty']
  }
  assert.match(
    checkAdvisoryReply(unknownTopic, sample.referenceGuide, sample.allowedRatesPercent),
    /Unknown reference topic cited: Made-up Tax Amnesty/
  )
})

test('checkQuerySummary verifies exact topic counts from the query log', () => {
  assert.equal(checkQuerySummary(goodSummary, sample.queryLog), '')

  const wrongCount = {
    ...goodSummary,
    topics: [
      { topic: 'EOPT VAT Sales Invoice rules', count: 4 },
      { topic: 'EAR meal cap (RR 10-2002)', count: 2 },
      { topic: '1702Q MSME RCIT vs MCIT', count: 1 }
    ]
  }
  assert.match(checkQuerySummary(wrongCount, sample.queryLog), /EOPT VAT Sales Invoice rules: log has 3, summary has 4/)

  const missingTopic = {
    ...goodSummary,
    topics: [
      { topic: 'EOPT VAT Sales Invoice rules', count: 3 },
      { topic: 'EAR meal cap (RR 10-2002)', count: 2 }
    ]
  }
  assert.match(checkQuerySummary(missingTopic, sample.queryLog), /1702Q MSME RCIT vs MCIT: log has 1, summary has 0/)
})

test('buildAdvisoryDraft assembles the weekday call and BIR deadlines cleanly', () => {
  const reviewCallDate = addBusinessDays('2026-10-06', 3)
  const deadlines = birDeadlinesForQuarter('2026-09-30')
  const draft = buildAdvisoryDraft({ client, reply: goodReply, reviewCallDate, deadlines })

  assert.equal(draft.to, 'marco@example.com')
  assert.match(draft.body, /Friday 9 October 2026/)
  assert.match(draft.body, /BIR Form 2550Q: Monday 26 October 2026/)
  assert.match(draft.body, /BIR Form 1601-EQ \+ QAP: Monday 2 November 2026/)
})

test('compareTaxRegimes compares 8% flat vs Graduated OSD vs Itemized for individual under P3M', () => {
  const result = compareTaxRegimes(sample.consultantScenario.individual)

  assert.equal(result.exceedsVatThreshold, false)
  assert.match(result.salesTaxForm, /2551Q/)
  assert.equal(result.options.length, 3)
  assert.equal(result.lowestTaxRegime.regime, '8_percent_flat')
  assert.equal(result.lowestTaxRegime.totalTaxDue, 124000) // 8% * (1,800,000 - 250,000)
  assert.match(result.disclaimer, /Partner sign-off/)
})

test('compareTaxRegimes handles VAT threshold warning and corporate 20% MSME RCIT vs 2% MCIT', () => {
  const corp = compareTaxRegimes(sample.consultantScenario.corporation)

  assert.equal(corp.exceedsVatThreshold, true)
  assert.match(corp.salesTaxForm, /2550Q/)
  assert.equal(corp.isMsme, true)
  assert.equal(corp.rcitRate, 0.2)
  assert.equal(corp.rcitDue, 227200)
  assert.equal(corp.mcitDue, 102400)
  assert.equal(corp.applicableBasis, 'RCIT')

  const overThresholdIndividual = compareTaxRegimes({
    entityType: 'individual',
    annualGrossSales: 3500000,
    costOfSales: 1500000,
    operatingExpenses: 500000
  })

  assert.equal(overThresholdIndividual.exceedsVatThreshold, true)
  assert.equal(overThresholdIndividual.options.some(opt => opt.regime === '8_percent_flat'), false)
})
