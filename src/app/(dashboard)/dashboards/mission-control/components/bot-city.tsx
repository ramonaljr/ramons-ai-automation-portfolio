'use client'

import { useEffect, useMemo, useState, type FormEvent } from 'react'

import dynamic from 'next/dynamic'

import { Check, Crosshair, ExternalLink, Hand, Loader2, Maximize2, Minus, Plus, Undo2, X } from 'lucide-react'

import type { AgentRosterEntry } from '@/lib/mission-control/agents'
import { buildCity, type CityAgent } from '@/lib/mission-control/bot-city'
import { officeCounts, officeLayout, stateColors } from '@/lib/mission-control/bot-office'

import { useMissionControl } from '../mission-control-context'
import type { CameraRequest } from './bot-office-scene'
import './bot-city.css'

// three.js only runs in the browser, so the office loads after the rest of the page.
const BotOfficeScene = dynamic(() => import('./bot-office-scene'), {
  ssr: false,
  loading: () => <div className='mc-office-loading'>Opening the office…</div>
})

const stateLabels: Record<CityAgent['state'], string> = {
  idle: 'In the lounge',
  queued: 'Up next',
  working: 'Working',
  waiting_engine: 'Waiting for Hermes',
  needs_you: 'Needs you',
  blocked: 'Stuck',
  paused: 'Paused'
}

function canDraw3d() {
  try {
    const canvas = document.createElement('canvas')

    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduced(query.matches)

    update()
    query.addEventListener('change', update)

    return () => query.removeEventListener('change', update)
  }, [])

  return reduced
}

function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false)

  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse)')
    const update = () => setCoarse(query.matches)

    update()
    query.addEventListener('change', update)

    return () => query.removeEventListener('change', update)
  }, [])

  return coarse
}

/** True while the element is on screen and the tab is showing, so the office only draws when seen. */
function useOnScreen(element: HTMLElement | null) {
  const [inView, setInView] = useState(true)
  const [tabShown, setTabShown] = useState(true)

  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.05 })

    observer.observe(element)

    return () => observer.disconnect()
  }, [element])

  useEffect(() => {
    const update = () => setTabShown(document.visibilityState !== 'hidden')

    update()
    document.addEventListener('visibilitychange', update)

    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  return inView && tabShown
}

/** The panel for the agent you clicked: what it is doing, and Approve or Send back when a step waits on you. */
function AgentPanel({
  agent,
  room,
  following,
  onFollow,
  onClose,
  onOpenMission
}: {
  agent: CityAgent
  room: string
  following: boolean | null
  onFollow: () => void
  onClose: () => void
  onOpenMission?: (missionId: string) => void
}) {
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
    <aside className='mc-office-panel' aria-label={`${agent.name} details`}>
      <header>
        <span className='mc-office-dot' style={{ background: stateColors[agent.state] }} aria-hidden='true' />
        <div>
          <strong>{agent.name}</strong>
          <span>
            {room} · {stateLabels[agent.state]}
          </span>
        </div>
        <button type='button' className='mc-office-icon' onClick={onClose} aria-label='Close'>
          <X size={15} aria-hidden='true' />
        </button>
      </header>

      <p className='mc-office-bubble'>{agent.bubble}</p>

      {step && (
        <dl className='mc-office-facts'>
          <div>
            <dt>Step</dt>
            <dd>{step.title}</dd>
          </div>
          <div>
            <dt>Mission</dt>
            <dd>{step.missionTitle}</dd>
          </div>
          {agent.openSteps > 1 && (
            <div>
              <dt>Also open</dt>
              <dd>
                {agent.openSteps - 1} more step{agent.openSteps > 2 ? 's' : ''}
              </dd>
            </div>
          )}
        </dl>
      )}

      {agent.state === 'needs_you' && step && (
        <div className='mc-office-actions'>
          <button type='button' className='mc-btn-primary' disabled={busy} onClick={() => void approve()}>
            {mine && pendingCommand?.action === 'accept' ? (
              <Loader2 size={14} className='mc-spin' aria-hidden='true' />
            ) : (
              <Check size={14} aria-hidden='true' />
            )}{' '}
            Approve this step
          </button>
          {step.canReturn && (
            <button type='button' className='mc-btn-secondary' disabled={busy} onClick={() => setRejecting(v => !v)}>
              <Undo2 size={14} aria-hidden='true' /> Send back
            </button>
          )}
        </div>
      )}

      {rejecting && (
        <form className='mc-office-reject' onSubmit={event => void reject(event)}>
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
        <p className='mc-office-error' role='alert'>
          {error}
        </p>
      )}

      <div className='mc-office-links'>
        {following !== null && (
          <button type='button' className='mc-office-link' aria-pressed={following} onClick={onFollow}>
            <Crosshair size={13} aria-hidden='true' /> {following ? 'Following' : 'Follow'}
          </button>
        )}
        {step && onOpenMission && (
          <button type='button' className='mc-office-link' onClick={() => onOpenMission(step.missionId)}>
            <ExternalLink size={13} aria-hidden='true' /> Open mission
          </button>
        )}
      </div>
    </aside>
  )
}

