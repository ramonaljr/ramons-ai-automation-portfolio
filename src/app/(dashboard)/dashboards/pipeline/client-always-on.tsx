'use client'

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'

import { getSupabase } from '@/lib/supabase'

import {
  NOT_SWITCHED_ON,
  clientHistory,
  followUpLabel,
  historyStatusLabels,
  leadStateLabels,
  manilaDay,
  manilaTime,
  missionHref,
  parseClientNotes,
  parseLeadStates,
  parseOutboxItems,
  parseWaiting,
  switchedOff,
  unlinkedWaiting,
  waitingFor,
  waitingKindLabels,
  waitingText,
  type ClientNote,
  type DeskClient,
  type HistoryItem,
  type LeadState,
  type WaitingItem
} from './desk-always-on'

/**
 * The always-on parts of Leads & Pipeline. Each block loads on its own, so one that is not switched on yet
 * (its API answers 503 or 404) shows one muted line while the rest of the page works as before.
 */

export type Loaded<T> = { state: 'loading' } | { state: 'off' } | { state: 'error' } | { state: 'ok'; data: T }

type Answer = { status: number; data: unknown }

async function call(path: string, body?: object): Promise<Answer> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + (token ?? ''), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  return { status: response.status, data: await response.json().catch(() => ({})) }
}

async function load<T>(path: string, parse: (data: unknown) => T): Promise<Loaded<T>> {
  try {
    const answer = await call(path)

    if (switchedOff(answer.status)) return { state: 'off' }
    if (answer.status < 200 || answer.status >= 300) return { state: 'error' }

    return { state: 'ok', data: parse(answer.data) }
  } catch {
    return { state: 'error' }
  }
}

function errorOf(answer: Answer, fallback: string) {
  const message = (answer.data as { error?: unknown } | null)?.error

  return typeof message === 'string' && message ? message : fallback
}

function keep<T>(previous: Loaded<T>, next: Loaded<T>): Loaded<T> {
  return next.state === 'error' && previous.state === 'ok' ? previous : next
}

export type DeskAlwaysOn = {
  leadStates: Loaded<Record<string, LeadState>>
  waiting: Loaded<WaitingItem[]>
  history: Loaded<HistoryItem[]>
}

/** Loads Hermes's lead states, Waiting on you and the outbox together; reloads whenever version changes. */
export function useDeskAlwaysOn(version: number): DeskAlwaysOn {
  const [data, setData] = useState<DeskAlwaysOn>({
    leadStates: { state: 'loading' },
    waiting: { state: 'loading' },
    history: { state: 'loading' }
  })

  useEffect(() => {
    // Version 0 is before the page's first load; the first load bumps it, so this fetches once.
    if (version === 0) return
    let alive = true

    void Promise.all([
      load('/api/client-desk/lead-states', parseLeadStates),
      load('/api/mission-control/waiting', parseWaiting),
      load('/api/mission-control/outbox', parseOutboxItems)
    ]).then(([leadStates, waiting, outbox]) => {
      if (!alive) return

      // A refresh that fails keeps what is on screen rather than blanking it.
      setData(previous => ({
        leadStates: keep(previous.leadStates, leadStates),
        waiting: keep(previous.waiting, waiting),
        history: keep(previous.history, outbox)
      }))
    })

    return () => {
      alive = false
    }
  }, [version])

  return data
}

/** The muted line shown under the Leads inbox while Hermes's lead states are not available. */
export function LeadStatesNote({ states }: { states: DeskAlwaysOn['leadStates'] }) {
  if (states.state === 'off') return <p className='cdp-muted cdp-ao-line'>Hermes on leads: {NOT_SWITCHED_ON}</p>
  if (states.state === 'error')
    return <p className='cdp-muted cdp-ao-line'>Hermes on leads: can&apos;t load right now.</p>

  return null
}

/** A clickable mission link that prefers in-app navigation when onOpenMission is provided. */
function MissionLink({
  missionId,
  onOpenMission,
  className,
  title,
  children
}: {
  missionId: string | null | undefined
  onOpenMission?: (missionId: string) => void
  className?: string
  title?: string
  children: ReactNode
}) {
  return (
    <a
      className={className}
      href={missionHref(missionId)}
      title={title}
      onClick={event => {
        if (
          onOpenMission &&
          missionId &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.shiftKey &&
          !event.altKey &&
          event.button === 0
        ) {
          event.preventDefault()
          onOpenMission(missionId)
        }
      }}
    >
      {children}
    </a>
  )
}

