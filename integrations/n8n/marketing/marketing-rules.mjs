/**
 * The rules of the Marketing department: job lookup, safe agent inputs, banned savings
 * promise checks, personal detail leak checks, character bounds, and collision-free
 * weekday posting slots. Plain code, no AI. The Code nodes of the workflow hold the same logic.
 * Every date is a plain calendar date, YYYY-MM-DD.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const EMAIL = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/i
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/

export const POST_BOUNDS = {
  headlineMin: 10,
  headlineMax: 80,
  postMin: 60,
  postMax: 500,
  replyMin: 40,
  replyMax: 350
}

const BANNED_SAVINGS_PATTERNS = [
  {
    pattern: /\b(?:guarantee(?:d|s)?|promise(?:d|s)?|assure(?:d|s)?)\b[^.!?\n]{0,40}\b(?:saving|savings|save|bill|bills|payback|return|roi)\b/i,
    reason: 'Promises or guarantees savings or bill outcomes'
  },
  {
    pattern: /\b(?:yearly|annual|guaranteed)\s+savings\b/i,
    reason: 'Claims yearly, annual, or guaranteed savings'
  },
  {
    pattern: /\bsave\s+(?:\$[\d,]+|\d+\s*%)/i,
    reason: 'States a specific dollar or percentage savings claim'
  },
  {
    pattern: /\b(?:cut|slash|reduce|drop)\b[^.!?\n]{0,30}\bbill(?:s)?\b[^.!?\n]{0,20}\b(?:\$[\d,]+|\d+\s*%)/i,
    reason: 'Claims a fixed dollar or percentage bill reduction'
  },
  {
    pattern: /\b(?:zero|no\s+more|eliminate(?:s|d)?)\s+(?:power|energy|electric(?:ity)?)\s+bills?\b/i,
    reason: 'Claims power bills will be eliminated'
  },
  {
    pattern: /\bfree\s+electric(?:ity)?\s+forever\b/i,
    reason: 'Claims free electricity forever'
  },
  {
    pattern: /\bpay(?:s)?\s+for\s+itself\s+in\s+\d+/i,
    reason: 'Promises a fixed payback period'
  }
]

const text = value => String(value ?? '').trim()
const utc = date => new Date(date + 'T00:00:00Z')
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const addDays = (date, days) => {
  const next = utc(date)

  next.setUTCDate(next.getUTCDate() + days)

  return next.toISOString().slice(0, 10)
}

const dated = (value, where) => {
  if (!DATE.test(value)) throw new Error(where + ' has a date that is not YYYY-MM-DD: ' + value)

  return value
}

const isTruthyPermission = value => value === true || ['true', 'yes', '1'].includes(text(value).toLowerCase())

const loggedJob = (postLog, jobNumber) => postLog.find(row => text(row.jobNumber).toUpperCase() === jobNumber.toUpperCase())

const loggedDates = postLog =>
  postLog
    .map(row => text(row.slotDate ?? row.date))
    .filter(Boolean)
    .map(date => dated(date, 'The post log'))

/** Finds a finished job eligible for marketing and keeps private fields separated for leak checks. */
export function findCompletedJob(rows, jobNumber, postLog = []) {
  const wanted = text(jobNumber).toUpperCase()
  const found = rows.find(row => wanted && text(row.jobNumber).toUpperCase() === wanted)

  if (!found) throw new Error('No completed job has the number ' + text(jobNumber))

  const existing = loggedJob(postLog, wanted)

  if (existing) throw new Error(wanted + ' is already queued for ' + text(existing.slotDate ?? existing.date))

  if (!isTruthyPermission(found.permissionToShare)) {
    throw new Error(wanted + ' does not have customer permission to share')
  }

  const rating = Number(found.rating)

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('The review rating for ' + wanted + ' must be a whole number from 1 to 5')
  }

  const installDate = dated(text(found.installDate), 'Completed job ' + wanted)
  const firstName = text(found.firstName)
  const suburb = text(found.suburb)
  const system = text(found.system)
  const reviewText = text(found.reviewText)

  if (!firstName || !suburb || !system || !reviewText) {
    throw new Error('Completed job ' + wanted + ' is missing required public details or review text')
  }

  return {
    jobNumber: text(found.jobNumber),
    firstName,
    suburb,
    system,
    installDate,
    rating,
    reviewText,
    privateInfo: {
      surname: text(found.surname),
      streetAddress: text(found.streetAddress)
    }
  }
}

/** Strips surname and street address before anything is passed to an AI agent. */
export function agentJobInput(job) {
  return {
    jobNumber: job.jobNumber,
    firstName: job.firstName,
    suburb: job.suburb,
    system: job.system,
    installDate: job.installDate,
    rating: job.rating,
    reviewText: job.reviewText
  }
}

/** Returns a list of reasons if any banned savings promise appears in public text. */
export function checkNoSavingsPromises(value) {
  const sample = text(value)
  const issues = []

  for (const rule of BANNED_SAVINGS_PATTERNS) {
    const match = sample.match(rule.pattern)

    if (match) issues.push(rule.reason + ': "' + match[0] + '"')
  }

  return issues
}

