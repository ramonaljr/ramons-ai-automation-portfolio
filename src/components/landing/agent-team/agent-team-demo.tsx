'use client'

import { useState, type CSSProperties } from 'react'

import {
  Check,
  ClipboardList,
  Mail,
  PenLine,
  Search,
  ShieldCheck,
  User,
  UserCheck,
  X,
  type LucideIcon
} from 'lucide-react'

import { StatusIcon, type WorkflowStatus } from '@/components/ui/status-icon'
import { placeStates, type AgentRun, type HandOff, type PlaceId, type PlaceState } from '@/lib/agent-run'
import './agent-team.css'

type Place = { id: PlaceId; name: string; role: string; icon: LucideIcon; col: number; row: number }

const PLACES: Place[] = [
  { id: 'customer', name: 'Customer', role: 'Asks for a quote', icon: User, col: 1, row: 2 },
  { id: 'lead', name: 'Lead agent', role: 'Plans the work', icon: ClipboardList, col: 2, row: 2 },
  { id: 'research', name: 'Research agent', role: 'Lists the facts', icon: Search, col: 3, row: 1 },
  { id: 'sales', name: 'Sales agent', role: 'Writes the quote', icon: PenLine, col: 3, row: 2 },
  { id: 'checker', name: 'Checking agent', role: 'Looks for mistakes', icon: ShieldCheck, col: 3, row: 3 },
  { id: 'owner', name: 'You', role: 'Approve the reply', icon: UserCheck, col: 4, row: 3 },
  { id: 'gmail', name: 'Gmail', role: 'Holds the draft', icon: Mail, col: 4, row: 2 }
]

/** Across is a percentage of the map; down is pixels, and must match the row height and gap in the CSS. */
const LINES: { ends: [PlaceId, PlaceId]; d: string }[] = [
  { ends: ['customer', 'lead'], d: 'M21.25 190H26.25' },
  { ends: ['lead', 'research'], d: 'M47.5 190C50.5 190 49.5 54 52.5 54' },
  { ends: ['research', 'sales'], d: 'M63.1 108V136' },
  { ends: ['sales', 'checker'], d: 'M63.1 244V272' },
  { ends: ['checker', 'owner'], d: 'M73.75 326H78.75' },
  { ends: ['owner', 'gmail'], d: 'M89.4 272V244' }
]

const NAMES = Object.fromEntries(PLACES.map(place => [place.id, place.name])) as Record<PlaceId, string>

const STATUS = { active: 'Working', done: 'Done', rejected: 'Sent back', waiting: 'Needs you' }

/** Each state has its own shape as well as its own colour. */
const ICONS = { active: 'in-progress', done: 'done', rejected: 'blocked', waiting: 'in-review' } satisfies Record<
  string,
  WorkflowStatus
>

/** The label on a card. The customer never works on anything, so has none. */
const labelOf = (id: PlaceId, state: Exclude<PlaceState, 'idle'>) => {
  if (id === 'customer') return null
  if (state === 'done' && id === 'owner') return 'Approved'
  if (state === 'done' && id === 'gmail') return 'Saved'

  return STATUS[state]
}

const joins = (step: HandOff, [a, b]: [PlaceId, PlaceId]) =>
  (step.from === a && step.to === b) || (step.from === b && step.to === a)

function Status({ state, label }: { state: Exclude<PlaceState, 'idle'>; label: string }) {
  return (
    <span className='atd-pill' data-state={state}>
      <StatusIcon size={14} status={ICONS[state]} label={null} />
      {label}
    </span>
  )
}

export function AgentTeamDemo({ run }: { run: AgentRun }) {
  const [index, setIndex] = useState(0)

  const step = run.steps[index]
  const last = index === run.steps.length - 1
  const noBack = index === 0 || last
  const states = placeStates(run, index)
  const action = last ? 'Play again' : step.status === 'waiting' ? 'Approve the reply' : 'Next step'

  return (
    <div className='atd'>
      <header className='atd-head'>
        <div>
          <h3>Quote request to approved reply</h3>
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

      <div className='atd-map' aria-hidden='true'>
        <svg className='atd-lines' viewBox='0 0 100 380' preserveAspectRatio='none'>
          {LINES.map(line => (
            <path key={line.ends.join()} d={line.d} data-state={joins(step, line.ends) ? step.status : undefined} />
          ))}
        </svg>
        {PLACES.map(({ id, name, role, icon: Icon, col, row }) => {
          const state = states[id] ?? 'idle'
          const label = state === 'idle' ? null : labelOf(id, state)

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
              <span>{role}</span>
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
                    {NAMES[item.from]} to {NAMES[item.to]}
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
