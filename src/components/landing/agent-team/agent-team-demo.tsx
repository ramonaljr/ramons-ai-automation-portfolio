'use client'

import { useState, type CSSProperties } from 'react'

import {
  ArrowLeft,
  Bell,
  BookOpen,
  Calculator,
  CalendarCheck,
  CalendarDays,
  Check,
  ClipboardList,
  FileCheck,
  Mail,
  Megaphone,
  MessageCircle,
  Package,
  PenLine,
  Receipt,
  Search,
  Send,
  ShieldCheck,
  Star,
  Sun,
  User,
  UserCheck,
  Wallet,
  X,
  type LucideIcon
} from 'lucide-react'

import { StatusIcon, type WorkflowStatus } from '@/components/ui/status-icon'
import { placeStates, type AgentRun, type HandOff, type IconName, type Place, type PlaceState } from '@/lib/agent-run'
import { COL_GAP, mapHeight, mapLines, placeAt, ROW_GAP, ROW_HEIGHT } from '@/lib/run-map'
import './agent-team.css'

export const PLACE_ICONS: Record<IconName, LucideIcon> = {
  user: User,
  clipboard: ClipboardList,
  search: Search,
  pen: PenLine,
  calculator: Calculator,
  shield: ShieldCheck,
  approve: UserCheck,
  mail: Mail,
  file: FileCheck,
  package: Package,
  bell: Bell,
  calendar: CalendarCheck,
  schedule: CalendarDays,
  receipt: Receipt,
  wallet: Wallet,
  book: BookOpen,
  sun: Sun,
  star: Star,
  send: Send,
  message: MessageCircle,
  megaphone: Megaphone
}

const KIND_LABELS: Partial<Record<Place['kind'], string>> = { ai: 'AI agent', automation: 'Automation' }

const STATUS = { active: 'Working', done: 'Done', rejected: 'Sent back', waiting: 'Needs you' }

/** Each state has its own shape as well as its own colour. */
const STATUS_ICONS = {
  active: 'in-progress',
  done: 'done',
  rejected: 'blocked',
  waiting: 'in-review'
} satisfies Record<string, WorkflowStatus>

/** The label on a card. Where the work comes from never works on anything, so has none. */
const labelOf = (kind: Place['kind'], state: Exclude<PlaceState, 'idle'>) => {
  if (kind === 'source') return null
  if (state === 'done' && kind === 'person') return 'Approved'
  if (state === 'done' && kind === 'app') return 'Saved'

  return STATUS[state]
}

const joins = (step: HandOff, [a, b]: readonly [string, string]) =>
  (step.from === a && step.to === b) || (step.from === b && step.to === a)

function Status({ state, label }: { state: Exclude<PlaceState, 'idle'>; label: string }) {
  return (
    <span className='atd-pill' data-state={state}>
      <StatusIcon size={14} status={STATUS_ICONS[state]} label={null} />
      {label}
    </span>
  )
}

