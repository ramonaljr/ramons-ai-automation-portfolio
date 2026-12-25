/**
 * The rules of the Customer care department: install lookup, warranty guide reply checks,
 * 14-day weekday check-in date, 5y/10y/25y warranty reminder dates, feedback topic count checks,
 * and draft email assembly. Plain code, no AI. The Code nodes of the workflow hold the same logic.
 * Every date is a plain calendar date, YYYY-MM-DD.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const BANNED_CLAIMS = [
  { pattern: /\blifetime\s+(?:warranty|guarantee|coverage)\b/i, label: 'lifetime warranty claim' },
  { pattern: /\bguaranteed\s+for\s+life\b/i, label: 'lifetime guarantee claim' },
  { pattern: /\bfull\s+refund\b/i, label: 'full refund claim' },
  { pattern: /\bmoney[- ]back\b/i, label: 'money-back claim' },
  { pattern: /\bcash\s+refund\b/i, label: 'cash refund claim' },
  { pattern: /\bfree\s+replacement\s+for\s+life\b/i, label: 'lifetime free replacement claim' }
]

const text = value => String(value ?? '').trim()
const utc = date => new Date(date + 'T00:00:00Z')

const validDate = (value, where) => {
  const day = text(value)

  if (!DATE.test(day)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + day)

  const parsed = utc(day)

  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw new Error(where + ' has an invalid calendar date: ' + day)
  }

  return day
}

const addDays = (date, days) => {
  const next = utc(date)

  next.setUTCDate(next.getUTCDate() + days)

  return next.toISOString().slice(0, 10)
}

const addYears = (date, years) => {
  const [y, m, d] = date.split('-').map(Number)
  const targetYear = y + years
  const lastDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate()
  const day = Math.min(d, lastDay)

  return String(targetYear).padStart(4, '0') + '-' + String(m).padStart(2, '0') + '-' + String(day).padStart(2, '0')
}

const whole = (value, min, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isInteger(number) || number < min) {
    throw new Error(what + ' is not a whole number of ' + min + ' or more')
  }

  return number
}

const guideMap = warrantyGuide => {
  if (!Array.isArray(warrantyGuide) || !warrantyGuide.length) {
    throw new Error('The warranty guide is empty')
  }

  const map = new Map()

  for (const row of warrantyGuide) {
    const equipment = text(row.equipment)

    if (!equipment) throw new Error('A warranty guide row has no equipment name')

    const years = whole(row.years, 1, 'The warranty years for ' + equipment)

    map.set(equipment.toLowerCase(), {
      equipment,
      years,
      summary: text(row.summary)
    })
  }

  return map
}

const splitEquipment = value => {
  if (Array.isArray(value)) return value.map(text).filter(Boolean)

  return text(value)
    .split(';')
    .map(text)
    .filter(Boolean)
}

/** The date in the form's own time zone: n8n writes it at the start of the timestamp. */
export function arrivalDay(submittedAt) {
  const day = text(submittedAt).slice(0, 10)

  if (!DATE.test(day)) throw new Error('The date the form arrived is missing')

  return validDate(day, 'The form arrival date')
}

export function findInstall(rows, quoteNumber) {
  const wanted = text(quoteNumber).toUpperCase()
  const found = rows.filter(row => wanted && text(row.quoteNumber).toUpperCase() === wanted)

  if (!found.length) throw new Error('No installed job has the quote number ' + text(quoteNumber))
  if (found.length > 1) throw new Error('Quote ' + wanted + ' has more than one install row')

  const row = found[0]
  const name = text(row.name)
  const email = text(row.email)

  if (!name) throw new Error('Install ' + wanted + ' has no customer name')
  if (!email) throw new Error('Install ' + wanted + ' has no customer email')

  const installDate = validDate(row.installDate, 'Install ' + wanted)
  const equipment = splitEquipment(row.equipment)

  if (!equipment.length) throw new Error('Install ' + wanted + ' lists no equipment')

  return {
    quoteNumber: text(row.quoteNumber),
    name,
    email,
    installDate,
    equipment
  }
}

/**
 * Empty string when the support reply cites only warranty guide coverage years
 * and makes no invented lifetime or refund claims.
 */
