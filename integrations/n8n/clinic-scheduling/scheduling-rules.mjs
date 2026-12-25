/**
 * Appointment & Recall deterministic scheduling, sterilization buffer, prep verification,
 * and WhatsApp reminder rules for Kalinaw Dental & Aesthetics (BGC, Taguig, Metro Manila).
 * Plain JavaScript, no AI.
 */
export const CHAIRS = ['Chair 1', 'Chair 2', 'Chair 3']
export const STERILIZATION_BUFFER_MINUTES = 15

const PHT_OFFSET_MINUTES = 8 * 60
const MS_PER_MINUTE = 60 * 1000

const text = value => String(value ?? '').trim()

function parseTimestamp(value, label) {
  const raw = text(value)

  if (!raw) throw new Error(label + ' is missing')

  const ms = Date.parse(raw)

  if (Number.isNaN(ms)) throw new Error(label + ' is not a valid ISO timestamp: ' + value)

  return ms
}

/** Formats an epoch timestamp (ms) into ISO-8601 string with fixed +08:00 PHT offset. */
export function formatPhtIso(epochMs) {
  const shifted = new Date(epochMs + PHT_OFFSET_MINUTES * MS_PER_MINUTE)
  const yyyy = shifted.getUTCFullYear()
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(shifted.getUTCDate()).padStart(2, '0')
  const hh = String(shifted.getUTCHours()).padStart(2, '0')
  const min = String(shifted.getUTCMinutes()).padStart(2, '0')
  const sec = String(shifted.getUTCSeconds()).padStart(2, '0')

  return `${yyyy}-${mm}-${dd}T${hh}:${min}:${sec}+08:00`
}

/**
 * Checks Chair 1-3 availability, doctor duty hours, doctor cross-chair overlap,
 * and exact 15-minute sterilization turnover buffer before and after the requested slot.
 */