export function BotCity({
  roster,
  onOpenMission
}: {
  roster: AgentRosterEntry[]
  onOpenMission?: (missionId: string) => void
}) {
  const { missionsData, runtime, liveUpdates } = useMissionControl()
  const [selected, setSelected] = useState<string | null>(null)
  const [following, setFollowing] = useState(true)
  const [webgl, setWebgl] = useState<boolean | null>(null)
  const [wheelZoom, setWheelZoom] = useState(false)
  const [touchUnlocked, setTouchUnlocked] = useState(false)
  const [cameraRequest, setCameraRequest] = useState<CameraRequest | null>(null)
  const [stage, setStage] = useState<HTMLDivElement | null>(null)
  const reducedMotion = useReducedMotion()
  const coarse = useCoarsePointer()
  const onScreen = useOnScreen(stage)
  const engineOnline = runtime?.status === 'current'

  // eslint-disable-next-line react-hooks/set-state-in-effect -- read after mount, so the server and first client render match
  useEffect(() => setWebgl(canDraw3d()), [])

  const districts = useMemo(
    () => buildCity({ roster, missions: missionsData?.missions ?? [], engineOnline }),
    [roster, missionsData, engineOnline]
  )

  const layout = useMemo(() => officeLayout(districts), [districts])
  const counts = useMemo(() => officeCounts(layout), [layout])

  const { agents, roomOf } = useMemo(() => {
    const byslug = new Map<string, CityAgent>()
    const rooms = new Map<string, string>()

    for (const district of districts) {
      for (const agent of district.agents) {
        byslug.set(agent.slug, agent)
        rooms.set(agent.slug, district.name)
      }
    }

    return { agents: byslug, roomOf: rooms }
  }, [districts])

  // The agents that need something from you, so you can jump to them without hunting the floor.
  const waiting = useMemo(
    () => Array.from(agents.values()).filter(agent => agent.state === 'needs_you' || agent.state === 'blocked'),
    [agents]
  )

  if (districts.length === 0) return null

  const selectedAgent = selected ? (agents.get(selected) ?? null) : null

  function pick(slug: string | null) {
    setSelected(slug)
    if (slug) setFollowing(true)
  }

  function camera(kind: CameraRequest['kind']) {
    if (kind === 'reset') setFollowing(false)
    setCameraRequest(prev => ({ id: (prev?.id ?? 0) + 1, kind }))
  }

  const panel = selectedAgent && (
    <AgentPanel
      key={selectedAgent.slug}
      agent={selectedAgent}
      room={roomOf.get(selectedAgent.slug) ?? ''}
      following={webgl ? following : null}
      onFollow={() => setFollowing(v => !v)}
      onClose={() => pick(null)}
      onOpenMission={onOpenMission}
    />
  )

  return (
    <section className='mc-city' aria-labelledby='mc-city-title'>
      <header className='mc-city-head'>
        <div>
          <h2 id='mc-city-title'>Bot City</h2>
          <p>
            Your agents&apos; office. Drag to turn, click inside and scroll to zoom, and click anyone to see what they are
            doing.
          </p>
        </div>
        <div className='mc-office-tools'>
          <label className='mc-office-jump'>
            <span>Go to</span>
            <select value={selected ?? ''} onChange={event => pick(event.target.value || null)}>
              <option value=''>Pick an agent</option>
              {districts.map(district => (
                <optgroup key={district.id} label={district.name}>
                  {district.agents.map(agent => (
                    <option key={agent.slug} value={agent.slug}>
                      {agent.name} · {stateLabels[agent.state]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        </div>
        {waiting.length > 0 && (
          <div className='mc-office-waiting' role='group' aria-label='Agents waiting'>
            {waiting.map(agent => (
              <button
                key={agent.slug}
                type='button'
                data-state={agent.state}
                aria-pressed={selected === agent.slug}
                onClick={() => pick(agent.slug)}
              >
                {agent.name} · {stateLabels[agent.state].toLowerCase()}
              </button>
            ))}
          </div>
        )}
      </header>

      {webgl === false ? (
        <div className='mc-office-fallback'>
          <p>This browser can&apos;t draw the 3D office, so here is where everyone is.</p>
          <ul>
            {Array.from(agents.values()).map(agent => (
              <li key={agent.slug}>
                <button type='button' onClick={() => pick(agent.slug)}>
                  <span className='mc-office-dot' style={{ background: stateColors[agent.state] }} aria-hidden='true' />
                  {agent.name} · {stateLabels[agent.state]}
                </button>
              </li>
            ))}
          </ul>
          {panel}
        </div>
      ) : (
        <div
          ref={setStage}
          className='mc-office-stage'
          onPointerDown={event => {
            if (event.pointerType === 'mouse') setWheelZoom(true)
          }}
          onPointerLeave={event => {
            if (event.pointerType === 'mouse') setWheelZoom(false)
          }}
        >
          {webgl && (
            <BotOfficeScene
              layout={layout}
              agents={agents}
              engineOnline={engineOnline}
              selected={selectedAgent ? selectedAgent.slug : null}
              following={following && Boolean(selectedAgent)}
              reducedMotion={reducedMotion}
              active={onScreen}
              wheelZoom={wheelZoom || (coarse && touchUnlocked)}
              touchLocked={coarse && !touchUnlocked}
              cameraRequest={cameraRequest}
              onSelect={pick}
            />
          )}
          {webgl && (
            <div className='mc-office-camera' role='group' aria-label='Camera'>
              <button type='button' onClick={() => camera('zoom-in')} aria-label='Zoom in'>
                <Plus size={15} aria-hidden='true' />
              </button>
              <button type='button' onClick={() => camera('zoom-out')} aria-label='Zoom out'>
                <Minus size={15} aria-hidden='true' />
              </button>
              <button type='button' onClick={() => camera('reset')} aria-label='Show the whole office'>
                <Maximize2 size={14} aria-hidden='true' />
              </button>
              {coarse && (
                <button
                  type='button'
                  aria-pressed={touchUnlocked}
                  onClick={() => setTouchUnlocked(v => !v)}
                  className='is-wide'
                >
                  <Hand size={14} aria-hidden='true' /> {touchUnlocked ? 'Done' : 'Move camera'}
                </button>
              )}
            </div>
          )}
          {panel}
        </div>
      )}

      <footer className='mc-office-status'>
        <span className='mc-office-conn' data-on={engineOnline ? 'true' : 'false'}>
          {engineOnline ? 'Hermes online' : 'Hermes offline'}
        </span>
        <span>{counts.atDesk} at desks</span>
        <span>{counts.lounge} in the lounge</span>
        <span data-attention={counts.yourDesk > 0 ? 'true' : undefined}>{counts.yourDesk} at your desk</span>
        <span data-attention={counts.helpDesk > 0 ? 'true' : undefined}>{counts.helpDesk} at the help desk</span>
        <span className='mc-office-live'>{liveUpdates ? 'Live' : 'Checking every minute'}</span>
      </footer>
    </section>
  )
}