/** Hermes's chip for one lead, linking to its mission, and the follow-up day when one is set. */
export function LeadStateChip({
  state,
  onOpenMission
}: {
  state: LeadState | undefined
  onOpenMission?: (missionId: string) => void
}) {
  if (!state) return null
  const followUp = followUpLabel(state)

  return (
    <span className='cdp-ao-lead'>
      <MissionLink
        className='cdp-ao-chip'
        missionId={state.missionId}
        onOpenMission={onOpenMission}
        title='Open this lead’s mission in Mission Control'
      >
        <span data-state={state.state}>Hermes · {leadStateLabels[state.state]}</span>
      </MissionLink>
      {followUp ? <span className='cdp-ao-follow'>{followUp}</span> : null}
    </span>
  )
}

function Off({ children }: { children?: string }) {
  return <p className='cdp-muted cdp-ao-line'>{children ?? NOT_SWITCHED_ON}</p>
}

/** The Clients tab: lead-stage waiting items (if any), plus one card per client with Waiting on you, Client notes and History. */
export function ClientsTab({
  clients,
  data,
  onOpenMission
}: {
  clients: DeskClient[]
  data: DeskAlwaysOn
  onOpenMission?: (missionId: string) => void
}) {
  const leadStageWaiting = data.waiting.state === 'ok' ? unlinkedWaiting(data.waiting.data) : []

  if (clients.length === 0 && leadStageWaiting.length === 0) {
    return (
      <section className='cdp-card'>
        <h2>Clients</h2>
        <p className='cdp-muted'>
          No clients yet. Use Make client on a lead or an outreach row, and their notes and drafts show here.
        </p>
      </section>
    )
  }

  return (
    <>
      {leadStageWaiting.length > 0 ? (
        <section className='cdp-card' aria-label='Waiting on you: Leads and general'>
          <h2>
            Waiting on you · Leads &amp; general{' '}
            <span className='cdp-muted'>· {leadStageWaiting.length} waiting on you</span>
          </h2>
          <p className='cdp-muted cdp-ao-line'>
            Items from lead-stage or general missions waiting on your decision in Mission Control before a client is
            linked.
          </p>
          <WaitingBlock waiting={data.waiting} items={leadStageWaiting} onOpenMission={onOpenMission} />
        </section>
      ) : null}
      {clients.length === 0 ? (
        <section className='cdp-card'>
          <h2>Clients</h2>
          <p className='cdp-muted'>
            No clients yet. Use Make client on a lead or an outreach row, and their notes and drafts show here.
          </p>
        </section>
      ) : null}
      {clients.map(client => (
        <ClientCard key={client.engagementId} client={client} data={data} onOpenMission={onOpenMission} />
      ))}
    </>
  )
}

function ClientCard({
  client,
  data,
  onOpenMission
}: {
  client: DeskClient
  data: DeskAlwaysOn
  onOpenMission?: (missionId: string) => void
}) {
  const waiting = data.waiting.state === 'ok' ? waitingFor(data.waiting.data, client.engagementId) : []

  return (
    <section className='cdp-card' aria-label={client.name}>
      <h2>
        {client.name}
        {waiting.length > 0 ? (
          <span className='cdp-muted'>
            {' '}
            · {waiting.length} waiting on you
          </span>
        ) : null}
      </h2>
      <div className='cdp-ao-grid'>
        <WaitingBlock waiting={data.waiting} items={waiting} onOpenMission={onOpenMission} />
        <NotesBlock engagementId={client.engagementId} />
        <HistoryBlock outbox={data.history} engagementId={client.engagementId} onOpenMission={onOpenMission} />
      </div>
    </section>
  )
}