export function checkSlotAvailability(
  request,
  existingAppointments = [],
  doctorSchedules = [],
  { bufferMinutes = STERILIZATION_BUFFER_MINUTES } = {}
) {
  const chair = text(request?.chair)
  const doctor = text(request?.doctor)

  if (!CHAIRS.includes(chair)) {
    throw new Error('Chair must be one of ' + CHAIRS.join(', ') + '; received ' + (chair || 'blank'))
  }

  if (!doctor) throw new Error('Doctor name is required')

  if (!Number.isFinite(bufferMinutes) || bufferMinutes < 0) {
    throw new Error('Sterilization buffer must be a non-negative number of minutes')
  }

  const reqStart = parseTimestamp(request?.start, 'Requested start time')
  const reqEnd = parseTimestamp(request?.end, 'Requested end time')

  if (reqEnd <= reqStart) throw new Error('Requested end time must be after start time')

  const durationMinutes = Math.round((reqEnd - reqStart) / MS_PER_MINUTE)
  const reqDate = formatPhtIso(reqStart).slice(0, 10)
  const conflicts = []

  // Verify doctor duty window and chair authorization.
  const schedule = doctorSchedules.find(
    row => text(row.doctor).toLowerCase() === doctor.toLowerCase() && text(row.date) === reqDate
  )

  let doctorOnDuty = false

  if (!schedule) {
    conflicts.push({
      type: 'doctor_off_duty',
      detail: `${doctor} has no scheduled shift on ${reqDate}`
    })
  } else {
    const shiftStart = parseTimestamp(schedule.shiftStart, 'Doctor shift start')
    const shiftEnd = parseTimestamp(schedule.shiftEnd, 'Doctor shift end')
    const allowedChairs = Array.isArray(schedule.chairs) && schedule.chairs.length ? schedule.chairs : CHAIRS

    if (reqStart < shiftStart || reqEnd > shiftEnd) {
      conflicts.push({
        type: 'outside_shift',
        detail: `${doctor} is only on duty from ${formatPhtIso(shiftStart).slice(11, 16)} to ${formatPhtIso(shiftEnd).slice(11, 16)} PHT`
      })
    } else if (!allowedChairs.includes(chair)) {
      conflicts.push({
        type: 'chair_not_assigned',
        detail: `${doctor} is not assigned to ${chair} on ${reqDate}`
      })
    } else {
      doctorOnDuty = true
    }
  }

  let minClearanceBeforeMinutes = null
  let minClearanceAfterMinutes = null

  for (const appt of existingAppointments) {
    const apptStart = parseTimestamp(appt.start, `Appointment ${appt.appointmentId || ''} start`)
    const apptEnd = parseTimestamp(appt.end, `Appointment ${appt.appointmentId || ''} end`)
    const apptChair = text(appt.chair)
    const apptDoctor = text(appt.doctor)
    const apptId = text(appt.appointmentId) || 'existing'

    // Check direct overlap or buffer violation on the same chair.
    if (apptChair === chair) {
      const overlaps = reqStart < apptEnd && reqEnd > apptStart

      if (overlaps) {
        conflicts.push({
          type: 'chair_overlap',
          appointmentId: apptId,
          detail: `${chair} overlaps with ${apptId} (${formatPhtIso(apptStart).slice(11, 16)}-${formatPhtIso(apptEnd).slice(11, 16)})`
        })
        continue
      }

      if (apptEnd <= reqStart) {
        const gap = Math.round((reqStart - apptEnd) / MS_PER_MINUTE)

        minClearanceBeforeMinutes =
          minClearanceBeforeMinutes === null ? gap : Math.min(minClearanceBeforeMinutes, gap)

        if (gap < bufferMinutes) {
          conflicts.push({
            type: 'sterilization_buffer_before',
            appointmentId: apptId,
            gapMinutes: gap,
            detail: `${chair} has only ${gap} min after ${apptId}; ${bufferMinutes} min sterilization buffer required`
          })
        }
      } else if (apptStart >= reqEnd) {
        const gap = Math.round((apptStart - reqEnd) / MS_PER_MINUTE)

        minClearanceAfterMinutes =
          minClearanceAfterMinutes === null ? gap : Math.min(minClearanceAfterMinutes, gap)

        if (gap < bufferMinutes) {
          conflicts.push({
            type: 'sterilization_buffer_after',
            appointmentId: apptId,
            gapMinutes: gap,
            detail: `${chair} has only ${gap} min before ${apptId}; ${bufferMinutes} min sterilization buffer required`
          })
        }
      }
    }

    // Check doctor double-booking across any chair (no overlap allowed).
    if (apptDoctor.toLowerCase() === doctor.toLowerCase() && apptChair !== chair) {
      const doctorOverlaps = reqStart < apptEnd && reqEnd > apptStart

      if (doctorOverlaps) {
        conflicts.push({
          type: 'doctor_double_booked',
          appointmentId: apptId,
          detail: `${doctor} is already booked on ${apptChair} (${apptId}) during the requested window`
        })
      }
    }
  }

  const ok = conflicts.length === 0

  return {
    ok,
    status: ok ? 'available' : 'flagged',
    chair,
    doctor,
    date: reqDate,
    durationMinutes,
    bufferMinutes,
    doctorOnDuty,
    clearanceBeforeMinutes: minClearanceBeforeMinutes,
    clearanceAfterMinutes: minClearanceAfterMinutes,
    conflicts,
    checks: [
      {
        label: `Doctor shift & chair assignment (${doctor}, ${chair})`,
        ok: doctorOnDuty,
        ...(doctorOnDuty ? {} : { note: conflicts.filter(c => ['doctor_off_duty', 'outside_shift', 'chair_not_assigned'].includes(c.type)).map(c => c.detail).join('; ') })
      },
      {
        label: `${bufferMinutes} min sterilization turnover buffer & no overlap`,
        ok: !conflicts.some(c =>
          ['chair_overlap', 'sterilization_buffer_before', 'sterilization_buffer_after', 'doctor_double_booked'].includes(c.type)
        ),
        ...(conflicts.some(c =>
          ['chair_overlap', 'sterilization_buffer_before', 'sterilization_buffer_after', 'doctor_double_booked'].includes(c.type)
        )
          ? {
              note: conflicts
                .filter(c =>
                  ['chair_overlap', 'sterilization_buffer_before', 'sterilization_buffer_after', 'doctor_double_booked'].includes(c.type)
                )
                .map(c => c.detail)
                .join('; ')
            }
          : {})
      }
    ]
  }
}

