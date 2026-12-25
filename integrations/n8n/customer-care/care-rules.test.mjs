import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  arrivalDay,
  buildDraftReply,
  checkFeedbackSummary,
  checkInDate,
  checkSupportReply,
  findInstall,
  longDate,
  warrantyReminders
} from './care-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))
const dana = findInstall(data.installs, 'BF-1042')

const goodSupportReply = {
  subject: 'Your Brightfold Solar warranty coverage (BF-1042)',
  body:
    'Hi Dana, your 10 kWh battery is covered by a 10-year battery warranty for manufacturing defects under normal residential use. Your hybrid inverter has a 5-year hardware warranty, and your solar panels have a 25-year performance and product warranty. We do not offer coverage beyond these guide terms.',
  citedCoverage: [
    { equipment: '10 kWh battery', years: 10 },
    { equipment: 'Hybrid inverter', years: 5 },
    { equipment: 'Solar panels', years: 25 }
  ],
  openQuestions: []
}

const goodFeedbackSummary = {
  summary: 'Half of recent homeowner questions ask about 10 kWh battery warranty length, followed by inverter warranty coverage and panel cleaning.',
  topics: [
    { topic: 'Battery warranty length', count: 3 },
    { topic: 'Inverter warranty coverage', count: 2 },
    { topic: 'Panel cleaning', count: 1 }
  ],
  suggestedUpdates: ['Add a clear 10-year battery warranty card to handover emails.']
}

test('an install is found by quote number regardless of case or spaces', () => {
  assert.deepEqual(findInstall(data.installs, ' bf-1042 '), {
    quoteNumber: 'BF-1042',
    name: 'Dana Whitlock',
    email: 'dana.whitlock@example.com',
    installDate: '2027-01-13',
    equipment: ['Solar panels', 'Hybrid inverter', '10 kWh battery']
  })
})

test('an unknown or duplicate install quote number stops the run', () => {
  assert.throws(() => findInstall(data.installs, 'BF-9999'), /No installed job has the quote number BF-9999/)
  assert.throws(
    () => findInstall([...data.installs, data.installs[0]], 'BF-1042'),
    /BF-1042 has more than one install row/
  )
})

test('arrival day keeps the calendar date in the form time zone', () => {
  assert.equal(arrivalDay('2026-12-28T23:45:00.000-05:00'), '2026-12-28')
  assert.equal(arrivalDay('2026-12-28T00:05:00.000+08:00'), '2026-12-28')
  assert.throws(() => arrivalDay(undefined), /date the form arrived/)
  assert.throws(() => arrivalDay('2026-02-30T10:00:00Z'), /invalid calendar date/)
})

test('a support reply citing only warranty guide coverage years passes', () => {
  assert.equal(checkSupportReply(goodSupportReply, data.warrantyGuide), '')
})

test('a support reply with wrong coverage years fails', () => {
  const bad = {
    ...goodSupportReply,
    body: 'Hi Dana, your 10 kWh battery is covered for 15 years.',
    citedCoverage: [{ equipment: '10 kWh battery', years: 15 }]
  }
  const result = checkSupportReply(bad, data.warrantyGuide)

  assert.match(result, /10 kWh battery: guide says 10 years, reply cited 15/)
  assert.match(result, /Unverified warranty term mentioned: 15 years/)
})

test('a support reply claiming lifetime warranty or full refund fails', () => {
  const lifetime = {
    ...goodSupportReply,
    body: 'Hi Dana, your battery has a lifetime warranty with a full refund if capacity drops.'
  }
  const result = checkSupportReply(lifetime, data.warrantyGuide)

  assert.match(result, /lifetime warranty claim/)
  assert.match(result, /full refund claim/)
})

test('a support reply with money-back promise or unknown equipment fails', () => {
  const bad = {
    ...goodSupportReply,
    body: 'We promise a money-back guarantee on your battery.',
    citedCoverage: [{ equipment: 'EV charger', years: 3 }]
  }
  const result = checkSupportReply(bad, data.warrantyGuide)

  assert.match(result, /money-back claim/)
  assert.match(result, /Unknown equipment cited: EV charger/)
})

test('a support reply without cited coverage fails', () => {
  const bad = { ...goodSupportReply, citedCoverage: [] }

  assert.match(checkSupportReply(bad, data.warrantyGuide), /cites no coverage/)
})

test('the 14-day check-in date stays on a weekday when it already is one', () => {
  // Wednesday 13 Jan 2027 + 14 days = Wednesday 27 Jan 2027
  assert.equal(checkInDate('2027-01-13'), '2027-01-27')
})

