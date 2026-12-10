'use client'

import { useMemo, useState, type FormEvent } from 'react'

import { Check, Loader2, Undo2 } from 'lucide-react'

import type { AgentRosterEntry } from '@/lib/mission-control/agents'
import { buildCity, spotPosition, type CityAgent, type CitySpot } from '@/lib/mission-control/bot-city'

import { useMissionControl } from '../mission-control-context'
import './bot-city.css'

const spotLabels: Record<CitySpot, string> = {
  home: 'Home',
  workshop: 'Workshop',
  gate: 'Your desk',
  repair: 'Repair shop'
}

const stateLabels: Record<CityAgent['state'], string> = {
  idle: 'Idle',
  queued: 'Up next',
  working: 'Working',
  waiting_engine: 'Waiting for Hermes',
  needs_you: 'Needs you',
  blocked: 'Blocked',
  paused: 'Paused'
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('')
}

function AgentCard({ agent }: { agent: CityAgent }) {
  const { submitMissionCommand, busy, pendingCommand } = useMissionControl()
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const step = agent.step
  const mine = pendingCommand?.assignmentId === step?.assignmentId

  async function approve() {
    if (!step) return
    setError('')

    const result = await submitMissionCommand({
      action: 'accept',
      missionId: step.missionId,
      assignmentId: step.assignmentId,
      expectedVersion: step.version
    })

    if (!result.ok) setError(result.error ?? 'That did not go through.')
  }

  async function reject(event: FormEvent) {
    event.preventDefault()
    if (!step || !note.trim()) return
    setError('')

    const result = await submitMissionCommand({
      action: 'return',
      missionId: step.missionId,
      assignmentId: step.assignmentId,
      expectedVersion: step.version,
      note: note.trim()
    })

    if (result.ok) {
      setNote('')
      setRejecting(false)
    } else {
      setError(result.error ?? 'That did not go through.')
    }
  }

  return (
    <article className='mc-city-card' data-state={agent.state} id={`city-agent-${agent.slug}`}>
      <header>
        <span className='mc-city-token is-static' data-state={agent.state} aria-hidden='true'>
          {initials(agent.name)}
        </span>
        <div>
          <strong>{agent.name}</strong>
          <span>
            {agent.job} · {agent.engine} · up to {agent.maxAtOnce} at once
          </span>
        </div>
        <em className='mc-city-pill' data-state={agent.state}>
          {stateLabels[agent.state]}
        </em>
      </header>

      <p className='mc-city-bubble'>{agent.bubble}</p>
      {step && <p className='mc-city-mission'>Mission: {step.missionTitle}</p>}

      {agent.skills.length > 0 ? (
        <ul className='mc-city-skills' aria-label='Skills'>
          {agent.skills.map(skill => (
            <li key={skill}>{skill}</li>
          ))}
        </ul>
      ) : (
        <p className='mc-city-mission'>Thinks only, no tools</p>
      )}

      {agent.state === 'needs_you' && step && (
        <div className='mc-city-actions'>
          <button type='button' className='mc-btn-primary' disabled={busy} onClick={() => void approve()}>
            {mine && pendingCommand?.action === 'accept' ? (
              <Loader2 size={14} className='mc-spin' aria-hidden='true' />
            ) : (
              <Check size={14} aria-hidden='true' />
            )}{' '}
            Approve
          </button>
          {step.canReturn && (
            <button type='button' className='mc-btn-secondary' disabled={busy} onClick={() => setRejecting(v => !v)}>
              <Undo2 size={14} aria-hidden='true' /> Reject
            </button>
          )}
        </div>
      )}

      {rejecting && (
        <form className='mc-city-reject' onSubmit={event => void reject(event)}>
          <label>
            <span>What should {agent.name} change?</span>
            <input value={note} maxLength={1000} onChange={event => setNote(event.target.value)} autoFocus />
          </label>
          <button type='submit' className='mc-btn-secondary' disabled={busy || !note.trim()}>
            Send back
          </button>
        </form>
      )}

      {error && (
        <p className='mc-city-error' role='alert'>
          {error}
        </p>
      )}
    </article>
  )
}

export function BotCity({ roster }: { roster: AgentRosterEntry[] }) {
  const { missionsData, runtime, liveUpdates } = useMissionControl()
  const [focus, setFocus] = useState<string | null>(null)
  const engineOnline = runtime?.status === 'current'

  const districts = useMemo(
    () => buildCity({ roster, missions: missionsData?.missions ?? [], engineOnline }),
    [roster, missionsData, engineOnline]
  )

  if (districts.length === 0) return null

  return (
    <section className='mc-city' aria-labelledby='mc-city-title'>
      <header className='mc-city-head'>
        <div>
          <h2 id='mc-city-title'>Bot City</h2>
          <p>
            Each department is a district. Agents walk to the workshop while they work, to your desk when a step waits
            on you, and to the repair shop when they are stuck.
          </p>
        </div>
        <span className='mc-city-live' data-live={liveUpdates ? 'on' : 'off'}>
          {engineOnline ? 'Hermes online' : 'Hermes offline'} · {liveUpdates ? 'live' : 'checking every minute'}
        </span>
      </header>

      <div className='mc-city-grid'>
        {districts.map(district => {
          const bySpot = new Map<CitySpot, number>()

          return (
            <div key={district.id} className='mc-city-district'>
              <div className='mc-city-district-head'>
                <strong>{district.name}</strong>
                <span>{district.engine} district</span>
              </div>

              <div className='mc-city-map' role='group' aria-label={`${district.name} map`}>
                {(Object.keys(spotLabels) as CitySpot[]).map(spot => (
                  <span key={spot} className='mc-city-spot' data-spot={spot}>
                    {spotLabels[spot]}
                  </span>
                ))}

                {district.agents.map(agent => {
                  const index = bySpot.get(agent.spot) ?? 0

                  bySpot.set(agent.spot, index + 1)
                  const at = spotPosition(agent.spot, index)

                  return (
                    <button
                      key={agent.slug}
                      type='button'
                      className='mc-city-token'
                      data-state={agent.state}
                      data-focus={focus === agent.slug ? 'true' : undefined}
                      style={{ left: `${at.x}%`, top: `${at.y}%` }}
                      title={`${agent.name}: ${agent.bubble}`}
                      aria-label={`${agent.name}, ${stateLabels[agent.state]}. ${agent.bubble}`}
                      onClick={() => {
                        setFocus(agent.slug)
                        document
                          .getElementById(`city-agent-${agent.slug}`)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      }}
                    >
                      {initials(agent.name)}
                      {agent.state !== 'idle' && agent.state !== 'paused' && (
                        <span className='mc-city-speech'>{agent.bubble}</span>
                      )}
                    </button>
                  )
                })}
              </div>

              <div className='mc-city-cards'>
                {district.agents.map(agent => (
                  <AgentCard key={agent.slug} agent={agent} />
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
