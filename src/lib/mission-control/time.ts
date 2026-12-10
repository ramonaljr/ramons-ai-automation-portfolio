/**
 * One clock format for Mission Control: 12-hour time in the owner's zone, with the date and zone on
 * timestamps so a reader never has to guess which day or zone a time belongs to.
 */
export const MISSION_CONTROL_TIME_ZONE = 'Asia/Manila'

type TimeInput = Date | string | number | null | undefined

function toDate(value: TimeInput): Date | null {
  if (value === null || value === undefined || value === '') return null

  const date = value instanceof Date ? value : new Date(value)

  return Number.isNaN(date.getTime()) ? null : date
}

/** Live clock text, for example "1:43:07 AM". */
export function formatClock(value: TimeInput, withSeconds = true): string {
  const date = toDate(value)

  if (!date) return '—'

  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' as const } : {}),
    hour12: true,
    timeZone: MISSION_CONTROL_TIME_ZONE
  })
}

/** Full timestamp, for example "Dec 10, 1:43 AM GMT+8". */
export function formatStamp(value: TimeInput, withSeconds = false): string {
  const date = toDate(value)

  if (!date) return '—'

  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' as const } : {}),
    hour12: true,
    timeZone: MISSION_CONTROL_TIME_ZONE,
    timeZoneName: 'short'
  })
}
