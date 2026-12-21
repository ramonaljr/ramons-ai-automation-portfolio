'use client'

import { useState, type CSSProperties } from 'react'

import './numbers.css'

import { CONTAINER, Cta, DISPLAY_FONT, SECTION_ANCHOR, useContactHref, useInView } from '@/components/landing/motion'
import { SectionIntro } from '@/components/landing/section-intro'
import { useCallBrief } from '@/components/landing/call-brief-context'
import { TASK_TO_CASE_STUDY } from '@/lib/call-brief'

/**
 * Savings calculator, placed just above Working together (2026-12-20).
 *
 * Three sliders describe one repetitive task; the result is the time and
 * money it costs, and how much of that comes back. There is no price and no
 * payback figure on purpose: the engagements are quoted on the call, so the
 * calculator only states what the reader's own numbers say. The automated
 * share is a stated planning assumption, not a promise; the audit measures
 * the real one.
 */

const AUTOMATED_SHARE = 0.6
const WEEKS_PER_MONTH = 52 / 12

type Field = {
  key: 'people' | 'hours' | 'rate'
  label: string
  min: number
  max: number
  step: number
  format: (value: number) => string
}

const FIELDS: Field[] = [
  {
    key: 'people',
    label: 'People doing the task',
    min: 1,
    max: 25,
    step: 1,
    format: v => `${v} ${v === 1 ? 'person' : 'people'}`
  },
  {
    key: 'hours',
    label: 'Hours each, every week',
    min: 1,
    max: 20,
    step: 1,
    format: v => `${v} h`
  },
  {
    key: 'rate',
    label: 'Cost of an hour',
    min: 10,
    max: 150,
    step: 5,
    format: v => `$${v}`
  }
]

const money = (value: number) =>
  value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export function SavingsCalculatorSection() {
  const { ref, inView } = useInView<HTMLDivElement>(0.15)
  const contactHref = useContactHref()
  const brief = useCallBrief()
  const [values, setValues] = useState({ people: 3, hours: 6, rate: 35 })
  const [appliedSeedVersion, setAppliedSeedVersion] = useState(0)

  const publish = (next: { people: number; hours: number; rate: number }) => {
    const byHand = next.people * next.hours * WEEKS_PER_MONTH
    const back = byHand * AUTOMATED_SHARE
    const perMonth = back * next.rate

    brief.setSavings({
      people: next.people,
      hours: next.hours,
      rate: next.rate,
      hoursByHandMonth: byHand,
      hoursBackMonth: back,
      savedMonth: perMonth,
      savedYear: perMonth * 12,
      customized: true
    })
  }

  // Apply explicit seed request from Before & After (BeforeAfterSection already
  // persisted the matching savings estimate into the brief store).
  if (brief.seedRequest && brief.seedRequest.version !== appliedSeedVersion) {
    setAppliedSeedVersion(brief.seedRequest.version)
    setValues(prev => ({
      people: brief.seedRequest!.people,
      hours: brief.seedRequest!.hours,
      rate: prev.rate
    }))
  }

  const hoursByHand = values.people * values.hours * WEEKS_PER_MONTH
  const hoursBack = hoursByHand * AUTOMATED_SHARE
  const savedMonth = hoursBack * values.rate
  const savedYear = savedMonth * 12

  const selectedTask = brief.selectedTask
  const taskSeed = selectedTask ? TASK_TO_CASE_STUDY[selectedTask.key] : null

  const results = [
    { value: `${Math.round(hoursBack)} h`, label: 'Back every month' },
    { value: money(savedMonth), label: 'Saved every month' },
    { value: money(savedYear), label: 'Saved in a year' }
  ]

  return (
    <section id='savings' className={`${SECTION_ANCHOR} num`}>
      <div className={CONTAINER}>
        <SectionIntro
          title={
            <>
              Put your own
              <br />
              numbers in.
            </>
          }
          blurb='Pick one task your team repeats every week. Slide to how it runs today and see what it costs, and what comes back.'
        />

        <div ref={ref} className='calc' data-in={inView || undefined}>
          <div className='calc-inputs'>
            {selectedTask && taskSeed && (
              <div className='mb-1 flex flex-wrap items-center gap-2'>
                <button
                  type='button'
                  className='brief-save-btn'
                  onClick={() => {
                    const next = {
                      people: taskSeed.suggestedPeople,
                      hours: taskSeed.suggestedHours,
                      rate: values.rate
                    }

                    setValues(next)
                    publish(next)
                  }}
                >
                  Pre-fill from &ldquo;{selectedTask.tab}&rdquo;
                </button>
              </div>
            )}
            {FIELDS.map((field, index) => {
              const id = `calc-${field.key}` // fixed: one calculator per page; useId drifted between server and client
              const value = values[field.key]
              const fill = ((value - field.min) / (field.max - field.min)) * 100

              return (
                <div key={field.key} className='calc-field' style={{ '--i': index } as CSSProperties}>
                  <label htmlFor={id} className='calc-label'>
                    <span>{field.label}</span>
                    <output htmlFor={id} style={{ fontFamily: DISPLAY_FONT }}>
                      {field.format(value)}
                    </output>
                  </label>
                  <input
                    id={id}
                    type='range'
                    className='calc-range'
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={value}
                    aria-valuetext={field.format(value)}
                    style={{ '--fill': `${fill}%` } as CSSProperties}
                    onChange={event => {
                      const next = { ...values, [field.key]: Number(event.target.value) }

                      setValues(next)
                      publish(next)
                    }}
                  />
                </div>
              )
            })}

            <p className='calc-today'>
              Today that is <strong>{Math.round(hoursByHand)} hours</strong> a month, or{' '}
              <strong>{money(hoursByHand * values.rate)}</strong> of your team&rsquo;s time.
            </p>
          </div>

          <div className='calc-out' aria-live='polite'>
            <dl className='calc-results'>
              {results.map(result => (
                <div key={result.label}>
                  <dt>{result.label}</dt>
                  <dd style={{ fontFamily: DISPLAY_FONT }}>{result.value}</dd>
                </div>
              ))}
            </dl>

            <p className='calc-note'>
              Assumes {AUTOMATED_SHARE * 100}% of the task can be automated. That is a planning figure, not a promise:
              the audit measures the real share for your work, and anything that needs a person stays with a person.
            </p>

            <Cta href={contactHref}>Book a free call</Cta>
            {brief.savings?.customized && (
              <p className='text-ink-3 text-xs'>Saved to your call brief · ready at booking</p>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
