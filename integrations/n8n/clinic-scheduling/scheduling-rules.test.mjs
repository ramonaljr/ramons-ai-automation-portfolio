import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  buildReminderSchedule,
  checkPrepRequirements,
  checkSlotAvailability,
  evaluateScheduling,
  STERILIZATION_BUFFER_MINUTES
} from './scheduling-rules.mjs'

const data = JSON.parse(readFileSync(new URL('./sample-data.json', import.meta.url), 'utf8'))

test('approves Camille Reyes Chair 2 Thu 10:00-11:00 AM with exact 15 min sterilization clearance', () => {
  const result = checkSlotAvailability(data.request, data.existingAppointments, data.doctorSchedules)

  assert.equal(STERILIZATION_BUFFER_MINUTES, 15)
  assert.equal(result.ok, true)
  assert.equal(result.status, 'available')
  assert.equal(result.durationMinutes, 60)
  assert.equal(result.clearanceBeforeMinutes, 15)
  assert.equal(result.doctorOnDuty, true)
  assert.deepEqual(result.conflicts, [])
})

test('flags sterilization buffer under 15 minutes before or after an existing chair slot', () => {
  const tooSoonBefore = {
    ...data.request,
    start: '2026-12-31T09:55:00+08:00',
    end: '2026-12-31T10:55:00+08:00'
  }
  const resBefore = checkSlotAvailability(tooSoonBefore, data.existingAppointments, data.doctorSchedules)

  assert.equal(resBefore.ok, false)
  assert.equal(resBefore.status, 'flagged')
  assert.ok(resBefore.conflicts.some(c => c.type === 'sterilization_buffer_before' && c.gapMinutes === 10))

  const tooCloseAfter = {
    ...data.request,
    chair: 'Chair 3',
    doctor: 'Dr. Bianca Santos',
    start: '2026-12-31T10:05:00+08:00',
    end: '2026-12-31T11:05:00+08:00'
  }
  const resAfter = checkSlotAvailability(tooCloseAfter, data.existingAppointments, data.doctorSchedules)

  assert.equal(resAfter.ok, false)
  assert.ok(resAfter.conflicts.some(c => c.type === 'sterilization_buffer_after' && c.gapMinutes === 10))
})

test('flags chair overlap, doctor double-booking, invalid chair, and off-duty shift', () => {
  const overlap = {
    ...data.request,
    start: '2026-12-31T09:30:00+08:00',
    end: '2026-12-31T10:30:00+08:00'
  }

  assert.ok(
    checkSlotAvailability(overlap, data.existingAppointments, data.doctorSchedules).conflicts.some(
      c => c.type === 'chair_overlap'
    )
  )

  const doctorBusy = {
    ...data.request,
    chair: 'Chair 3',
    doctor: 'Dr. Rafael Cruz',
    start: '2026-12-31T10:00:00+08:00',
    end: '2026-12-31T10:45:00+08:00'
  }

  assert.ok(
    checkSlotAvailability(doctorBusy, data.existingAppointments, data.doctorSchedules).conflicts.some(
      c => c.type === 'doctor_double_booked'
    )
  )

  assert.throws(
    () => checkSlotAvailability({ ...data.request, chair: 'Chair 9' }, data.existingAppointments, data.doctorSchedules),
    /Chair must be one of Chair 1, Chair 2, Chair 3/
  )

  const outsideShift = {
    ...data.request,
    start: '2026-12-31T17:00:00+08:00',
    end: '2026-12-31T18:00:00+08:00'
  }

  assert.ok(
    checkSlotAvailability(outsideShift, data.existingAppointments, data.doctorSchedules).conflicts.some(
      c => c.type === 'outside_shift'
    )
  )
})

test('verifies RA 10173 consent and panoramic X-ray (OPG) hold requirements', () => {
  const ready = checkPrepRequirements(data.request, data.patientRecord)

  assert.equal(ready.ok, true)
  assert.equal(ready.status, 'ready')

  const missingBoth = checkPrepRequirements(data.request, {
    consentSigned: false,
    opgOnFile: false,
    opgHoldConfirmed: false
  })

  assert.equal(missingBoth.ok, false)
  assert.equal(missingBoth.status, 'pending_prep')
  assert.equal(missingBoth.missing.length, 2)
})

test('queues exact 24h and 2h WhatsApp reminders and combines evaluation cleanly', () => {
  const reminders = buildReminderSchedule(data.request.start, {
    patientName: data.request.patientName,
    doctorName: data.request.doctor,
    chair: data.request.chair,
    procedure: data.request.procedure
  })

  assert.equal(reminders.length, 2)
  assert.equal(reminders[0].offsetHours, 24)
  assert.equal(reminders[0].sendAt, '2026-12-30T10:00:00+08:00')
  assert.equal(reminders[1].offsetHours, 2)
  assert.equal(reminders[1].sendAt, '2026-12-31T08:00:00+08:00')
  assert.ok(reminders.every(item => !item.message.includes('\u2014')))

  const combined = evaluateScheduling(data.request, {
    existingAppointments: data.existingAppointments,
    doctorSchedules: data.doctorSchedules,
    patientRecord: data.patientRecord
  })

  assert.equal(combined.ok, true)
  assert.equal(combined.reminders.length, 2)
})
