'use client'

import { useState, type CSSProperties, type KeyboardEvent } from 'react'

import { ChevronLeft, ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'

import { CONTAINER, ICON_STROKE, SECTION } from '@/components/landing/motion'
import { SectionIntro } from '@/components/landing/section-intro'
import { ProcessScene } from '@/components/landing/scenes/process-scene'
import { pad, SheetHeader } from '@/components/landing/sheet'
import { ENGAGEMENTS, PROCESS } from '@/lib/portfolio'

/**
 * How it works, as a pinned drawing sheet (benchmarked on Studio Okafor's
 * featured project, 2026-11-08).
 *
 * The sheet holds still while the page scrolls past it, and each half-screen
 * of scroll turns to the next of the six steps: its number, title, summary
 * and a spec of what the step takes from the client and hands back, beside
 * a captioned frame that plays that step of one invoice job as a short
 * Stageshow scene (scenes/). A rail along the top groups the
 * steps by engagement and jumps to any of them.
 *
 * It replaced a tab explorer that played through the steps on a timer. Scroll
 * drives this one, so it never changes under a reader who has stopped.
 *
 * The drafting details follow the benchmark's featured sheet: a dimension
 * line over the frame giving the step's timing, an accent rule along the
 * frame's top edge tagged with the document it holds, a scale ruler down the
 * page's right margin whose marker travels with the scroll, and a ticked
 * "02 / 06" counter under the step.
 *
 * Phones, short screens and reduced motion get the same steps as a ruled
 * list; CSS shows one or the other, never both.
 */

const STEPS = PROCESS.length

/** The steps grouped by engagement, with that engagement's duration. Phases
 *  are in ENGAGEMENTS order: audit, build, retainer. */
const PHASES = (['Audit', 'Build', 'Retainer'] as const).map((name, index) => ({
  name,
  duration: ENGAGEMENTS[index]?.duration,
  steps: PROCESS.flatMap((step, stepIndex) => (step.phase === name ? [stepIndex] : []))
}))

/** What each step hands over, as the frame's tag names it. */
const DELIVERABLES = ['Call notes', 'Opportunity list', 'System map', 'Build log', 'Test report', 'Live system']

/** Where each step begins along the counter's track, plus its far end. */
const TICKS = Array.from({ length: STEPS + 1 }, (_, index) => index / STEPS)

const durationOf = (phase: string) => PHASES.find(item => item.name === phase)?.duration

/** What a step takes and gives, as the rows of a drawing's title block. */
function StepSpec({ step }: { step: (typeof PROCESS)[number] }) {
  return (
    <dl className='proc-spec'>
      <div>
        <dt>Phase</dt>
        <dd>
          {step.phase} · {durationOf(step.phase)}
        </dd>
      </div>
      <div>
        <dt>When</dt>
        <dd>{step.timing}</dd>
      </div>
      <div>
        <dt>From you</dt>
        <dd>{step.fromYou}</dd>
      </div>
      <div>
        <dt>You get</dt>
        <dd>{step.youGet}</dd>
      </div>
    </dl>
  )
}

export function HowItWorksSection({ sheet = false }: { sheet?: boolean }) {
  const [active, setActive] = useState(0)

  const step = PROCESS[active]
  const progress = STEPS > 1 ? active / (STEPS - 1) : 1
  const barFill = (active + 1) / STEPS

  const goTo = (index: number) => {
    setActive(Math.min(STEPS - 1, Math.max(0, index)))
  }

  const onRailKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = (active + (event.key === 'ArrowRight' ? 1 : -1) + STEPS) % STEPS

    goTo(next)
    document.getElementById(`proc-step-tab-${next}`)?.focus()
  }

  return (
    <section id='process' className={SECTION}>
      <div className={CONTAINER}>
        {sheet && <SheetHeader number={3} title='Process · Audit, build, retainer' />}

        <SectionIntro
          title='A clear path from problem to reliable system.'
          blurb='You will always know what is happening, what comes next and what I need from you.'
          margin='mb-12 lg:mb-6'
          titleClassName='mt-6 max-w-[18ch] text-[clamp(2.5rem,5vw,5.2rem)]'
        />

        <div className='proc-sheet' style={{ '--steps': STEPS } as CSSProperties}>
          <div className='proc-stage'>
            <nav className='proc-rail' aria-label='Process steps' onKeyDown={onRailKey}>
              {PHASES.map(phase => (
                <div key={phase.name} className='proc-rail-phase'>
                  <p className='proc-rail-label'>
                    <b>{phase.name}</b> · {phase.duration}
                  </p>
                  <div className='proc-rail-steps'>
                    {phase.steps.map(index => (
                      <button
                        key={PROCESS[index].step}
                        id={`proc-step-tab-${index}`}
                        type='button'
                        className='proc-rail-step'
                        data-state={index === active ? 'on' : index < active ? 'past' : undefined}
                        aria-current={index === active ? 'step' : undefined}
                        onClick={() => goTo(index)}
                      >
                        {PROCESS[index].step} {PROCESS[index].label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </nav>

            {/* A scale down the right margin; its marker animates to the active step. */}
            <div className='proc-ruler' aria-hidden='true'>
              <motion.span
                className='proc-ruler-mark'
                animate={{ y: `${progress * 100}%` }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              >
                <span>{step.step}</span>
              </motion.span>
            </div>

            <div className='proc-body'>
              <div className='proc-steps'>
                {PROCESS.map((item, index) => (
                  <article key={item.step} className='proc-step' data-on={index === active || undefined}>
                    <h3 className='proc-title'>{item.label}</h3>
                    <p className='proc-summary'>{item.summary}</p>
                    <StepSpec step={item} />
                    <p className='proc-desc'>{item.desc}</p>
                    <p className='proc-count'>
                      <span>
                        <b>{item.step}</b> / {pad(STEPS)}
                      </span>
                      <span className='proc-bar' aria-hidden='true'>
                        <motion.i
                          animate={{ scaleX: barFill }}
                          transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                        />
                        {TICKS.map(at => (
                          <em key={at} style={{ '--at': at } as CSSProperties} />
                        ))}
                      </span>
                      <span className='proc-nav-btns'>
                        <button
                          type='button'
                          className='wk-rail-arrow'
                          aria-label='Previous process step'
                          disabled={active === 0}
                          onClick={() => goTo(active - 1)}
                        >
                          <ChevronLeft size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
                        </button>
                        <button
                          type='button'
                          className='wk-rail-arrow'
                          aria-label='Next process step'
                          disabled={active === STEPS - 1}
                          onClick={() => goTo(active + 1)}
                        >
                          <ChevronRight size={14} strokeWidth={ICON_STROKE} aria-hidden='true' />
                        </button>
                      </span>
                    </p>
                  </article>
                ))}
              </div>

              <figure className='proc-figure' aria-hidden='true'>
                {/* A dimension line, as over a drawing: what this step spans. */}
                <p className='proc-dim'>
                  <span>{step.timing}</span>
                </p>
                <div className='proc-frame'>
                  {/* The accent rule along the frame's top edge, tagged with
                      the document the step hands over. */}
                  <p className='proc-level'>
                    <span key={active}>{DELIVERABLES[active]}</span>
                  </p>
                  {PROCESS.map((item, index) => (
                    <div key={item.step} className='proc-visual' data-on={index === active || undefined}>
                      <ProcessScene step={index} on={index === active} />
                    </div>
                  ))}
                </div>
                <figcaption className='proc-caption'>
                  <span>
                    Fig. {step.step} · <b>{step.label}</b>
                  </span>
                  <span>
                    {step.phase} · {step.timing}
                  </span>
                </figcaption>
              </figure>
            </div>
          </div>
        </div>

        <ol className='proc-list'>
          {PROCESS.map((item, index) => (
            <li key={item.step}>
              <span className='sheet-mono'>{item.step}</span>
              <div>
                <h3 className='proc-title'>{item.label}</h3>
                <p className='proc-summary'>{item.summary}</p>
                <p className='proc-desc'>{item.desc}</p>
              </div>
              <StepSpec step={item} />
              <div className='proc-list-fig'>
                <ProcessScene step={index} />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}