/** Returns a list of personal data leaks found in public copy. */
export function checkNoPersonalLeaks(value, privateInfo = {}) {
  const sample = text(value)
  const issues = []
  const surname = text(privateInfo.surname)
  const streetAddress = text(privateInfo.streetAddress)

  if (surname) {
    const surnameRegex = new RegExp('\\b' + escapeRegex(surname) + '\\b', 'i')

    if (surnameRegex.test(sample)) issues.push('Homeowner surname leaked: "' + surname + '"')
  }

  if (streetAddress) {
    if (sample.toLowerCase().includes(streetAddress.toLowerCase())) {
      issues.push('Street address leaked: "' + streetAddress + '"')
    } else {
      const streetOnly = streetAddress.replace(/^\d+[a-z]?(?:\s*-\s*\d+)?\s+/i, '').trim()

      if (streetOnly.length >= 5 && sample.toLowerCase().includes(streetOnly.toLowerCase())) {
        issues.push('Street name leaked: "' + streetOnly + '"')
      }
    }
  }

  if (EMAIL.test(sample)) issues.push('Email address found in public copy')
  if (PHONE.test(sample)) issues.push('Phone number found in public copy')

  return issues
}

/** Checks headline, spotlight post, and review reply character counts. */
export function checkCharacterBounds({ headline, post, reply }, bounds = POST_BOUNDS) {
  const issues = []
  const check = (label, value, min, max) => {
    const length = text(value).length

    if (length < min) issues.push(label + ' is too short (' + length + ' chars, minimum ' + min + ')')
    if (length > max) issues.push(label + ' is too long (' + length + ' chars, maximum ' + max + ')')
  }

  check('Headline', headline, bounds.headlineMin, bounds.headlineMax)
  check('Spotlight post', post, bounds.postMin, bounds.postMax)
  check('Review reply', reply, bounds.replyMin, bounds.replyMax)

  return issues
}

/** Runs all automated Marketing checks and returns structured check badges. */
export function validateMarketingDraft(draft, privateInfo = {}, bounds = POST_BOUNDS) {
  const hashtags = Array.isArray(draft.hashtags) ? draft.hashtags.join(' ') : ''
  const combined = [draft.headline, draft.post, hashtags, draft.reply].map(text).join('\n')

  const savingsIssues = checkNoSavingsPromises(combined)
  const leakIssues = checkNoPersonalLeaks(combined, privateInfo)
  const lengthIssues = checkCharacterBounds(draft, bounds)

  const checks = [
    {
      label: 'No banned savings promises',
      ok: savingsIssues.length === 0,
      ...(savingsIssues.length ? { note: savingsIssues[0] } : {})
    },
    {
      label: 'No homeowner surname or street address',
      ok: leakIssues.length === 0,
      ...(leakIssues.length ? { note: leakIssues[0] } : {})
    },
    {
      label: 'Copy fits character bounds',
      ok: lengthIssues.length === 0,
      ...(lengthIssues.length ? { note: lengthIssues[0] } : {})
    }
  ]

  const errors = [...savingsIssues, ...leakIssues, ...lengthIssues]

  return { ok: errors.length === 0, checks, errors }
}

/** Picks the first weekday after afterDate that is not already used in postingQueue or postLog. */
export function pickNextPostSlot(afterDate, postingQueue, postLog = []) {
  const start = dated(text(afterDate), 'The start date')
  const rows = postingQueue.filter(row => Object.keys(row).length)

  if (rows.length && !rows.some(row => 'date' in row)) {
    throw new Error('The Posting queue has no date column')
  }

  const taken = new Set([
    ...rows
      .map(row => text(row.date))
      .filter(Boolean)
      .map(date => dated(date, 'The posting queue')),
    ...loggedDates(postLog)
  ])

  let day = addDays(start, 1)

  while ([0, 6].includes(utc(day).getUTCDay()) || taken.has(day)) {
    day = addDays(day, 1)
  }

  return day
}

/** Re-runs after approval so a slot taken while waiting is never overwritten. */
export function checkSlotStillFree(postLog, { jobNumber, slotDate }) {
  const existing = loggedJob(postLog, jobNumber)

  if (existing) {
    throw new Error(jobNumber + ' is already queued for ' + text(existing.slotDate ?? existing.date) + ', so nothing was written')
  }

  if (loggedDates(postLog).includes(slotDate)) {
    throw new Error(slotDate + ' was taken while the post waited for approval, so nothing was written')
  }
}

export const longDate = date => {
  const day = utc(date)

  return DAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()] + ' ' + day.getUTCFullYear()
}

export function formatQueueEntry({ job, draft, slotDate, platform = 'Instagram' }) {
  const tags = Array.isArray(draft.hashtags) ? draft.hashtags.map(tag => text(tag)).filter(Boolean).join(' ') : ''
  const postText = [text(draft.headline), '', text(draft.post), ...(tags ? ['', tags] : [])].join('\n')

  return {
    row: {
      jobNumber: job.jobNumber,
      firstName: job.firstName,
      slotDate,
      platform: text(platform) || 'Instagram',
      headline: text(draft.headline),
      spotlightPost: text(draft.post),
      reviewReply: text(draft.reply),
      status: 'approved_draft'
    },
    preview: {
      subject: 'Spotlight post draft for ' + longDate(slotDate) + ' (not published)',
      body: [
        'Planned slot: ' + longDate(slotDate) + ' (' + (text(platform) || 'Instagram') + ')',
        '',
        'Spotlight post:',
        postText,
        '',
        'Review reply to ' + job.firstName + ':',
        text(draft.reply)
      ].join('\n')
    }
  }
}
