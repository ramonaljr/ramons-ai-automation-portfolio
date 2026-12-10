'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { formatClock } from '@/lib/mission-control/time'

import { getSpringCurve } from '../motion'

export type CronScheduleItem = {
  template: string
  cadence_days: number
  enabled: boolean
  next_at: string
  last_at: string | null
  last_mission: string | null
}

type TimelineRange = '7d' | '30d'

type DayOccurrence = {
  template: string
  label: string
  cadenceDays: number
  enabled: boolean
  atIso: string
  isDue: boolean
}

type DayBucket = {
  key: string
  dayOffset: number
  shortLabel: string
  fullLabel: string
  isToday: boolean
  occurrences: DayOccurrence[]
}

const MS_PER_DAY = 86_400_000

function startOfLocalDay(ms: number): number {
  const d = new Date(ms)

  d.setHours(0, 0, 0, 0)

  return d.getTime()
}

function formatDayShort(ms: number, dayOffset: number, range: TimelineRange): string {
  if (dayOffset === 0) return 'Today'
  const d = new Date(ms)

  if (range === '7d') {
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })
  }

  return String(d.getDate())
}

function formatDayFull(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  })
}

function humanizeTemplate(template: string): string {
  return template
    .replaceAll('_', ' ')
    .replace(/\b\w/g, char => char.toUpperCase())
}

