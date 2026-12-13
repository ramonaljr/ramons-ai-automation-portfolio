'use client'

import { useCallback, useEffect, useState } from 'react'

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

/** Hermes's chip for one lead, linking to its mission, and the follow-up day when one is set. */
export function LeadStateChip({ state }: { state: LeadState | undefined }) {
  if (!state) return null
  const followUp = followUpLabel(state)

  return (
    <span className='cdp-ao-lead'>
      <a
        className='cdp-ao-chip'
        data-state={state.state}
        href={missionHref(state.missionId)}
        target='_top'
        title='Open this lead’s mission in Mission Control'
      >
        Hermes · {leadStateLabels[state.state]}
      </a>
      {followUp ? <span className='cdp-ao-follow'>{followUp}</span> : null}
    </span>
  )
}

function Off({ children }: { children?: string }) {
  return <p className='cdp-muted cdp-ao-line'>{children ?? NOT_SWITCHED_ON}</p>
}

/** The Clients tab: one card per client with Waiting on you, Client notes and History. */
export function ClientsTab({ clients, data }: { clients: DeskClient[]; data: DeskAlwaysOn }) {
  if (clients.length === 0) {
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
      {clients.map(client => (
        <ClientCard key={client.engagementId} client={client} data={data} />
      ))}
    </>
  )
}

function ClientCard({ client, data }: { client: DeskClient; data: DeskAlwaysOn }) {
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
        <WaitingBlock waiting={data.waiting} items={waiting} />
        <NotesBlock engagementId={client.engagementId} />
        <HistoryBlock outbox={data.history} engagementId={client.engagementId} />
      </div>
    </section>
  )
}

function WaitingBlock({ waiting, items }: { waiting: DeskAlwaysOn['waiting']; items: WaitingItem[] }) {
  return (
    <div className='cdp-ao-block'>
      <h3>
        Waiting on you <span className='cdp-ao-count'>{waiting.state === 'ok' ? items.length : '–'}</span>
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
                <a href={missionHref(item.missionId)} target='_top'>
                  Open in Mission Control
                </a>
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

  // The memories route has no accept command: a proposed note normally becomes active when its step is
  // accepted. Accepting it here sets the proposal aside and saves the same note as Ramon's own (add would
  // refuse a duplicate of the open proposal, so the archive comes first).
  async function accept(note: ClientNote) {
    setBusy(note.id)
    setError('')

    try {
      const archived = await call('/api/mission-control/memories', { action: 'archive', id: note.id })

      if (archived.status >= 300) {
        setError(errorOf(archived, 'The note could not be accepted.'))

        return
      }

      const added = await call('/api/mission-control/memories', {
        action: 'add',
        engagementId,
        kind: note.kind,
        content: note.content
      })

      if (added.status >= 300) {
        setError(`${errorOf(added, 'The note could not be saved.')} It was set aside; add it again in Mission Control.`)
      }
    } catch {
      setError('The note could not be accepted.')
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
      {notes.state === 'ok' && count === 0 ? (
        <Off>No notes yet. Hermes proposes them as it works for this client.</Off>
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
      {error ? <p className='cdp-error'>{error}</p> : null}
    </div>
  )
}

function HistoryBlock({ outbox, engagementId }: { outbox: DeskAlwaysOn['history']; engagementId: string }) {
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
                      <a href={missionHref(item.missionId)} target='_top'>
                        Mission
                      </a>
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
