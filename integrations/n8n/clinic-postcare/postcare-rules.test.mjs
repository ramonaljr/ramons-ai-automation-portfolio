import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  calculateRecallDate,
  extractTemperatureCelsius,
  scanPostcareRedFlags,
  summarizeFeedback,
  validateAftercareText
} from './postcare-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('classifies Camille Reyes mild cold sensitivity as routine with zero red flags', () => {
  const result = scanPostcareRedFlags({
    symptomText: data.patientCheckIn.symptomText,
    temperatureC: data.patientCheckIn.temperatureC
  })

  assert.equal(result.urgent_escalation, false)
  assert.equal(result.severity, 'routine')
  assert.equal(result.redFlags.length, 0)
  assert.equal(result.escalateTo, null)
})

test('triggers urgent_escalation for every clinical red flag', () => {
  for (const sample of data.redFlagSamples) {
    const result = scanPostcareRedFlags({
      symptomText: sample.symptomText,
      temperatureC: sample.temperatureC
    })

    assert.equal(result.urgent_escalation, true, sample.label)
    assert.equal(result.severity, 'urgent', sample.label)
    assert.equal(result.escalateTo, 'Dr. Bianca Santos', sample.label)
  }

  const fahrenheitFever = scanPostcareRedFlags({
    symptomText: 'My thermometer reads 101.2 F today.'
  })

  assert.equal(fahrenheitFever.urgent_escalation, true)
  assert.equal(fahrenheitFever.redFlags[0].code, 'FEVER_HIGH')
  assert.equal(extractTemperatureCelsius('Temp is 100.4F'), 38)
})

test('does not false-positive on negated red-flag terms', () => {
  const result = scanPostcareRedFlags({
    symptomText: 'No fever, without uncontrolled bleeding, denies facial swelling, and no difficulty breathing.'
  })

  assert.equal(result.urgent_escalation, false)
  assert.equal(result.severity, 'routine')
})

test('validates safe non-Rx aftercare and blocks Rx dosage, diagnosis, or guarantees', () => {
  const good = validateAftercareText(data.aftercareDraft)

  assert.equal(good.safe, true)
  assert.deepEqual(good.issues, [])

  const badRx = validateAftercareText('Take 500mg amoxicillin every 8 hours for pain.')

  assert.equal(badRx.safe, false)
  assert.ok(badRx.issues.length >= 2)

  const badDiagnosis = validateAftercareText('You have an infection and need antibiotics.')

  assert.equal(badDiagnosis.safe, false)

  const badGuarantee = validateAftercareText('Results are guaranteed permanent for life.')

  assert.equal(badGuarantee.safe, false)
})

test('calculates exact 6-month recall date 2027-06-25 and summarizes CSAT 5/5', () => {
  assert.equal(calculateRecallDate('2026-12-25', 6), '2027-06-25')
  assert.equal(calculateRecallDate('2026-08-31', 6), '2027-02-28')

  const feedback = summarizeFeedback({
    patientId: data.patientCheckIn.patientId,
    visitDate: data.patientCheckIn.visitDate,
    csatScore: data.patientCheckIn.csatScore,
    comment: data.patientCheckIn.feedbackComment
  })

  assert.equal(feedback.csatScore, 5)
  assert.equal(feedback.csatLabel, '5/5')
  assert.equal(feedback.sentiment, 'positive')
  assert.equal(feedback.recallDate, '2027-06-25')
  assert.throws(() => summarizeFeedback({ patientId: 'KDC-1', visitDate: '2026-12-25', csatScore: 6 }), /1 to 5/)
})