export function CronTimeline({
  schedules,
  nowMs
}: {
  schedules: CronScheduleItem[]
  nowMs: number
}) {
  const [range, setRange] = useState<TimelineRange>('7d')
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const prevRangeRef = useRef<TimelineRange>('7d')

  useEffect(() => {
    if (prevRangeRef.current === range) return
    const dir = range === '30d' ? 10 : -10

    prevRangeRef.current = range
    const container = stripRef.current

    if (!container || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    const cols = Array.from(container.children) as HTMLElement[]
    const spring = getSpringCurve()

    cols.forEach((col, i) => {
      if (typeof col.animate !== 'function') return

      col.animate(
        [
          { opacity: 0, transform: `translateX(${dir}px)` },
          { opacity: 1, transform: 'none' }
        ],
        { duration: 500, delay: Math.min(i, 30) * 10, easing: spring, fill: 'backwards' }
      )
    })
  }, [range])

  const totalDays = range === '7d' ? 7 : 30

  const buckets = useMemo<DayBucket[]>(() => {
    const todayStart = startOfLocalDay(nowMs)
    const windowEnd = todayStart + totalDays * MS_PER_DAY

    const days: DayBucket[] = Array.from({ length: totalDays }, (_, idx) => {
      const dayMs = todayStart + idx * MS_PER_DAY

      return {
        key: `${range}-${idx}`,
        dayOffset: idx,
        shortLabel: formatDayShort(dayMs, idx, range),
        fullLabel: formatDayFull(dayMs),
        isToday: idx === 0,
        occurrences: []
      }
    })

    for (const schedule of schedules) {
      const nextMs = Date.parse(schedule.next_at)

      if (!Number.isFinite(nextMs)) continue

      const cadence = Math.max(1, Math.round(schedule.cadence_days || 1))
      const stepMs = cadence * MS_PER_DAY
      const label = humanizeTemplate(schedule.template)

      // If overdue and enabled, pin an occurrence on Today so operators see it
      if (nextMs < todayStart) {
        if (schedule.enabled && days[0]) {
          days[0].occurrences.push({
            template: schedule.template,
            label,
            cadenceDays: cadence,
            enabled: schedule.enabled,
            atIso: schedule.next_at,
            isDue: true
          })
        }


        // Advance cursor into the visible window
        const stepsBehind = Math.ceil((todayStart - nextMs) / stepMs)
        let cursor = nextMs + stepsBehind * stepMs

        while (cursor < windowEnd) {
          const dayIdx = Math.floor((cursor - todayStart) / MS_PER_DAY)

          if (dayIdx >= 0 && dayIdx < totalDays) {
            days[dayIdx].occurrences.push({
              template: schedule.template,
              label,
              cadenceDays: cadence,
              enabled: schedule.enabled,
              atIso: new Date(cursor).toISOString(),
              isDue: false
            })
          }

          cursor += stepMs
        }

        continue
      }

      let cursor = nextMs

      while (cursor < windowEnd) {
        const dayIdx = Math.floor((cursor - todayStart) / MS_PER_DAY)

        if (dayIdx >= 0 && dayIdx < totalDays) {
          days[dayIdx].occurrences.push({
            template: schedule.template,
            label,
            cadenceDays: cadence,
            enabled: schedule.enabled,
            atIso: new Date(cursor).toISOString(),
            isDue: dayIdx === 0 && cursor <= nowMs
          })
        }

        cursor += stepMs
      }
    }

    return days
  }, [schedules, nowMs, range, totalDays])

  const activeBucket =
    buckets.find(b => b.key === selectedDayKey) ??
    buckets.find(b => b.occurrences.length > 0) ??
    buckets[0]

  return (
    <section className='mc-ops-card mc-cron-timeline' aria-label='Scheduled run timeline'>
      <div className='mc-cron-timeline-head'>
        <div>
          <span className='mc-ops-eyebrow'>Projection</span>
          <h2 className='mc-ops-card-title'>Upcoming cadence strip</h2>
        </div>

        <div className='mc-ops-seg' role='group' aria-label='Timeline horizon'>
          <button
            type='button'
            className='mc-ops-seg-btn'
            aria-pressed={range === '7d'}
            onClick={() => {
              setRange('7d')
              setSelectedDayKey(null)
            }}
          >
            Next 7 days
          </button>
          <button
            type='button'
            className='mc-ops-seg-btn'
            aria-pressed={range === '30d'}
            onClick={() => {
              setRange('30d')
              setSelectedDayKey(null)
            }}
          >
            Month
          </button>
        </div>
      </div>

      <div className='mc-cron-legend' aria-label='Timeline legend'>
        <span className='mc-cron-legend-item'>
          <i className='mc-cron-dot mc-cron-dot-daily' aria-hidden='true' />
          Daily rhythm
        </span>
        <span className='mc-cron-legend-item'>
          <i className='mc-cron-dot mc-cron-dot-periodic' aria-hidden='true' />
          Periodic / Weekly
        </span>
        <span className='mc-cron-legend-item'>
          <i className='mc-cron-dot mc-cron-dot-paused' aria-hidden='true' />
          Paused
        </span>
        <span className='mc-cron-legend-item'>
          <i className='mc-cron-dot mc-cron-dot-due' aria-hidden='true' />
          Due now
        </span>
      </div>

      <div
        ref={stripRef}
        className={`mc-cron-strip ${range === '30d' ? 'is-month' : 'is-week'}`}
        role='group'
        aria-label={range === '7d' ? 'Next 7 days schedule' : 'Next 30 days schedule'}
      >
        {buckets.map(bucket => {
          const isSelected = activeBucket?.key === bucket.key

          const showLabel =
            range === '7d' || bucket.isToday || bucket.dayOffset % 5 === 0 || bucket.dayOffset === totalDays - 1

          return (
            <button
              key={bucket.key}
              type='button'
              className={`mc-cron-day ${bucket.isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}`}
              onClick={() => setSelectedDayKey(bucket.key)}
              aria-label={`${bucket.fullLabel}: ${bucket.occurrences.length} scheduled ${
                bucket.occurrences.length === 1 ? 'run' : 'runs'
              }`}
              aria-pressed={isSelected}
              title={`${bucket.fullLabel} (${bucket.occurrences.length})`}
            >
              <span className='mc-cron-dots' aria-hidden='true'>
                {bucket.occurrences.length === 0 ? (
                  <span className='mc-cron-dot mc-cron-dot-empty' />
                ) : (
                  bucket.occurrences.slice(0, 5).map((occ, idx) => {
                    const tone = !occ.enabled
                      ? 'mc-cron-dot-paused'
                      : occ.isDue
                        ? 'mc-cron-dot-due'
                        : occ.cadenceDays <= 1
                          ? 'mc-cron-dot-daily'
                          : 'mc-cron-dot-periodic'

                    return <span key={`${occ.template}-${idx}`} className={`mc-cron-dot ${tone}`} />
                  })
                )}
                {bucket.occurrences.length > 5 && (
                  <span className='mc-cron-dot-more'>+{bucket.occurrences.length - 5}</span>
                )}
              </span>
              <span className={`mc-cron-day-label ${showLabel ? '' : 'is-subtle'}`}>{bucket.shortLabel}</span>
            </button>
          )
        })}
      </div>

      {activeBucket && (
        <div className='mc-cron-detail' aria-live='polite'>
          <div className='mc-cron-detail-head'>
            <strong>{activeBucket.fullLabel}</strong>
            <span>
              {activeBucket.occurrences.length === 0
                ? 'No runs scheduled'
                : `${activeBucket.occurrences.length} scheduled ${
                    activeBucket.occurrences.length === 1 ? 'run' : 'runs'
                  }`}
            </span>
          </div>
          {activeBucket.occurrences.length > 0 && (
            <ul className='mc-cron-detail-list'>
              {activeBucket.occurrences.map((occ, idx) => (
                <li key={`${occ.template}-${idx}`} className='mc-cron-detail-item'>
                  <span
                    className={`mc-cron-dot ${
                      !occ.enabled
                        ? 'mc-cron-dot-paused'
                        : occ.isDue
                          ? 'mc-cron-dot-due'
                          : occ.cadenceDays <= 1
                            ? 'mc-cron-dot-daily'
                            : 'mc-cron-dot-periodic'
                    }`}
                    aria-hidden='true'
                  />
                  <span className='mc-cron-detail-name'>{occ.label}</span>
                  <span className='mc-cron-detail-meta'>
                    {occ.enabled ? (occ.isDue ? 'Due now' : formatClock(occ.atIso, false)) : 'Paused'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
