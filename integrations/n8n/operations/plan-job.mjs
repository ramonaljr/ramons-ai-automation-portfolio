/**
 * The rules of the Operations department: the job sheet check, parts, permits, the visit date
 * and the visit message. Plain code, no AI. The Code nodes of the workflow hold the same logic.
 * Every date is a plain calendar date, YYYY-MM-DD.
 */
const DATE = /^\d{4}-\d{2}-\d{2}$/
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const text = value => String(value ?? '').trim()
const utc = date => new Date(date + 'T00:00:00Z')

const addDays = (date, days) => {
  const next = utc(date)

  next.setUTCDate(next.getUTCDate() + days)

  return next.toISOString().slice(0, 10)
}

const whole = (value, min, what) => {
  const number = Number(value)

  if (text(value) === '' || !Number.isInteger(number) || number < min) throw new Error(what + ' is not a whole number of ' + min + ' or more')

  return number
}

const totals = lines => {
  const sum = new Map()

  for (const line of lines) sum.set(text(line.item), (sum.get(text(line.item)) ?? 0) + Number(line.qty))

  return sum
}

/** The date in the form's own time zone: n8n writes it at the start of the timestamp. */
export function arrivalDay(submittedAt) {
  const day = text(submittedAt).slice(0, 10)

  if (!DATE.test(day)) throw new Error('The date the form arrived is missing')

  return day
}

export function findQuote(rows, number) {
  const wanted = text(number).toUpperCase()
  const found = rows.filter(row => wanted && text(row.quoteNumber).toUpperCase() === wanted)

  if (!found.length) throw new Error('No accepted quote has the number ' + text(number))

  for (const row of found) whole(row.qty, 1, 'The quantity of ' + row.item + ' in quote ' + wanted)

  return {
    quoteNumber: text(found[0].quoteNumber),
    name: text(found[0].name),
    items: [...totals(found)].map(([item, qty]) => ({ item, qty }))
  }
}

/** Empty when the job sheet names exactly the quoted items and quantities. */
export function checkJobSheet(install, items) {
  const quoted = totals(items)
  const sheet = totals(install)

  return [...new Set([...quoted.keys(), ...sheet.keys()])]
    .filter(item => quoted.get(item) !== sheet.get(item))
    .map(item => item + ': quote ' + (quoted.get(item) ?? 0) + ', job sheet ' + (sheet.get(item) ?? 0))
    .join('; ')
}

export function orderParts(items, parts, today) {
  const wanted = new Map()

  for (const { item, qty } of items) {
    const rows = parts.filter(row => text(row.item) === item)

    if (!rows.length) throw new Error('No parts are listed for ' + item)

    for (const row of rows) {
      const name = text(row.part)
      const line = wanted.get(name) ?? { part: name, needed: 0, inStock: whole(row.inStock, 0, 'The stock of ' + name), days: 0 }

      line.needed += qty * whole(row.qtyPerItem, 1, 'The quantity per item of ' + name)
      line.days = Math.max(line.days, whole(row.daysToArrive, 0, 'The days to arrive of ' + name))
      wanted.set(name, line)
    }
  }

  const all = [...wanted.values()].map(line => ({ ...line, short: Math.max(0, line.needed - line.inStock) }))
  const waits = all.filter(line => line.short).map(line => line.days)

  return {
    lines: all.map(({ part, needed, inStock, short }) => ({ part, needed, inStock, short })),
    arrivalDate: waits.length ? addDays(today, Math.max(...waits)) : null
  }
}

/** One entry per task. A task that two items ask for keeps the longer time. */
export function permitTasks(items, rules, today) {
  const days = new Map()

  for (const rule of rules) {
    if (!items.some(line => line.item === text(rule.item))) continue

    const task = text(rule.task)

    days.set(task, Math.max(days.get(task) ?? 0, whole(rule.daysNeeded, 0, 'The days needed for ' + task)))
  }

  return [...days]
    .map(([task, needed]) => ({ task, dueDate: addDays(today, needed) }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.task.localeCompare(b.task))
}

/** The first weekday after the parts have arrived and the permits are due that is not booked. */
export function visitDate(today, arrivalDate, permits, schedule) {
  const booked = new Set(
    schedule
      .map(row => text(row.date))
      .filter(Boolean)
      .map(date => {
        if (!DATE.test(date)) throw new Error('The schedule has a date that is not YYYY-MM-DD: ' + date)

        return date
      })
  )

  const ready = [today, arrivalDate, ...permits.map(permit => permit.dueDate)].filter(Boolean).sort().at(-1)
  let day = addDays(ready, 1)

  while ([0, 6].includes(utc(day).getUTCDay()) || booked.has(day)) day = addDays(day, 1)

  return day
}

export const longDate = date => {
  const day = utc(date)

  return DAYS[day.getUTCDay()] + ' ' + day.getUTCDate() + ' ' + MONTHS[day.getUTCMonth()] + ' ' + day.getUTCFullYear()
}

export function visitMessage({ name, quoteNumber, items, date }) {
  return {
    subject: 'Your visit on ' + longDate(date),
    body: [
      'Hi ' + name + ',',
      '',
      'Thank you for accepting quote ' + quoteNumber + '. We can visit on ' + longDate(date) + ' for:',
      ...items.map(line => '- ' + line.qty + ' x ' + line.item),
      '',
      'Please reply to confirm that the date suits you.',
      '',
      'Brightfold Solar'
    ].join('\n')
  }
}