function WaitingBlock({
  waiting,
  items,
  onOpenMission
}: {
  waiting: DeskAlwaysOn['waiting']
  items: WaitingItem[]
  onOpenMission?: (missionId: string) => void
}) {
  return (
    <div className='cdp-ao-block'>
      <h3>
        Waiting on you <span className='cdp-ao-count'>{waiting.state === 'ok' ? items.length : '-'}</span>
      </h3>
      {waiting.state === 'loading' ? <Off>Loading…</Off> : null}
      {waiting.state === 'off' ? <Off /> : null}
      {waiting.state === 'error' ? <Off>Can&apos;t load right now.</Off> : null}
      {waiting.state === 'ok' && items.length === 0 ? <Off>Nothing needs you for this client.</Off> : null}
      {items.length > 0 ? (
        <ul className='cdp-ao-list'>
          {items.map(item => (
            <li key={`${item.kind}:${item.id}`}>
              <span className='cdp-pill'>{waitingKindLabels[item.kind]}</span> {waitingText(item)}
              <div>
                <MissionLink missionId={item.missionId} onOpenMission={onOpenMission}>
                  Open in Mission Control
                </MissionLink>
                {item.missionTitle ? <span className='cdp-muted'> · {item.missionTitle}</span> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function NotesBlock({ engagementId }: { engagementId: string }) {
  const [notes, setNotes] = useState<Loaded<{ active: ClientNote[]; proposed: ClientNote[] }>>({ state: 'loading' })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [noteKind, setNoteKind] = useState<'fact' | 'decision' | 'preference'>('fact')
  const [noteContent, setNoteContent] = useState('')

  const refresh = useCallback(async () => {
    const result = await load(
      `/api/mission-control/memories?engagementId=${encodeURIComponent(engagementId)}`,
      data => parseClientNotes(data, engagementId)
    )

    // The memories route answers 200 with available false while its migration is not applied.
    setNotes(result.state === 'ok' && !result.data.available ? { state: 'off' } : result)
  }, [engagementId])

  useEffect(() => {
    // Loads this client's notes once the card is on screen.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void refresh()
  }, [refresh])

  async function archive(note: ClientNote) {
    setBusy(note.id)
    setError('')

    try {
      const answer = await call('/api/mission-control/memories', { action: 'archive', id: note.id })

      if (answer.status >= 300) setError(errorOf(answer, 'The note could not be archived.'))
    } catch {
      setError('The note could not be archived.')
    } finally {
      setBusy(null)
      void refresh()
    }
  }

  async function accept(note: ClientNote) {
    setBusy(note.id)
    setError('')

    try {
      const answer = await call('/api/mission-control/memories', {
        action: 'accept',
        id: note.id,
        content: note.content
      })

      if (answer.status >= 300) setError(errorOf(answer, 'The note could not be accepted.'))
    } catch {
      setError('The note could not be accepted.')
    } finally {
      setBusy(null)
      void refresh()
    }
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = noteContent.trim()

    if ([...trimmed].length < 10) {
      setError('Write at least 10 characters so Hermes has enough context.')

      return
    }

    setBusy('add')
    setError('')

    try {
      const answer = await call('/api/mission-control/memories', {
        action: 'add',
        engagementId,
        kind: noteKind,
        content: trimmed
      })

      if (answer.status >= 300) {
        setError(errorOf(answer, 'The note could not be saved.'))

        return
      }

      setNoteContent('')
      setNoteKind('fact')
      setAdding(false)
    } catch {
      setError('The note could not be saved.')
    } finally {
      setBusy(null)
      void refresh()
    }
  }

  const count = notes.state === 'ok' ? notes.data.active.length + notes.data.proposed.length : null

  return (
    <div className='cdp-ao-block'>
      <h3>
        Client notes <span className='cdp-ao-count'>{count ?? '–'}</span>
      </h3>
      {notes.state === 'loading' ? <Off>Loading…</Off> : null}
      {notes.state === 'off' ? <Off /> : null}
      {notes.state === 'error' ? <Off>Can&apos;t load right now.</Off> : null}
      {notes.state === 'ok' && count === 0 && !adding ? (
        <Off>No notes yet. Add one below, or Hermes proposes them as it works for this client.</Off>
      ) : null}
      {notes.state === 'ok' && notes.data.proposed.length > 0 ? (
        <ul className='cdp-ao-list' aria-label='Proposed notes'>
          {notes.data.proposed.map(note => (
            <li key={note.id} data-status='proposed'>
              <span className='cdp-pill'>{note.kind}</span>{' '}
              <span className='cdp-muted'>proposed{note.profile ? ` by ${note.profile}` : ''}</span>
              <div>{note.content}</div>
              <div className='cdp-ao-actions'>
                <button
                  type='button'
                  className='cdp-btn cdp-btn--small cdp-btn--primary'
                  disabled={busy !== null}
                  onClick={() => void accept(note)}
                >
                  {busy === note.id ? 'Saving…' : 'Accept'}
                </button>
                <button
                  type='button'
                  className='cdp-btn cdp-btn--small'
                  disabled={busy !== null}
                  onClick={() => void archive(note)}
                >
                  Dismiss
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {notes.state === 'ok' && notes.data.active.length > 0 ? (
        <ul className='cdp-ao-list' aria-label='Active notes'>
          {notes.data.active.map(note => (
            <li key={note.id}>
              <span className='cdp-pill'>{note.kind}</span> {note.content}
              <div className='cdp-ao-actions'>
                <button
                  type='button'
                  className='cdp-btn cdp-btn--small'
                  disabled={busy !== null}
                  onClick={() => {
                    if (window.confirm('Archive this note? Hermes stops using it for this client.')) void archive(note)
                  }}
                >
                  {busy === note.id ? 'Archiving…' : 'Archive'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {notes.state === 'ok' ? (
        adding ? (
          <form className='cdp-ao-note-form' onSubmit={event => void addNote(event)}>
            <div className='cdp-ao-note-row'>
              <select
                className='cdp-select'
                aria-label='Note kind'
                value={noteKind}
                disabled={busy !== null}
                onChange={event => setNoteKind(event.target.value as 'fact' | 'decision' | 'preference')}
              >
                <option value='fact'>Fact</option>
                <option value='decision'>Decision</option>
                <option value='preference'>Preference</option>
              </select>
              <input
                className='cdp-input'
                aria-label='Client note'
                placeholder='Fact, decision, or preference (10–500 chars)'
                minLength={10}
                maxLength={500}
                required
                disabled={busy !== null}
                value={noteContent}
                onChange={event => setNoteContent(event.target.value)}
              />
            </div>
            <div className='cdp-ao-actions'>
              <button type='submit' className='cdp-btn cdp-btn--small cdp-btn--primary' disabled={busy !== null}>
                {busy === 'add' ? 'Saving…' : 'Save note'}
              </button>
              <button
                type='button'
                className='cdp-btn cdp-btn--small'
                disabled={busy !== null}
                onClick={() => {
                  setAdding(false)
                  setError('')
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <div className='cdp-ao-actions'>
            <button
              type='button'
              className='cdp-btn cdp-btn--small'
              disabled={busy !== null}
              onClick={() => {
                setAdding(true)
                setError('')
              }}
            >
              + Add client note
            </button>
          </div>
        )
      ) : null}
      {error ? <p className='cdp-error'>{error}</p> : null}
    </div>
  )
}

function HistoryBlock({
  outbox,
  engagementId,
  onOpenMission
}: {
  outbox: DeskAlwaysOn['history']
  engagementId: string
  onOpenMission?: (missionId: string) => void
}) {
  const items = outbox.state === 'ok' ? clientHistory(outbox.data, engagementId) : []

  return (
    <div className='cdp-ao-block'>
      {/* The outbox snapshot covers today (plus anything that failed), so the history says so. */}
      <h3>
        History <span className='cdp-muted'>· Today</span>
      </h3>
      {outbox.state === 'loading' ? <Off>Loading…</Off> : null}
      {outbox.state === 'off' ? <Off /> : null}
      {outbox.state === 'error' ? <Off>Can&apos;t load right now.</Off> : null}
      {outbox.state === 'ok' && items.length === 0 ? <Off>Nothing drafted for this client today.</Off> : null}
      {items.length > 0 ? (
        <ul className='cdp-ao-list'>
          {items.map(item => {
            const at = item.sentAt ?? item.createdAt

            return (
              <li key={item.id}>
                <span className='cdp-pill' data-status={item.status}>
                  {historyStatusLabels[item.status]}
                </span>{' '}
                {item.title}
                <div className='cdp-muted'>
                  {[manilaDay(at), manilaTime(at)].filter(Boolean).join(', ')}
                  {item.missionId ? (
                    <>
                      {' · '}
                      <MissionLink missionId={item.missionId} onOpenMission={onOpenMission}>
                        Mission
                      </MissionLink>
                    </>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
