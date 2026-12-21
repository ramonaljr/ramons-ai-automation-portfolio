'use client'

import { useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'

import { motion, useScroll, useTransform } from 'motion/react'

import './numbers.css'

import { CONTAINER, DISPLAY_FONT, SECTION_ANCHOR, useInView, usePrefersReducedMotion } from '@/components/landing/motion'
import { SectionIntro } from '@/components/landing/section-intro'
import { ToolMark } from '@/components/landing/tool-stack-section'
import { useCallBrief } from '@/components/landing/call-brief-context'
import { TASK_TO_CASE_STUDY } from '@/lib/call-brief'
import { toolNamed } from '@/lib/portfolio'

/**
 * Before and after, one weekly task at a time (2026-12-20).
 *
 * Follows the 9:14 PM story and puts hours on it: the same steps, by hand and
 * automated, side by side. Six tasks, switched by tabs, each
 * drawn from a built case study: supplier invoices, new leads, customer
 * support, payment reminders, new hire onboarding and document filing. The automated column keeps a person wherever the builds keep one,
 * so approvals show up as the reader's own time rather than disappearing.
 * Timings are illustrative and say so; the audit times the real steps.
 *
 * Two cards (layout the same day): by hand on a light card, each step with a
 * bar for its minutes; automated on a dark card, where the steps run one
 * after another when the section comes into view. As each automated step
 * finishes, its tool lights up, the line to the next step draws, its time
 * and check appear, and the same step on the hand card is struck through.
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

  /** The tool the step happens in, named as in src/lib/portfolio.ts TOOLS. */
  tool: string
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
      {
        label: 'Save the PDF from the email',
        tool: 'Gmail',
        byHand: 1,
        auto: 'Picked up from the inbox',
        autoSeconds: 2
      },
      { label: 'Key it into QuickBooks', tool: 'OpenAI', byHand: 5, auto: 'Read and keyed by AI', autoSeconds: 4 },
      {
        label: 'Match it to the PO and delivery note',
        tool: 'Airtable',
        byHand: 6,
        auto: 'Matched three ways',
        autoSeconds: 2
      },
      {
        label: 'Chase the approver',
        tool: 'Slack',
        byHand: 4,
        auto: 'Approved in Slack',
        autoSeconds: 30,
        person: true
      },
      { label: 'Post it and update the log', tool: 'QuickBooks', byHand: 2, auto: 'Posted and logged', autoSeconds: 3 }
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
      {
        label: 'Copy the enquiry into the CRM',
        tool: 'Airtable',
        byHand: 3,
        auto: 'Logged, duplicates checked',
        autoSeconds: 1
      },
      {
        label: 'Look the company up and score it',
        tool: 'OpenAI',
        byHand: 6,
        auto: 'Read by AI, scored by your rules',
        autoSeconds: 3
      },
      {
        label: 'Decide who should call',
        tool: 'Slack',
        byHand: 2,
        auto: 'Assigned, rep alerted in Slack',
        autoSeconds: 1
      },
      { label: 'Write the first reply', tool: 'Gmail', byHand: 5, auto: 'Personal reply sent', autoSeconds: 1 },
      {
        label: 'Check nobody was missed',
        tool: 'Slack',
        byHand: 4,
        auto: 'Manager alerted after 15 minutes',
        autoSeconds: 0
      }
    ],
    keeps: 'The sales call itself stays yours. Only the admin around it goes.'
  },
  {
    key: 'support',
    tab: 'Customer support',
    title: 'Customer messages',
    perWeek: 150,
    unit: 'messages',
    steps: [
      {
        label: 'Find the order the customer means',
        tool: 'Airtable',
        byHand: 3,
        auto: 'Order looked up',
        autoSeconds: 2
      },
      {
        label: 'Check the returns policy',
        tool: 'Google Drive',
        byHand: 2,
        auto: 'Answered from your policies',
        autoSeconds: 3
      },
      {
        label: 'Write and send the reply',
        tool: 'WhatsApp',
        byHand: 3,
        auto: 'Reply sent on WhatsApp',
        autoSeconds: 1
      },
      {
        label: 'Pass refund requests to a manager',
        tool: 'Slack',
        byHand: 2,
        auto: 'Refunds handed to a person in Slack',
        autoSeconds: 30,
        person: true
      },
      { label: 'Log the conversation', tool: 'Airtable', byHand: 1, auto: 'Conversation logged', autoSeconds: 1 }
    ],
    keeps: 'Refunds still go to a person. The quick look at each one is the time left.'
  },
  {
    key: 'reminders',
    tab: 'Payment reminders',
    title: 'Unpaid invoices',
    perWeek: 30,
    unit: 'reminders',
    steps: [
      { label: 'Pull the unpaid list', tool: 'QuickBooks', byHand: 3, auto: 'Unpaid invoices pulled', autoSeconds: 6 },
      { label: "Check the customer's history", tool: 'Pipedrive', byHand: 4, auto: 'History checked', autoSeconds: 1 },
      {
        label: 'Write a polite reminder',
        tool: 'OpenAI',
        byHand: 6,
        auto: 'Written by AI for this customer',
        autoSeconds: 3
      },
      {
        label: 'Warn the owner before a final notice',
        tool: 'Slack',
        byHand: 2,
        auto: 'Owner told before a final notice',
        autoSeconds: 1
      },
      { label: 'Send it and note it down', tool: 'Gmail', byHand: 2, auto: 'Sent and recorded', autoSeconds: 2 }
    ],
    keeps: 'A disputed invoice stops every reminder until a person sorts it out. The chasing is what goes.'
  },
  {
    key: 'onboarding',
    tab: 'New hire onboarding',
    title: 'New hires',
    perWeek: 4,
    unit: 'new hires',
    steps: [
      {
        label: 'Make their folder and checklist',
        tool: 'Google Drive',
        byHand: 15,
        auto: 'Folder and checklist made',
        autoSeconds: 2
      },
      {
        label: 'Add them to the staff list',
        tool: 'Airtable',
        byHand: 10,
        auto: 'Employee record added',
        autoSeconds: 3
      },
      {
        label: 'Book day-one orientation',
        tool: 'Google Calendar',
        byHand: 10,
        auto: 'Orientation booked',
        autoSeconds: 2
      },
      { label: 'Email IT and the manager', tool: 'Gmail', byHand: 10, auto: 'IT and manager told', autoSeconds: 1 },
      { label: 'Send the welcome email', tool: 'Gmail', byHand: 10, auto: 'Welcome email sent', autoSeconds: 1 }
    ],
    keeps: 'Welcoming the person on day one stays yours. Only the setup goes.'
  },
  {
    key: 'filing',
    tab: 'Document filing',
    title: 'Email attachments',
    perWeek: 80,
    unit: 'documents',
    steps: [
      { label: 'Download each attachment', tool: 'Gmail', byHand: 1, auto: 'Attachments picked up', autoSeconds: 2 },
      { label: 'Rename it by date and supplier', tool: 'Gemini', byHand: 2, auto: 'Named by AI', autoSeconds: 3 },
      { label: 'File it in the right folder', tool: 'Google Drive', byHand: 2, auto: 'Filed in Drive', autoSeconds: 2 },
      {
        label: 'Log it in the tracking sheet',
        tool: 'Google Sheets',
        byHand: 1,
        auto: 'Logged in Sheets',
        autoSeconds: 1
      },
      { label: 'Reply that it is filed', tool: 'Gmail', byHand: 1, auto: 'Receipt sent to the sender', autoSeconds: 1 }
    ],
    keeps: 'Signature logos are skipped and a failed step tries again. You only look when one fails three times.'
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

const AUTOMATED_SHARE = 0.6
const WEEKS_PER_MONTH = 52 / 12
const DEFAULT_RATE = 35

export function BeforeAfterSection() {
  const { ref, inView } = useInView<HTMLDivElement>(0.25)
  const reduced = usePrefersReducedMotion()
  const brief = useCallBrief()
  const [active, setActive] = useState(0)
  const wipeRef = useRef<HTMLDivElement>(null)

  const { scrollYProgress: wipeProgress } = useScroll({
    target: wipeRef,
    offset: ['start 0.98', 'start 0.48']
  })

  const wipeClip = useTransform(
    wipeProgress,
    [0, 1],
    ['inset(0% 100% 0% 0% round 1.9rem)', 'inset(0% 0% 0% 0% round 1.9rem)']
  )

  const task = TASKS[active]

  const longest = Math.max(...task.steps.map(step => step.byHand))
  const handMinutes = task.steps.reduce((sum, step) => sum + step.byHand, 0) * task.perWeek
  const personSeconds = task.steps.filter(step => step.person).reduce((sum, step) => sum + step.autoSeconds, 0)
  const autoMinutes = (personSeconds * task.perWeek) / 60
  const per = `${task.perWeek} ${task.unit} a week`
  const mapped = TASK_TO_CASE_STUDY[task.key]

  const selectTask = (index: number) => {
    setActive(index)
    const chosen = TASKS[index]
    const handMin = chosen.steps.reduce((sum, step) => sum + step.byHand, 0) * chosen.perWeek
    const pSec = chosen.steps.filter(step => step.person).reduce((sum, step) => sum + step.autoSeconds, 0)
    const autoMin = (pSec * chosen.perWeek) / 60

    brief.setTask({
      key: chosen.key,
      tab: chosen.tab,
      title: chosen.title,
      perWeek: chosen.perWeek,
      unit: chosen.unit,
      handHoursWeek: handMin / 60,
      autoMinutesWeek: autoMin,
      caseStudySlug: TASK_TO_CASE_STUDY[chosen.key]?.slug
    })
  }

  const sendToCalculator = () => {
    if (!mapped) return

    const rate = brief.savings?.rate ?? DEFAULT_RATE
    const byHand = mapped.suggestedPeople * mapped.suggestedHours * WEEKS_PER_MONTH
    const back = byHand * AUTOMATED_SHARE
    const perMonth = back * rate

    selectTask(active)
    brief.setSavings({
      people: mapped.suggestedPeople,
      hours: mapped.suggestedHours,
      rate,
      hoursByHandMonth: byHand,
      hoursBackMonth: back,
      savedMonth: perMonth,
      savedYear: perMonth * 12,
      customized: true
    })
    brief.seedCalculator({
      people: mapped.suggestedPeople,
      hours: mapped.suggestedHours,
      label: task.tab
    })
    document.getElementById('savings')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  }

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + TASKS.length) % TASKS.length

    selectTask(next)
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
                onClick={() => selectTask(index)}
              >
                {item.tab}
              </button>
            ))}
          </div>

          <div ref={wipeRef} id='ba-panel' role='tabpanel' aria-labelledby={`ba-tab-${task.key}`} className='ba-panel' key={task.key}>
            <div className='ba-card' data-side='hand'>
              <p className='ba-head'>
                <span>By hand</span>
                <span>{per}</span>
              </p>
              <ol className='ba-steps'>
                {task.steps.map((step, index) => (
                  <li key={step.label} style={{ '--i': index, '--w': step.byHand / longest } as CSSProperties}>
                    <span className='ba-icon'>
                      <ToolMark tool={toolNamed(step.tool)} size={16} />
                    </span>
                    <span className='ba-body'>
                      <span className='ba-label'>
                        <span className='ba-strike'>{step.label}</span>
                      </span>
                      <span className='ba-bar' aria-hidden='true' />
                    </span>
                    <span className='ba-time'>{step.byHand} min</span>
                  </li>
                ))}
              </ol>
              <p className='ba-total'>
                <strong style={{ fontFamily: DISPLAY_FONT }}>{duration(handMinutes)}</strong>
                <span>a week of your team&rsquo;s time</span>
              </p>
            </div>

            <motion.div className='ba-card-wipe' style={reduced ? undefined : { clipPath: wipeClip }}>
              <div className='ba-card h-full' data-side='auto'>
                <p className='ba-head'>
                  <span>
                    <span className='ba-live' aria-hidden='true' />
                    Automated
                  </span>
                  <span>{per}</span>
                </p>
                <ol className='ba-steps'>
                  {task.steps.map((step, index) => (
                    <li key={step.auto} data-person={step.person || undefined} style={{ '--i': index } as CSSProperties}>
                      <span className='ba-icon'>
                        <ToolMark tool={toolNamed(step.tool)} size={16} />
                      </span>
                      <span className='ba-body'>
                        <span className='ba-label'>{step.auto}</span>
                      </span>
                      <span className='ba-time'>
                        {step.person ? `${seconds(step.autoSeconds)}, you` : seconds(step.autoSeconds)}
                        <span className='ba-check' aria-hidden='true'>
                          <svg viewBox='0 0 12 12'>
                            <path d='M3 6.2 5 8.2 9 3.8' />
                          </svg>
                        </span>
                      </span>
                    </li>
                  ))}
                </ol>
                <p className='ba-total'>
                  <strong style={{ fontFamily: DISPLAY_FONT }}>{duration(autoMinutes)}</strong>
                  <span>a week of your team&rsquo;s time</span>
                </p>
              </div>
            </motion.div>
          </div>

          <div className='ba-footer'>
            <p className='ba-note'>{task.keeps} Timings are illustrative; the audit times your real steps.</p>
            <div className='ba-actions'>
              {mapped && (
                <a
                  href={`#portfolio`}
                  className='brief-save-btn'
                  onClick={() => selectTask(active)}
                >
                  See matching build
                </a>
              )}
              <button type='button' className='brief-save-btn' onClick={sendToCalculator}>
                Use in savings calculator &rarr;
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