/**
 * Verifies pre-visit consent form (RA 10173 / treatment consent) and panoramic X-ray (OPG) hold.
 */
export function checkPrepRequirements(request, patientRecord = {}) {
  const requiresOpg = Boolean(request?.requiresOpg)
  const consentSigned = Boolean(patientRecord?.consentSigned)
  const opgReady = !requiresOpg || Boolean(patientRecord?.opgOnFile || patientRecord?.opgHoldConfirmed)
  const missing = []

  if (!consentSigned) missing.push('Signed RA 10173 and treatment consent form')

  if (requiresOpg && !opgReady) missing.push('Panoramic X-ray (OPG) bay hold or prior scan')

  const ok = missing.length === 0

  return {
    ok,
    status: ok ? 'ready' : 'pending_prep',
    consentSigned,
    requiresOpg,
    opgReady,
    missing,
    checks: [
      {
        label: 'Patient consent form signed (RA 10173)',
        ok: consentSigned,
        ...(consentSigned ? {} : { note: 'Collect signed consent before confirming treatment slot' })
      },
      {
        label: requiresOpg ? 'Panoramic X-ray (OPG) hold confirmed' : 'No OPG hold required',
        ok: opgReady,
        ...(opgReady ? {} : { note: 'Reserve OPG bay or attach existing panoramic scan' })
      }
    ]
  }
}

/**
 * Builds deterministic 24-hour and 2-hour WhatsApp reminder queue entries in +08:00 PHT.
 */
export function buildReminderSchedule(
  appointmentStartIso,
  { patientName = 'Patient', doctorName = 'Dr. Bianca Santos', chair = 'Chair 2', procedure = 'Dental visit' } = {}
) {
  const startMs = parseTimestamp(appointmentStartIso, 'Appointment start time')
  const reminder24Ms = startMs - 24 * 60 * MS_PER_MINUTE
  const reminder2Ms = startMs - 2 * 60 * MS_PER_MINUTE
  const startPht = formatPhtIso(startMs)
  const slotTime = startPht.slice(11, 16)
  const slotDate = startPht.slice(0, 10)

  return [
    {
      channel: 'WhatsApp',
      offsetHours: 24,
      sendAt: formatPhtIso(reminder24Ms),
      template: 'clinic_reminder_24h',
      message: `Hi ${patientName}, reminder of your ${procedure} at Kalinaw Dental & Aesthetics tomorrow (${slotDate}) at ${slotTime} PHT with ${doctorName} (${chair}). Please bring a valid ID.`
    },
    {
      channel: 'WhatsApp',
      offsetHours: 2,
      sendAt: formatPhtIso(reminder2Ms),
      template: 'clinic_reminder_2h',
      message: `Hi ${patientName}, see you in 2 hours at ${slotTime} PHT at Kalinaw Dental & Aesthetics (BGC) for your ${procedure} with ${doctorName}. Please arrive 10 minutes early.`
    }
  ]
}

/**
 * Combined scheduling evaluation used by the n8n workflow.
 */
export function evaluateScheduling(request, { existingAppointments = [], doctorSchedules = [], patientRecord = {}, bufferMinutes = STERILIZATION_BUFFER_MINUTES } = {}) {
  const slot = checkSlotAvailability(request, existingAppointments, doctorSchedules, { bufferMinutes })
  const prep = checkPrepRequirements(request, patientRecord)
  const reminders = slot.ok
    ? buildReminderSchedule(request.start, {
        patientName: text(request.patientName) || 'Patient',
        doctorName: text(request.doctor) || 'Dr. Bianca Santos',
        chair: text(request.chair),
        procedure: text(request.procedure) || 'Dental visit'
      })
    : []

  return {
    ok: slot.ok && prep.ok,
    slot,
    prep,
    reminders
  }
}
