'use client'

import { useState, type CSSProperties, type KeyboardEvent } from 'react'

import './numbers.css'

import { CONTAINER, DISPLAY_FONT, SECTION_ANCHOR, useInView } from '@/components/landing/motion'
import { SectionIntro } from '@/components/landing/section-intro'

/**
 * Before and after, one weekly task at a time (2026-12-20).
 *
 * Follows the 9:14 PM story and puts hours on it: the same steps, by hand and
 * automated, side by side. Two tasks, switched by tabs: supplier invoices
 * (the finance work I did by hand for a decade) and new leads (the broadest
 * case). The automated column keeps a person wherever the builds keep one,
 * so approvals show up as the reader's own time rather than disappearing.
 * Timings are illustrative and say so; the audit times the real steps.
 */

/** One step of a task; `label` is what happens by hand. */
type Step = {
  label: string

  /** Minutes per item, by hand. */
  byHand: number

  /** What replaces the step. */
  auto: string

  /** Seconds per item when automated. */
  autoSeconds: number

  /** True when the automated step is still a person's, e.g. an approval. */
  person?: boolean
}

type Task = {
  key: string
  tab: string
  title: string
  perWeek: number
  unit: string
  steps: Step[]

  /** Why the automated side is not zero, or what stays with people. */
  keeps: string
}

const TASKS: Task[] = [
  {
    key: 'invoices',
    tab: 'Supplier invoices',
    title: 'Supplier invoices',
    perWeek: 60,
    unit: 'invoices',
    steps: [
      { label: 'Save the PDF from the email', byHand: 1, auto: 'Picked up from the inbox', autoSeconds: 2 },
      { label: 'Key it into QuickBooks', byHand: 5, auto: 'Read and keyed by AI', autoSeconds: 4 },
      { label: 'Match it to the PO and delivery note', byHand: 6, auto: 'Matched three ways', autoSeconds: 2 },
      { label: 'Chase the approver', byHand: 4, auto: 'Approved in Slack', autoSeconds: 30, person: true },
      { label: 'Post it and update the log', byHand: 2, auto: 'Posted and logged', autoSeconds: 3 }
    ],
    keeps: 'Approval stays with a person. That click is the only time left on the automated side.'
  },
  {
    key: 'leads',
    tab: 'New leads',
    title: 'New enquiries',
    perWeek: 40,
    unit: 'enquiries',
    steps: [
      { label: 'Copy the enquiry into the CRM', byHand: 3, auto: 'Logged, duplicates checked', autoSeconds: 1 },
      {
        label: 'Look the company up and score it',
        byHand: 6,
        auto: 'Read by AI, scored by your rules',
        autoSeconds: 3
      },
      { label: 'Decide who should call', byHand: 2, auto: 'Assigned, rep alerted in Slack', autoSeconds: 1 },
      { label: 'Write the first reply', byHand: 5, auto: 'Personal reply sent', autoSeconds: 1 },
      { label: 'Check nobody was missed', byHand: 4, auto: 'Manager alerted after 15 minutes', autoSeconds: 0 }
    ],
    keeps: 'The sales call itself stays yours. Only the admin around it goes.'
  }
]

/** "18 h", "13 h 20 m", "45 m", "0 h". */
function duration(minutes: number) {
  const total = Math.round(minutes)
  const h = Math.floor(total / 60)
  const m = total % 60

  if (h && m) return `${h} h ${m} m`
  if (h || !m) return `${h} h`

  return `${m} m`
}

const seconds = (s: number) => (s === 0 ? 'on its own' : s < 60 ? `${s} s` : `${Math.round(s / 60)} min`)

export function BeforeAfterSection() {
  const { ref, inView } = useInView<HTMLDivElement>(0.15)
  const [active, setActive] = useState(0)
  const task = TASKS[active]

  const handMinutes = task.steps.reduce((sum, step) => sum + step.byHand, 0) * task.perWeek
  const personSeconds = task.steps.filter(step => step.person).reduce((sum, step) => sum + step.autoSeconds, 0)
  const autoMinutes = (personSeconds * task.perWeek) / 60

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + TASKS.length) % TASKS.length

    setActive(next)
    document.getElementById(`ba-tab-${TASKS[next].key}`)?.focus()
  }

  return (
    <section id='before-after' className={`${SECTION_ANCHOR} num`}>
      <div className={CONTAINER}>
        <SectionIntro
          title={
            <>
              Same work.
              <br />A fraction of the hours.
            </>
          }
          blurb='One weekly task, step by step, done by hand and then by the system. Pick the one closest to yours.'
        />

        <div ref={ref} className='ba' data-in={inView || undefined}>
          <div className='ba-tabs' role='tablist' aria-label='Choose a task' onKeyDown={onTabKey}>
            {TASKS.map((item, index) => (
              <button
                key={item.key}
                id={`ba-tab-${item.key}`}
                type='button'
                role='tab'
                className='ba-tab'
                aria-selected={index === active}
                aria-controls='ba-panel'
                tabIndex={index === active ? 0 : -1}
                onClick={() => setActive(index)}
              >
                {item.tab}
              </button>
            ))}
          </div>

          <div id='ba-panel' role='tabpanel' aria-labelledby={`ba-tab-${task.key}`} className='ba-panel' key={task.key}>
            <div className='ba-col' data-side='hand'>
              <p className='ba-head'>
                <span>By hand</span>
                <span>
                  {task.perWeek} {task.unit} a week
                </span>
              </p>
              <ol className='ba-steps'>
                {task.steps.map((step, index) => (
                  <li key={step.label} style={{ '--i': index } as CSSProperties}>
                    <span>{step.label}</span>
                    <span className='ba-time'>{step.byHand} min</span>
                  </li>
                ))}
              </ol>
              <p className='ba-total'>
                <strong style={{ fontFamily: DISPLAY_FONT }}>{duration(handMinutes)}</strong>
                <span>a week of your team&rsquo;s time</span>
              </p>
            </div>

            <div className='ba-col' data-side='auto'>
              <p className='ba-head'>
                <span>Automated</span>
                <span>
                  {task.perWeek} {task.unit} a week
                </span>
              </p>
              <ol className='ba-steps'>
                {task.steps.map((step, index) => (
                  <li key={step.auto} data-person={step.person || undefined} style={{ '--i': index } as CSSProperties}>
                    <span>{step.auto}</span>
                    <span className='ba-time'>
                      {step.person ? `${seconds(step.autoSeconds)} · you` : seconds(step.autoSeconds)}
                    </span>
                  </li>
                ))}
              </ol>
              <p className='ba-total'>
                <strong style={{ fontFamily: DISPLAY_FONT }}>{duration(autoMinutes)}</strong>
                <span>a week of your team&rsquo;s time</span>
              </p>
            </div>
          </div>

          <p className='ba-note'>{task.keeps} Timings are illustrative; the audit times your real steps.</p>
        </div>
      </div>
    </section>
  )
}