/** One department, opened from the company's first screen. */
export function AgentTeamDemo({ run, onBack }: { run: AgentRun; onBack: () => void }) {
  const [index, setIndex] = useState(0)

  const step = run.steps[index]
  const last = index === run.steps.length - 1
  const noBack = index === 0 || last
  const states = placeStates(run, index)
  const action = last ? 'Play again' : step.status === 'waiting' ? run.approve : 'Next step'
  const names = Object.fromEntries(run.places.map(place => [place.id, place.name]))
  const height = mapHeight(run.places.length)

  const lines = mapLines(
    run.places.map(place => place.id),
    run.steps
  )

  return (
    <div className='atd'>
      <header className='atd-head'>
        <div>
          {/* Focus moves to this button, because the card that was pressed is gone. */}
          <button type='button' className='atd-all' onClick={onBack} autoFocus>
            <ArrowLeft aria-hidden='true' />
            All departments
          </button>
          <h3>{run.title}</h3>
          <p>
            {run.company}, its customer and its prices are made up.{' '}
            {run.draft ? (
              'These steps are placeholders until a real run is recorded.'
            ) : (
              <>
                The steps are from a real run on{' '}
                <time dateTime={run.ranOn}>
                  {new Date(`${run.ranOn}T00:00:00Z`).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    timeZone: 'UTC'
                  })}
                </time>
                .
              </>
            )}
          </p>
        </div>
        <span className='atd-tag'>Sample data</span>
      </header>

      {/* The map is only a picture, so the roles are also listed for screen readers. */}
      <ul className='sr-only' aria-label='Roles'>
        {run.places.map(
          ({ id, name, kind }) =>
            KIND_LABELS[kind] && (
              <li key={id}>
                {name}, {KIND_LABELS[kind]}
              </li>
            )
        )}
      </ul>

      <div
        className='atd-map'
        aria-hidden='true'
        style={
          { '--row-h': `${ROW_HEIGHT}px`, '--row-gap': `${ROW_GAP}px`, '--col-gap': `${COL_GAP}%` } as CSSProperties
        }
      >
        <svg className='atd-lines' viewBox={`0 0 100 ${height}`} preserveAspectRatio='none'>
          {lines.map(line => (
            <path key={line.ends.join()} d={line.d} data-state={joins(step, line.ends) ? step.status : undefined} />
          ))}
        </svg>
        {run.places.map(({ id, name, does, kind, icon }, i) => {
          const Icon = PLACE_ICONS[icon]
          const { col, row } = placeAt(i)
          const state = states[id] ?? 'idle'
          const label = state === 'idle' ? null : labelOf(kind, state)

          return (
            <div
              key={id}
              className='atd-card atd-place'
              data-state={state}
              data-now={id === step.from ? 'from' : id === step.to ? 'to' : undefined}
              style={{ '--col': col, '--row': row } as CSSProperties}
            >
              <span className='atd-icon'>
                <Icon />
              </span>
              {label && state !== 'idle' && <Status state={state} label={label} />}
              <b>{name}</b>
              {KIND_LABELS[kind] && <small>{KIND_LABELS[kind]}</small>}
              <span>{does}</span>
            </div>
          )
        })}
      </div>

      <div className='atd-body'>
        <div className='atd-card'>
          <div className='atd-progress' aria-hidden='true'>
            <i style={{ width: `${((index + 1) / run.steps.length) * 100}%` }} />
          </div>
          <div aria-live='polite' aria-atomic='true'>
            <p className='atd-count'>
              Step {index + 1} of {run.steps.length}
            </p>
            <h4>{step.title}</h4>
            <p>{step.detail}</p>
            {step.checks && (
              <ul className='atd-checks'>
                {step.checks.map(check => (
                  <li key={check.label} data-ok={check.ok}>
                    {check.ok ? <Check aria-hidden='true' /> : <X aria-hidden='true' />}
                    <span>
                      <span className='sr-only'>{check.ok ? 'Passed: ' : 'Failed: '}</span>
                      {check.label}
                      {!check.ok && check.note && <small>{check.note}</small>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {/* Outside the live region, so a long message is not read out on every step. */}
          {index === 0 && (
            <blockquote className='atd-reply'>
              <b>{run.request.name}</b>
              {run.request.message}
            </blockquote>
          )}
          {(step.status === 'waiting' || last) && (
            <blockquote className='atd-reply'>
              <b>{run.reply.subject}</b>
              {run.reply.body}
            </blockquote>
          )}

          <div className='atd-actions'>
            <button type='button' className='atd-next' onClick={() => setIndex(last ? 0 : index + 1)}>
              {action}
            </button>
            {/* Never removed or natively disabled: either would drop keyboard focus to the page. */}
            <button type='button' aria-disabled={noBack} onClick={() => !noBack && setIndex(index - 1)}>
              Back
            </button>
          </div>
        </div>

        <div className='atd-card atd-log'>
          <h4>Hand-offs so far</h4>
          <ol>
            {run.steps.slice(0, index + 1).map((item, i) => {
              const approved = item.status === 'waiting' && i < index
              const status = approved ? 'done' : item.status

              return (
                <li key={i}>
                  <span>
                    {names[item.from]} to {names[item.to]}
                  </span>
                  {item.at !== undefined && <span className='atd-time'>{Math.round(item.at)} s</span>}
                  <Status state={status} label={approved ? 'Approved' : STATUS[status]} />
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </div>
  )
}