test('a 14-day check-in falling on Saturday or Sunday moves to Monday', () => {
  // Saturday 2 Jan 2027 + 14 days = Saturday 16 Jan -> Monday 18 Jan 2027
  assert.equal(checkInDate('2027-01-02'), '2027-01-18')
  // Sunday 3 Jan 2027 + 14 days = Sunday 17 Jan -> Monday 18 Jan 2027
  assert.equal(checkInDate('2027-01-03'), '2027-01-18')
})

test('invalid install date or check-in offset stops the run', () => {
  assert.throws(() => checkInDate('01/13/2027'), /YYYY-MM-DD/)
  assert.throws(() => checkInDate('2027-01-13', 0), /whole number of 1 or more/)
})

test('warranty reminders compute 5y inverter, 10y battery, and 25y panel dates', () => {
  assert.deepEqual(warrantyReminders(dana.installDate, dana.equipment, data.warrantyGuide), [
    { equipment: 'Hybrid inverter', years: 5, reminderDate: '2032-01-13' },
    { equipment: '10 kWh battery', years: 10, reminderDate: '2037-01-13' },
    { equipment: 'Solar panels', years: 25, reminderDate: '2052-01-13' }
  ])
})

test('warranty reminders clamp leap-day installs to 28 February in non-leap years', () => {
  assert.deepEqual(warrantyReminders('2028-02-29', ['Hybrid inverter'], data.warrantyGuide), [
    { equipment: 'Hybrid inverter', years: 5, reminderDate: '2033-02-28' }
  ])
})

test('warranty reminders deduplicate equipment and stop on unknown equipment', () => {
  const result = warrantyReminders('2027-01-13', ['10 kWh battery', '10 kWh battery'], data.warrantyGuide)

  assert.equal(result.length, 1)
  assert.throws(
    () => warrantyReminders('2027-01-13', ['Pool heater'], data.warrantyGuide),
    /No warranty guide entry for Pool heater/
  )
})

test('feedback summary passes when every topic count matches the question log', () => {
  assert.equal(checkFeedbackSummary(goodFeedbackSummary, data.questionLog), '')
})

test('feedback summary fails on wrong counts, missing topics, or invented topics', () => {
  const wrongCount = {
    ...goodFeedbackSummary,
    topics: [
      { topic: 'Battery warranty length', count: 4 },
      { topic: 'Inverter warranty coverage', count: 2 },
      { topic: 'Panel cleaning', count: 1 }
    ]
  }
  assert.match(checkFeedbackSummary(wrongCount, data.questionLog), /Battery warranty length: log has 3, summary has 4/)

  const missing = {
    ...goodFeedbackSummary,
    topics: [
      { topic: 'Battery warranty length', count: 3 },
      { topic: 'Inverter warranty coverage', count: 2 }
    ]
  }
  assert.match(checkFeedbackSummary(missing, data.questionLog), /Panel cleaning: log has 1, summary has 0/)

  const invented = {
    ...goodFeedbackSummary,
    topics: [
      ...goodFeedbackSummary.topics,
      { topic: 'Roof leak claim', count: 1 }
    ]
  }
  assert.match(checkFeedbackSummary(invented, data.questionLog), /Roof leak claim: log has 0, summary has 1/)
})

test('feedback summary rejects duplicate topics and empty summary text', () => {
  const duplicate = {
    summary: '',
    topics: [
      { topic: 'Battery warranty length', count: 3 },
      { topic: 'battery warranty length', count: 3 },
      { topic: 'Inverter warranty coverage', count: 2 },
      { topic: 'Panel cleaning', count: 1 }
    ]
  }
  const result = checkFeedbackSummary(duplicate, data.questionLog)

  assert.match(result, /summary text is empty/)
  assert.match(result, /listed more than once/)
})

test('buildDraftReply includes subject, check-in date, and warranty reminder dates', () => {
  const reminders = warrantyReminders(dana.installDate, dana.equipment, data.warrantyGuide)
  const checkIn = checkInDate(dana.installDate)
  const draft = buildDraftReply({
    name: dana.name,
    email: dana.email,
    quoteNumber: dana.quoteNumber,
    supportReply: goodSupportReply,
    checkIn,
    reminders
  })

  assert.equal(draft.to, 'dana.whitlock@example.com')
  assert.equal(draft.subject, goodSupportReply.subject)
  assert.match(draft.body, /Wednesday 27 January 2027/)
  assert.match(draft.body, /Hybrid inverter: 5 years \(2032-01-13\)/)
  assert.match(draft.body, /10 kWh battery: 10 years \(2037-01-13\)/)
  assert.match(draft.body, /Solar panels: 25 years \(2052-01-13\)/)
  assert.equal(longDate('2027-01-27'), 'Wednesday 27 January 2027')
})
