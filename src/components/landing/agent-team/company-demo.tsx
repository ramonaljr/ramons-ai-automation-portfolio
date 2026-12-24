'use client'

import { useState, type CSSProperties } from 'react'

import { ArrowRight, UserCheck } from 'lucide-react'

import { countRoles, openLabel, type AgentRun } from '@/lib/agent-run'
import { AgentTeamDemo, PLACE_ICONS } from './agent-team-demo'
import './agent-team.css'

/** The owner and the departments. With only one department, its screen is shown directly. */
export function CompanyDemo({ runs }: { runs: AgentRun[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const [cameFrom, setCameFrom] = useState<string | null>(null)

  if (runs.length === 1) return <AgentTeamDemo run={runs[0]} />

  const opened = runs.find(run => run.slug === open)

  if (opened) {
    return (
      <AgentTeamDemo
        key={opened.slug}
        run={opened}
        onBack={() => {
          setCameFrom(opened.slug)
          setOpen(null)
        }}
      />
    )
  }

  const { ai, automation } = countRoles(runs)

  return (
    <div className='atd'>
      <header className='atd-head'>
        <div>
          <h3>A one-person company with {ai + automation} roles</h3>
          <p>
            {runs[0].company}, its customer and its prices are made up.{' '}
            {runs.some(run => run.draft)
              ? 'Open a department to step through it. Some steps are placeholders until real runs are recorded.'
              : 'Open a department to step through a real run.'}
          </p>
        </div>
        <span className='atd-tag'>Sample data</span>
      </header>

      <div className='atd-card atd-owner'>
        <span className='atd-icon'>
          <UserCheck aria-hidden='true' />
        </span>
        <p>
          <b>You, the owner</b>
          Approve anything that goes out
        </p>
      </div>
      <div className='atd-stem' aria-hidden='true' />

      <ul className='atd-deps' data-count={runs.length} style={{ '--count': runs.length } as CSSProperties}>
        {runs.map(run => {
          const Icon = PLACE_ICONS[run.icon]
          const roles = countRoles([run])

          return (
            <li key={run.slug} className='atd-card atd-dep'>
              <span className='atd-icon'>
                <Icon aria-hidden='true' />
              </span>
              <h4>
                {/* Its click area covers the card, so the card keeps a real heading. */}
                <button
                  type='button'
                  aria-label={openLabel(run)}
                  onClick={() => setOpen(run.slug)}
                  autoFocus={run.slug === cameFrom}
                >
                  {run.department}
                </button>
              </h4>
              <p>{run.title}</p>
              <span className='atd-roles'>
                <span data-kind='ai'>{roles.ai} AI</span>
                <span>{roles.automation} Automation</span>
              </span>
              <span className='atd-open' aria-hidden='true'>
                Open <ArrowRight />
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