export function checkSupportReply(reply, warrantyGuide) {
  const problems = []
  const guide = guideMap(warrantyGuide)
  const allowedYears = new Set([...guide.values()].map(entry => entry.years))

  if (!reply || typeof reply !== 'object') return 'The support reply is missing'

  const subject = text(reply.subject)
  const body = text(reply.body)

  if (!subject) problems.push('The support reply has no subject')
  if (!body) problems.push('The support reply has no body')

  const cited = Array.isArray(reply.citedCoverage) ? reply.citedCoverage : []

  if (!cited.length) {
    problems.push('The support reply cites no coverage from the warranty guide')
  }

  for (const item of cited) {
    const equipment = text(item?.equipment)
    const years = Number(item?.years)
    const entry = guide.get(equipment.toLowerCase())

    if (!entry) {
      problems.push('Unknown equipment cited: ' + (equipment || '(blank)'))
      continue
    }

    if (!Number.isInteger(years) || years !== entry.years) {
      problems.push(entry.equipment + ': guide says ' + entry.years + ' years, reply cited ' + item?.years)
    }
  }

  const combined = subject + '\n' + body

  for (const rule of BANNED_CLAIMS) {
    if (rule.pattern.test(combined)) {
      problems.push('Banned claim found: ' + rule.label)
    }
  }

  const yearMentions = combined.matchAll(/\b(\d+)[- ]year(?:s)?\b/gi)

  for (const match of yearMentions) {
    const years = Number(match[1])

    if (!allowedYears.has(years)) {
      problems.push('Unverified warranty term mentioned: ' + years + ' years')
    }
  }

  return problems.join('; ')
}

/** Adds `days` (default 14) to the install date and skips Saturday and Sunday to Monday. */
export function checkInDate(installDate, days = 14) {
  const start = validDate(installDate, 'The install date')
  const offset = whole(days, 1, 'Check-in days')
  let day = addDays(start, offset)

  while ([0, 6].includes(utc(day).getUTCDay())) day = addDays(day, 1)

  return day
}

/** Computes exact warranty reminder dates from the install date and warranty guide. */
export function warrantyReminders(installDate, equipment, warrantyGuide) {
  const start = validDate(installDate, 'The install date')
  const guide = guideMap(warrantyGuide)
  const items = splitEquipment(equipment)

  if (!items.length) throw new Error('No equipment was supplied for warranty reminders')

  const seen = new Set()
  const reminders = []

  for (const raw of items) {
    const key = raw.toLowerCase()

    if (seen.has(key)) continue
    seen.add(key)

    const entry = guide.get(key)

    if (!entry) throw new Error('No warranty guide entry for ' + raw)

    reminders.push({
      equipment: entry.equipment,
      years: entry.years,
      reminderDate: addYears(start, entry.years)
    })
  }

  return reminders.sort((a, b) => a.reminderDate.localeCompare(b.reminderDate) || a.equipment.localeCompare(b.equipment))
}

/** Empty string when every topic and count in the feedback summary matches the question log exactly. */
export function checkFeedbackSummary(summary, questionLog) {
  const problems = []

  if (!summary || typeof summary !== 'object') return 'The feedback summary is missing'
  if (!text(summary.summary)) problems.push('The feedback summary text is empty')

  if (!Array.isArray(summary.topics) || !summary.topics.length) {
    problems.push('The feedback summary lists no topics')

    return problems.join('; ')
  }

  const expected = new Map()

  for (const row of questionLog) {
    const topic = text(row.topic)

    if (!topic) continue

    const key = topic.toLowerCase()
    const current = expected.get(key) ?? { topic, count: 0 }

    current.count += 1
    expected.set(key, current)
  }

  if (!expected.size) return 'The question log has no topics to summarize'

  const actual = new Map()

  for (const item of summary.topics) {
    const topic = text(item?.topic)

    if (!topic) {
      problems.push('A topic in the feedback summary is blank')
      continue
    }

    const key = topic.toLowerCase()
    const count = Number(item?.count)

    if (!Number.isInteger(count) || count < 1) {
      problems.push(topic + ': count ' + item?.count + ' is not a whole number of 1 or more')
      continue
    }

    if (actual.has(key)) {
      problems.push(topic + ': listed more than once in the feedback summary')
      continue
    }

    actual.set(key, { topic, count })
  }

  for (const [key, exp] of expected) {
    const act = actual.get(key)

    if (!act) {
      problems.push(exp.topic + ': log has ' + exp.count + ', summary has 0')
    } else if (act.count !== exp.count) {
      problems.push(exp.topic + ': log has ' + exp.count + ', summary has ' + act.count)
    }
  }

  for (const [key, act] of actual) {
    if (!expected.has(key)) {
      problems.push(act.topic + ': log has 0, summary has ' + act.count)
    }
  }

  return problems.join('; ')
}

export const longDate = date => {
  const day = utc(validDate(date, 'The date'))

  return DAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()] + ' ' + day.getUTCFullYear()
}

export function buildDraftReply({ name, email, quoteNumber, supportReply, checkIn, reminders }) {
  return {
    to: text(email),
    subject: text(supportReply.subject),
    body: [
      text(supportReply.body),
      '',
      'Scheduled 14-day check-in: ' + longDate(checkIn),
      'Warranty reminder dates (quote ' + text(quoteNumber) + '):',
      ...reminders.map(item => '- ' + item.equipment + ': ' + item.years + ' years (' + item.reminderDate + ')'),
      '',
      'If anything else comes up for ' + text(name) + ', just reply to this email.',
      '',
      'Brightfold Solar'
    ].join('\n')
  }
}
