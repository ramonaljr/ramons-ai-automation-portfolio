'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'

import {
  FOLLOW_UP_AFTER_DAYS,
  deskSummary,
  dueFollowUps,
  followUpPrompt,
  kickoffCommand,
  leadStatuses,
  manilaToday,
  needsFollowUp,
  outreachStatuses,
  outreachStatusLabels,
  pipelineCounts,
  pipelineStages,
  scorecardTotals,
  upworkStatuses,
  type ClientDeskCommand,
  type ClientDeskSnapshot,
  type Lead,
  type OutreachRow,
  type UpworkProposal
} from '@/lib/client-desk/pipeline'
import { getSupabase } from '@/lib/supabase'

import {
  ClientsTab,
  LeadStateChip,
  LeadStatesNote,
  useDeskAlwaysOn,
  type DeskAlwaysOn
} from '../../pipeline/client-always-on'
import { deskClients, missionHref } from '../../pipeline/desk-always-on'
import { publishPipelineSnapshot } from '../components/use-pipeline'
import './pipeline.css'

export type PipelineSubTab = 'leads' | 'outreach' | 'pipeline' | 'clients' | 'scorecard' | 'upwork'

export type PipelineViewProps = {
  initialTab?: PipelineSubTab
  onOpenWorkflow?: (missionId: string) => void
  onTabChange?: (tab: PipelineSubTab) => void
}

const TABS: ReadonlyArray<{ id: PipelineSubTab; label: string }> = [
  { id: 'leads', label: 'Leads inbox' },
  { id: 'outreach', label: 'Outreach' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'clients', label: 'Clients' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'upwork', label: 'Upwork log' }
]

type DeskEngagement = {
  id: string
  client: string
  project: string
  stage?: string | null
  updatedAt?: string
  kickoffMissionId?: string | null
}

type DeskSnapshot = ClientDeskSnapshot & {
  engagements?: DeskEngagement[]
}

type DeskCommand =
  | ClientDeskCommand
  | {
      action: 'lead_edit'
      id: string
      name: string
      company?: string | null
      email?: string | null
      channel?: string | null
      note?: string | null
      status?: (typeof leadStatuses)[number]
    }
  | {
      action: 'upwork_edit'
      id: string
      jobTitle: string
      jobUrl?: string | null
      sentOn?: string | null
      connects?: number | null
      bid?: string | null
      status?: (typeof upworkStatuses)[number]
      note?: string | null
    }

async function request<T>(path: string, body?: object): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + (token ?? ''), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) throw new Error((data as { error?: string }).error || 'Pipeline data is unavailable right now.')

  return data as T
}

function field(form: FormData, name: string) {
  const value = form.get(name)

  return typeof value === 'string' ? value.trim() : ''
}

function numberField(form: FormData, name: string) {
  const value = Number(field(form, name))

  return Number.isFinite(value) && value >= 0 ? Math.round(value) : 0
}

function toCount(value: string) {
  const n = Number(value)

  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0
}

function isPipelineSubTab(value: string | undefined): value is PipelineSubTab {
  return Boolean(value && TABS.some(item => item.id === value))
}

export function PipelineView({ initialTab = 'leads', onOpenWorkflow, onTabChange }: PipelineViewProps) {
  const [tab, setTab] = useState<PipelineSubTab>(isPipelineSubTab(initialTab) ? initialTab : 'leads')
  const [trackedInitialTab, setTrackedInitialTab] = useState(initialTab)
  const [snapshot, setSnapshot] = useState<DeskSnapshot | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const loadedAt = useRef(0)
  const alwaysOn = useDeskAlwaysOn(version)

  if (initialTab !== trackedInitialTab) {
    setTrackedInitialTab(initialTab)

    if (isPipelineSubTab(initialTab)) setTab(initialTab)
  }

  const load = useCallback(async () => {
    loadedAt.current = Date.now()

    try {
      const next = await request<DeskSnapshot>('/api/client-desk')

      setSnapshot(next)
      publishPipelineSnapshot(next)
      setError('')
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Pipeline data is unavailable right now.')
    }

    // Hermes lead states, Waiting on you and the outbox refresh alongside the pipeline numbers.
    setVersion(current => current + 1)
  }, [])

  useEffect(() => {
    let alive = true

    const fetchInitial = async () => {
      loadedAt.current = Date.now()

      try {
        const next = await request<DeskSnapshot>('/api/client-desk')

        if (!alive) return
        setSnapshot(next)
        publishPipelineSnapshot(next)
        setError('')
      } catch (problem) {
        if (!alive) return
        setError(problem instanceof Error ? problem.message : 'Pipeline data is unavailable right now.')
      }

      if (alive) setVersion(current => current + 1)
    }

    void fetchInitial()

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > 30_000) void load()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [load])

  const run = useCallback(async (command: DeskCommand): Promise<DeskSnapshot | null> => {
    setBusy(true)

    try {
      const next = await request<DeskSnapshot>('/api/client-desk', command)

      setSnapshot(next)
      publishPipelineSnapshot(next)
      setError('')

      return next
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'That change did not save.')

      return null
    } finally {
      setBusy(false)
    }
  }, [])

  const summary = useMemo(() => (snapshot ? deskSummary(snapshot, manilaToday()) : null), [snapshot])
  const waitingItems = alwaysOn.waiting.state === 'ok' ? alwaysOn.waiting.data : null
  const clients = useMemo(() => (snapshot ? deskClients(snapshot, waitingItems ?? []) : []), [snapshot, waitingItems])

  const kickoffByEngagement = useMemo(() => {
    const map = new Map<string, string>()

    if (Array.isArray(snapshot?.engagements)) {
      for (const engagement of snapshot.engagements) {
        if (engagement?.id && engagement.kickoffMissionId) map.set(engagement.id, engagement.kickoffMissionId)
      }
    }

    return map
  }, [snapshot])

  const tabCount = (id: PipelineSubTab) => {
    if (!summary) return 0
    if (id === 'leads') return summary.newLeads
    if (id === 'outreach') return summary.dueToday + summary.needsNudge
    if (id === 'upwork') return summary.openProposals
    if (id === 'clients') return waitingItems?.length ?? 0

    return 0
  }

  function choose(next: PipelineSubTab) {
    setTab(next)

    if (onTabChange) {
      onTabChange(next)
    } else if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '#pipeline:' + next)
    }
  }

  return (
    <section className='cdp mc-pipeline' aria-label='Leads and Pipeline'>
      <div className='cdp-wrap'>
        <header className='cdp-head'>
          <div>
            <h1>Leads &amp; Pipeline</h1>
            {summary ? (
              <p>
                {[
                  `${summary.newLeads} new ${summary.newLeads === 1 ? 'lead' : 'leads'}`,
                  summary.dueToday ? `${summary.dueToday} follow-${summary.dueToday === 1 ? 'up' : 'ups'} due` : null,
                  summary.needsNudge ? `${summary.needsNudge} with no reply in ${FOLLOW_UP_AFTER_DAYS}+ days` : null,
                  `${summary.sentThisWeek} sent this week`
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ) : null}
          </div>
          <button type='button' className='cdp-btn cdp-btn--small' disabled={busy} onClick={() => void load()}>
            Refresh
          </button>
        </header>

        <div className='cdp-tabs' role='tablist' aria-label='Pipeline sections'>
          {TABS.map(item => (
            <button
              key={item.id}
              type='button'
              role='tab'
              aria-selected={tab === item.id}
              className='cdp-btn cdp-tab'
              onClick={() => choose(item.id)}
            >
              {item.label}
              {tabCount(item.id) > 0 ? <span className='cdp-tab-count'>{tabCount(item.id)}</span> : null}
            </button>
          ))}
        </div>

        {error ? (
          <p className='cdp-error' role='alert'>
            {error}
          </p>
        ) : null}
        {!snapshot && !error ? <p className='cdp-muted'>Loading…</p> : null}

        {snapshot && tab === 'leads' ? (
          <LeadsTab
            snapshot={snapshot}
            busy={busy}
            run={run}
            onKeyMade={load}
            onOpenOutreach={() => choose('outreach')}
            onOpenWorkflow={onOpenWorkflow}
            leadStates={alwaysOn.leadStates}
            kickoffByEngagement={kickoffByEngagement}
          />
        ) : null}
        {snapshot && tab === 'outreach' ? (
          <OutreachTab
            rows={snapshot.outreach}
            busy={busy}
            run={run}
            onRefresh={load}
            onOpenWorkflow={onOpenWorkflow}
            leadStates={alwaysOn.leadStates}
            kickoffByEngagement={kickoffByEngagement}
          />
        ) : null}
        {snapshot && tab === 'pipeline' ? <PipelineTab rows={snapshot.outreach} busy={busy} run={run} /> : null}
        {snapshot && tab === 'clients' ? (
          <ClientsTab clients={clients} data={alwaysOn} onOpenMission={onOpenWorkflow} />
        ) : null}
        {snapshot && tab === 'scorecard' ? <ScorecardTab snapshot={snapshot} busy={busy} run={run} /> : null}
        {snapshot && tab === 'upwork' ? <UpworkTab snapshot={snapshot} busy={busy} run={run} /> : null}
      </div>
    </section>
  )
}

const ROWS_SHOWN = 10

/** The one action a row usually needs stays visible; the rest wait behind "More". */
function RowMore({ name, children }: { name: string; children: ReactNode }) {
  return (
    <details className='cdp-more'>
      <summary aria-label={`More actions for ${name}`}>More</summary>
      <div>{children}</div>
    </details>
  )
}

function ShowAll({ total, open, onToggle }: { total: number; open: boolean; onToggle: () => void }) {
  if (total <= ROWS_SHOWN) return null

  return (
    <button type='button' className='cdp-btn cdp-show-all' aria-expanded={open} onClick={onToggle}>
      {open ? 'Show fewer' : `Show all ${total}`}
    </button>
  )
}

type RunProps = { busy: boolean; run: (command: DeskCommand) => Promise<DeskSnapshot | null> }

// A won lead becomes a Client Desk client in one press. Once it is a client, a kickoff can be started in
// Mission Control, which plans the work with Hermes; anything that leaves the building still waits for approval.
function ClientActions({
  row,
  kind,
  busy,
  run,
  kickoffMissionId,
  onOpenWorkflow,
  onKickoffStarted
}: RunProps & {
  row: { id: string; name: string; company: string | null; status: string; engagementId?: string | null }
  kind: 'lead' | 'outreach'
  kickoffMissionId?: string | null
  onOpenWorkflow?: (missionId: string) => void
  onKickoffStarted?: () => void
}) {
  const [kickoff, setKickoff] = useState<'idle' | 'starting' | 'started' | string>('idle')
  const [startedMissionId, setStartedMissionId] = useState<string | null>(null)

  async function makeClient() {
    if (!window.confirm(`Mark ${row.name} as won and add them as a client in Client Desk?`)) return
    await run({ action: kind === 'lead' ? 'lead_to_client' : 'outreach_to_client', id: row.id })
  }

  if (!row.engagementId) {
    if (row.status === 'lost' || row.status === 'dismissed') return null

    return (
      <button type='button' className='cdp-btn cdp-btn--small' disabled={busy} onClick={() => void makeClient()}>
        Make client
      </button>
    )
  }

  async function startKickoff(engagementId: string) {
    if (
      !window.confirm(
        `Start a client kickoff in Mission Control for ${row.company || row.name}? Hermes plans the work; nothing is sent without your approval.`
      )
    )
      return
    setKickoff('starting')

    try {
      const created = await request<{ id?: string; mission?: { id?: string } }>(
        '/api/mission-control/missions',
        kickoffCommand({ ...row, engagementId }, crypto.randomUUID())
      )

      setStartedMissionId(created?.mission?.id ?? created?.id ?? null)
      setKickoff('started')
      onKickoffStarted?.()
    } catch (problem) {
      setKickoff(problem instanceof Error ? problem.message : 'The kickoff did not start.')
    }
  }

  const activeMissionId = startedMissionId ?? kickoffMissionId ?? null

  return (
    <span className='cdp-client-actions'>
      <a className='cdp-btn cdp-btn--small' href='/dashboard#projects'>
        Client made
      </a>{' '}
      {kickoff === 'started' || activeMissionId ? (
        <a
          className='cdp-btn cdp-btn--small cdp-btn--primary'
          href={missionHref(activeMissionId)}
          onClick={event => {
            if (
              onOpenWorkflow &&
              activeMissionId &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey &&
              event.button === 0
            ) {
              event.preventDefault()
              onOpenWorkflow(activeMissionId)
            }
          }}
        >
          Kickoff started
        </a>
      ) : (
        <button
          type='button'
          className='cdp-btn cdp-btn--small cdp-btn--primary'
          disabled={kickoff === 'starting'}
          onClick={() => void startKickoff(row.engagementId as string)}
        >
          {kickoff === 'starting' ? 'Starting...' : 'Start kickoff'}
        </button>
      )}
      {kickoff !== 'idle' && kickoff !== 'starting' && kickoff !== 'started' ? (
        <span className='cdp-error'> {kickoff}</span>
      ) : null}
    </span>
  )
}

function SampleTag({ show }: { show: boolean }) {
  return show ? <span className='cdp-pill cdp-pill--sample'>Sample</span> : null
}

function LeadEditRow({
  lead,
  busy,
  hasStates,
  onSave,
  onCancel
}: {
  lead: Lead
  busy: boolean
  hasStates: boolean
  onSave: (payload: Extract<DeskCommand, { action: 'lead_edit' }>) => Promise<void>
  onCancel: () => void
}) {
  const [name, setName] = useState(lead.name)
  const [email, setEmail] = useState(lead.email ?? '')
  const [company, setCompany] = useState(lead.company ?? '')
  const [channel, setChannel] = useState(lead.channel ?? '')
  const [note, setNote] = useState(lead.note ?? '')
  const [validationError, setValidationError] = useState('')

  function submit() {
    const trimmedName = name.trim()

    if (!trimmedName) {
      setValidationError('Name is required.')

      return
    }

    setValidationError('')
    void onSave({
      action: 'lead_edit',
      id: lead.id,
      name: trimmedName,
      company: company.trim() || null,
      email: email.trim() || null,
      channel: channel.trim() || null,
      note: note.trim() || null
    })
  }

  return (
    <tr>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit name for ${lead.name}`}
            value={name}
            maxLength={160}
            required
            disabled={busy}
            onChange={event => setName(event.target.value)}
          />
          <input
            className='cdp-input'
            aria-label={`Edit email for ${lead.name}`}
            type='email'
            placeholder='Email'
            value={email}
            maxLength={254}
            disabled={busy}
            onChange={event => setEmail(event.target.value)}
          />
          {validationError ? <span className='cdp-error'>{validationError}</span> : null}
        </div>
      </td>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit company for ${lead.name}`}
            placeholder='Company'
            value={company}
            maxLength={160}
            disabled={busy}
            onChange={event => setCompany(event.target.value)}
          />
        </div>
      </td>
      <td>
        <div className='cdp-inline-edit'>
          <span className='cdp-muted'>{lead.source}</span>
          <input
            className='cdp-input'
            aria-label={`Edit channel for ${lead.name}`}
            placeholder='Channel'
            value={channel}
            maxLength={60}
            disabled={busy}
            onChange={event => setChannel(event.target.value)}
          />
        </div>
      </td>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit note for ${lead.name}`}
            placeholder='Note'
            value={note}
            maxLength={2000}
            disabled={busy}
            onChange={event => setNote(event.target.value)}
          />
        </div>
      </td>
      <td className='cdp-muted'>{lead.status[0].toUpperCase() + lead.status.slice(1)}</td>
      {hasStates ? <td /> : null}
      <td style={{ whiteSpace: 'nowrap' }}>
        <button type='button' className='cdp-btn cdp-btn--small cdp-btn--primary' disabled={busy} onClick={submit}>
          {busy ? 'Saving…' : 'Save'}
        </button>{' '}
        <button type='button' className='cdp-btn cdp-btn--small' disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </td>
    </tr>
  )
}

function LeadsTab({
  snapshot,
  busy,
  run,
  onKeyMade,
  onOpenOutreach,
  onOpenWorkflow,
  leadStates,
  kickoffByEngagement
}: RunProps & {
  snapshot: DeskSnapshot
  onKeyMade: () => void
  onOpenOutreach: () => void
  onOpenWorkflow?: (missionId: string) => void
  leadStates: DeskAlwaysOn['leadStates']
  kickoffByEngagement: Map<string, string>
}) {
  const [newKey, setNewKey] = useState('')
  const [keyError, setKeyError] = useState('')
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null)
  const [addingOutreachId, setAddingOutreachId] = useState<string | null>(null)
  const [outreachNotice, setOutreachNotice] = useState('')
  const [showAll, setShowAll] = useState(false)
  const fresh = snapshot.leads.filter(lead => lead.status === 'new').length

  // The Hermes column shows only once lead states load; until then one muted line says why.
  const states = leadStates.state === 'ok' ? leadStates.data : null

  const inOutreachIds = useMemo(
    () => new Set(snapshot.outreach.map(row => row.leadId).filter((id): id is string => Boolean(id))),
    [snapshot.outreach]
  )

  async function addLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)

    const saved = await run({
      action: 'lead_add',
      name: field(form, 'name'),
      company: field(form, 'company') || null,
      email: field(form, 'email') || null,
      channel: field(form, 'channel') || null,
      note: field(form, 'note') || null
    })

    if (saved) formElement.reset()
  }

  async function saveLeadEdit(payload: Extract<DeskCommand, { action: 'lead_edit' }>) {
    const saved = await run(payload)

    if (saved) setEditingLeadId(null)
  }

  async function addToOutreach(lead: Lead) {
    setAddingOutreachId(lead.id)
    setOutreachNotice('')

    try {
      const saved = await run({ action: 'lead_to_outreach', id: lead.id })

      if (saved) setOutreachNotice(`Added ${lead.name} to Outreach.`)
    } finally {
      setAddingOutreachId(null)
    }
  }

  async function makeKey() {
    if (snapshot.ingestKeySet && !window.confirm('Make a new key? The old key stops working right away.')) return

    try {
      const result = await request<{ key: string }>('/api/client-desk/ingest-key', {})

      setNewKey(result.key)
      setKeyError('')
      onKeyMade()
    } catch (problem) {
      setKeyError(problem instanceof Error ? problem.message : 'Could not make a new key.')
    }
  }

  return (
    <>
      <section className='cdp-card'>
        <h2>
          Leads inbox <span className='cdp-muted'>· {fresh} new</span>
        </h2>
        {snapshot.leads.length > 0 ? <LeadStatesNote states={leadStates} /> : null}
        {outreachNotice ? (
          <p className='cdp-muted' role='status'>
            {outreachNotice}{' '}
            <button type='button' className='cdp-btn cdp-btn--small' onClick={onOpenOutreach}>
              View Outreach
            </button>
          </p>
        ) : null}
        {snapshot.leads.length === 0 ? (
          <p className='cdp-muted'>No leads yet. Add one below, or connect a form or n8n flow with the inbox key.</p>
        ) : (
          <div className='cdp-table-wrap'>
            <table className='cdp-table'>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Source</th>
                  <th>Note</th>
                  <th>Status</th>
                  {states ? <th>Hermes</th> : null}
                  <th />
                </tr>
              </thead>
              <tbody>
                {(showAll ? snapshot.leads : snapshot.leads.slice(0, ROWS_SHOWN)).map(lead =>
                  editingLeadId === lead.id ? (
                    <LeadEditRow
                      key={lead.id}
                      lead={lead}
                      busy={busy}
                      hasStates={Boolean(states)}
                      onSave={saveLeadEdit}
                      onCancel={() => setEditingLeadId(null)}
                    />
                  ) : (
                    <tr key={lead.id}>
                      <td>
                        {lead.name} <SampleTag show={lead.isSample} />
                        {lead.email ? <div className='cdp-muted'>{lead.email}</div> : null}
                      </td>
                      <td>{lead.company ?? '-'}</td>
                      <td>
                        {lead.source}
                        {lead.channel ? <div className='cdp-muted'>{lead.channel}</div> : null}
                      </td>
                      <td>
                        <span className='cdp-clamp' title={lead.note ?? undefined}>
                          {lead.note ?? ''}
                        </span>
                      </td>
                      <td>
                        <select
                          className='cdp-select'
                          aria-label={`Status for ${lead.name}`}
                          value={lead.status}
                          disabled={busy}
                          onChange={event =>
                            void run({
                              action: 'lead_status',
                              id: lead.id,
                              status: event.target.value as (typeof leadStatuses)[number]
                            })
                          }
                        >
                          {leadStatuses.map(status => (
                            <option key={status} value={status}>
                              {status[0].toUpperCase() + status.slice(1)}
                            </option>
                          ))}
                        </select>
                      </td>
                      {states ? (
                        <td>
                          <LeadStateChip state={states[lead.id]} onOpenMission={onOpenWorkflow} />
                        </td>
                      ) : null}
                      <td>
                        {inOutreachIds.has(lead.id) ? (
                          <span className='cdp-pill cdp-pill--good'>In outreach</span>
                        ) : (
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            disabled={busy}
                            onClick={() => void addToOutreach(lead)}
                          >
                            {addingOutreachId === lead.id ? 'Adding…' : 'Add to outreach'}
                          </button>
                        )}{' '}
                        <RowMore name={lead.name}>
                          <ClientActions
                            row={lead}
                            kind='lead'
                            busy={busy}
                            run={run}
                            kickoffMissionId={lead.engagementId ? kickoffByEngagement.get(lead.engagementId) : null}
                            onOpenWorkflow={onOpenWorkflow}
                            onKickoffStarted={() => void onKeyMade()}
                          />{' '}
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            disabled={busy}
                            onClick={() => setEditingLeadId(lead.id)}
                          >
                            Edit
                          </button>{' '}
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Delete ${lead.name} from the Leads inbox? This can't be undone.`))
                                void run({ action: 'lead_delete', id: lead.id })
                            }}
                          >
                            Delete
                          </button>
                        </RowMore>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
        <ShowAll total={snapshot.leads.length} open={showAll} onToggle={() => setShowAll(open => !open)} />
      </section>

      <details className='cdp-card cdp-fold'>
        <summary>Add a lead</summary>
        <form className='cdp-form' onSubmit={event => void addLead(event)}>
          <label>
            Name
            <input className='cdp-input' name='name' required maxLength={160} />
          </label>
          <label>
            Company
            <input className='cdp-input' name='company' maxLength={160} />
          </label>
          <label>
            Email
            <input className='cdp-input' name='email' type='email' maxLength={254} />
          </label>
          <label>
            Channel
            <input className='cdp-input' name='channel' placeholder='LinkedIn, referral…' maxLength={60} />
          </label>
          <label>
            Note
            <input className='cdp-input' name='note' maxLength={2000} />
          </label>
          <button type='submit' className='cdp-btn cdp-btn--primary' disabled={busy}>
            Add lead
          </button>
        </form>
      </details>

      <details className='cdp-card cdp-fold'>
        <summary>Connect a lead source</summary>
        <p className='cdp-muted'>
          Forms and n8n flows send leads to <code>/api/client-desk/leads</code> with the inbox key in the{' '}
          <code>X-Client-Desk-Key</code> header. Each lead needs a <code>leadKey</code> and a <code>name</code>; a
          repeated <code>leadKey</code> is ignored, so retries are safe.
        </p>
        <p>{snapshot.ingestKeySet ? 'An inbox key is set.' : 'No inbox key yet.'}</p>
        <button type='button' className='cdp-btn' onClick={() => void makeKey()}>
          {snapshot.ingestKeySet ? 'Make a new key' : 'Make an inbox key'}
        </button>
        {newKey ? (
          <div style={{ marginTop: 12 }}>
            <p className='cdp-muted'>Copy this key now. It is shown only once and only its hash is kept.</p>
            <p className='cdp-key'>{newKey}</p>
          </div>
        ) : null}
        {keyError ? <p className='cdp-error'>{keyError}</p> : null}
      </details>
    </>
  )
}

function OutreachTab({
  rows,
  busy,
  run,
  onRefresh,
  onOpenWorkflow,
  leadStates,
  kickoffByEngagement
}: RunProps & {
  rows: OutreachRow[]
  onRefresh: () => Promise<void>
  onOpenWorkflow?: (missionId: string) => void
  leadStates: DeskAlwaysOn['leadStates']
  kickoffByEngagement: Map<string, string>
}) {
  const [editing, setEditing] = useState<OutreachRow | null>(null)
  const [drafting, setDrafting] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)
  const today = manilaToday()
  const due = dueFollowUps(rows, today)

  // Asks Hermes for a follow-up draft. It only drafts: the text waits in Mission Control for Ramon to read.
  async function draftFollowUp(row: OutreachRow) {
    setDrafting(row.id)
    setDraftNote(null)

    try {
      await request('/api/mission-control/hub', { action: 'ask', prompt: followUpPrompt(row) })
      setDraftNote(`Hermes is drafting a follow-up for ${row.name}. Read it under Conversations. Nothing is sent.`)
    } catch (err) {
      setDraftNote(err instanceof Error ? err.message : 'Hermes could not take the request.')
    } finally {
      setDrafting(null)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)

    const saved = await run({
      action: 'outreach_save',
      id: editing?.id ?? null,
      name: field(form, 'name'),
      relationship: field(form, 'relationship') || null,
      company: field(form, 'company') || null,
      likelyProblem: field(form, 'likelyProblem') || null,
      channel: field(form, 'channel') || null,
      status: (field(form, 'status') || 'to_contact') as (typeof outreachStatuses)[number],
      lastTouch: field(form, 'lastTouch') || null,
      nextAction: field(form, 'nextAction') || null,
      nextActionOn: field(form, 'nextActionOn') || null
    })

    if (saved) {
      setEditing(null)
      formElement.reset()
    }
  }

  return (
    <>
      <section className='cdp-card'>
        <h2>
          Outreach tracker{' '}
          <span className='cdp-muted'>
            · {due.length} follow-up{due.length === 1 ? '' : 's'} due
          </span>
        </h2>
        {draftNote && (
          <p className='cdp-muted' role='status'>
            {draftNote} <a href='#conversations'>Open Conversations</a>
          </p>
        )}
        {rows.length === 0 ? (
          <p className='cdp-muted'>Nobody on the list yet. Add someone below or move a lead over from the inbox.</p>
        ) : (
          <div className='cdp-table-wrap'>
            <table className='cdp-table'>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Likely problem</th>
                  <th>Status</th>
                  <th>Last touch</th>
                  <th>Next action</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(showAll ? rows : rows.slice(0, ROWS_SHOWN)).map(row => {
                  const overdue =
                    row.nextActionOn !== null &&
                    row.nextActionOn <= today &&
                    row.status !== 'won' &&
                    row.status !== 'lost' &&
                    row.status !== 'paused'

                  return (
                    <tr key={row.id}>
                      <td>
                        {row.name} <SampleTag show={row.isSample} />
                        {row.relationship || row.channel ? (
                          <div className='cdp-muted'>{[row.relationship, row.channel].filter(Boolean).join(' · ')}</div>
                        ) : null}
                        {row.leadId && leadStates.state === 'ok' ? (
                          <div>
                            <LeadStateChip state={leadStates.data[row.leadId]} onOpenMission={onOpenWorkflow} />
                          </div>
                        ) : null}
                      </td>
                      <td>{row.company ?? ''}</td>
                      <td>{row.likelyProblem ?? ''}</td>
                      <td>{outreachStatusLabels[row.status]}</td>
                      <td>{row.lastTouch ?? ''}</td>
                      <td>
                        {row.nextAction ?? ''}
                        {row.nextActionOn ? (
                          <div className={overdue ? 'cdp-due' : 'cdp-muted'}>{row.nextActionOn}</div>
                        ) : null}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {needsFollowUp(row, today) && (
                          <>
                            <button
                              type='button'
                              className='cdp-btn cdp-btn--small cdp-btn--primary'
                              disabled={drafting !== null}
                              onClick={() => void draftFollowUp(row)}
                            >
                              {drafting === row.id ? 'Drafting...' : 'Draft follow-up'}
                            </button>{' '}
                          </>
                        )}
                        <RowMore name={row.name}>
                          <ClientActions
                            row={row}
                            kind='outreach'
                            busy={busy}
                            run={run}
                            kickoffMissionId={row.engagementId ? kickoffByEngagement.get(row.engagementId) : null}
                            onOpenWorkflow={onOpenWorkflow}
                            onKickoffStarted={() => void onRefresh()}
                          />{' '}
                          <button type='button' className='cdp-btn cdp-btn--small' onClick={() => setEditing(row)}>
                            Edit
                          </button>{' '}
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Remove ${row.name} from the tracker?`))
                                void run({ action: 'outreach_delete', id: row.id })
                            }}
                          >
                            Remove
                          </button>
                        </RowMore>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <ShowAll total={rows.length} open={showAll} onToggle={() => setShowAll(open => !open)} />
      </section>

      <details className='cdp-card cdp-fold' key={editing?.id ?? 'add'} open={editing !== null}>
        <summary>{editing ? `Edit ${editing.name}` : 'Add someone to the tracker'}</summary>
        <form key={editing?.id ?? 'new'} className='cdp-form' onSubmit={event => void save(event)}>
          <label>
            Name
            <input className='cdp-input' name='name' required maxLength={160} defaultValue={editing?.name ?? ''} />
          </label>
          <label>
            Relationship
            <input
              className='cdp-input'
              name='relationship'
              maxLength={120}
              defaultValue={editing?.relationship ?? ''}
            />
          </label>
          <label>
            Company
            <input className='cdp-input' name='company' maxLength={160} defaultValue={editing?.company ?? ''} />
          </label>
          <label>
            Likely problem
            <input
              className='cdp-input'
              name='likelyProblem'
              maxLength={500}
              defaultValue={editing?.likelyProblem ?? ''}
            />
          </label>
          <label>
            Channel
            <input className='cdp-input' name='channel' maxLength={60} defaultValue={editing?.channel ?? ''} />
          </label>
          <label>
            Status
            <select className='cdp-select' name='status' defaultValue={editing?.status ?? 'to_contact'}>
              {outreachStatuses.map(status => (
                <option key={status} value={status}>
                  {outreachStatusLabels[status]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Last touch
            <input className='cdp-input' name='lastTouch' type='date' defaultValue={editing?.lastTouch ?? ''} />
          </label>
          <label>
            Next action
            <input className='cdp-input' name='nextAction' maxLength={300} defaultValue={editing?.nextAction ?? ''} />
          </label>
          <label>
            Next action on
            <input className='cdp-input' name='nextActionOn' type='date' defaultValue={editing?.nextActionOn ?? ''} />
          </label>
          <button type='submit' className='cdp-btn cdp-btn--primary' disabled={busy}>
            {editing ? 'Save changes' : 'Add to tracker'}
          </button>
          {editing ? (
            <button type='button' className='cdp-btn' onClick={() => setEditing(null)}>
              Cancel
            </button>
          ) : null}
        </form>
      </details>
    </>
  )
}

function PipelineTab({ rows, busy, run }: RunProps & { rows: OutreachRow[] }) {
  const counts = pipelineCounts(rows)

  return (
    <section className='cdp-card'>
      <h2>Pipeline</h2>
      <p className='cdp-muted'>Built from the outreach tracker. Change a stage here or in Outreach to move someone along.</p>
      <div className='cdp-stages'>
        {pipelineStages.map((stage, index) => {
          const stageRows = rows.filter(row => row.status === stage)
          const visible = stageRows.slice(0, 12)
          const extra = stageRows.length - visible.length

          return (
            <div key={stage} className='cdp-stage'>
              <h3>
                {counts[index].label} <span>{counts[index].count}</span>
              </h3>
              <ul>
                {visible.map(row => (
                  <li key={row.id}>
                    <div>
                      {row.name}
                      {row.company ? <span className='cdp-muted'> · {row.company}</span> : null}
                    </div>
                    <select
                      className='cdp-select cdp-stage-select'
                      aria-label={`Stage for ${row.name}`}
                      value={row.status}
                      disabled={busy}
                      onChange={event =>
                        void run({
                          action: 'outreach_save',
                          id: row.id,
                          name: row.name,
                          relationship: row.relationship,
                          company: row.company,
                          likelyProblem: row.likelyProblem,
                          channel: row.channel,
                          status: event.target.value as (typeof outreachStatuses)[number],
                          lastTouch: row.lastTouch,
                          nextAction: row.nextAction,
                          nextActionOn: row.nextActionOn
                        })
                      }
                    >
                      {outreachStatuses.map(status => (
                        <option key={status} value={status}>
                          {outreachStatusLabels[status]}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
              {extra > 0 ? <p className='cdp-muted cdp-stage-more'>+{extra} more</p> : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function ScorecardTab({ snapshot, busy, run }: RunProps & { snapshot: ClientDeskSnapshot }) {
  const today = manilaToday()
  const weekStart = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10)
  const week = scorecardTotals(snapshot.scorecard.filter(day => day.day >= weekStart && day.day <= today))
  const [selectedDay, setSelectedDay] = useState(today)
  const initialRow = snapshot.scorecard.find(day => day.day === today)
  const [outreachSent, setOutreachSent] = useState(() => String(initialRow?.outreachSent ?? 0))
  const [replies, setReplies] = useState(() => String(initialRow?.replies ?? 0))
  const [callsBooked, setCallsBooked] = useState(() => String(initialRow?.callsBooked ?? 0))
  const [proposalsSent, setProposalsSent] = useState(() => String(initialRow?.proposalsSent ?? 0))
  const [upworkProposals, setUpworkProposals] = useState(() => String(initialRow?.upworkProposals ?? 0))
  const [note, setNote] = useState(() => initialRow?.note ?? '')

  function selectDay(nextDay: string) {
    const day = nextDay || today
    const row = snapshot.scorecard.find(entry => entry.day === day)

    setSelectedDay(day)
    setOutreachSent(String(row?.outreachSent ?? 0))
    setReplies(String(row?.replies ?? 0))
    setCallsBooked(String(row?.callsBooked ?? 0))
    setProposalsSent(String(row?.proposalsSent ?? 0))
    setUpworkProposals(String(row?.upworkProposals ?? 0))
    setNote(row?.note ?? '')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    await run({
      action: 'scorecard_save',
      day: selectedDay || today,
      outreachSent: toCount(outreachSent),
      replies: toCount(replies),
      callsBooked: toCount(callsBooked),
      proposalsSent: toCount(proposalsSent),
      upworkProposals: toCount(upworkProposals),
      note: note.trim() || null
    })
  }

  return (
    <>
      <section className='cdp-card'>
        <h2>Last 7 days logged</h2>
        <div className='cdp-stats'>
          <div className='cdp-stat'>
            <strong>{week.outreachSent}</strong>Outreach sent
          </div>
          <div className='cdp-stat'>
            <strong>{week.replies}</strong>Replies
          </div>
          <div className='cdp-stat'>
            <strong>{week.callsBooked}</strong>Calls booked
          </div>
          <div className='cdp-stat'>
            <strong>{week.proposalsSent}</strong>Proposals sent
          </div>
          <div className='cdp-stat'>
            <strong>{week.upworkProposals}</strong>Upwork proposals
          </div>
        </div>
      </section>

      <section className='cdp-card'>
        <h2>Log a day</h2>
        <form className='cdp-form' onSubmit={event => void save(event)}>
          <label>
            Day
            <input
              className='cdp-input'
              name='day'
              type='date'
              value={selectedDay}
              onChange={event => selectDay(event.target.value)}
            />
          </label>
          <label>
            Outreach sent
            <input
              className='cdp-input'
              name='outreachSent'
              type='number'
              min={0}
              value={outreachSent}
              onChange={event => setOutreachSent(event.target.value)}
            />
          </label>
          <label>
            Replies
            <input
              className='cdp-input'
              name='replies'
              type='number'
              min={0}
              value={replies}
              onChange={event => setReplies(event.target.value)}
            />
          </label>
          <label>
            Calls booked
            <input
              className='cdp-input'
              name='callsBooked'
              type='number'
              min={0}
              value={callsBooked}
              onChange={event => setCallsBooked(event.target.value)}
            />
          </label>
          <label>
            Proposals sent
            <input
              className='cdp-input'
              name='proposalsSent'
              type='number'
              min={0}
              value={proposalsSent}
              onChange={event => setProposalsSent(event.target.value)}
            />
          </label>
          <label>
            Upwork proposals
            <input
              className='cdp-input'
              name='upworkProposals'
              type='number'
              min={0}
              value={upworkProposals}
              onChange={event => setUpworkProposals(event.target.value)}
            />
          </label>
          <label>
            Note
            <input
              className='cdp-input'
              name='note'
              maxLength={1000}
              value={note}
              onChange={event => setNote(event.target.value)}
            />
          </label>
          <button type='submit' className='cdp-btn cdp-btn--primary' disabled={busy}>
            Save day
          </button>
        </form>
      </section>

      {snapshot.scorecard.length > 0 ? (
        <section className='cdp-card'>
          <h2>History</h2>
          <div className='cdp-table-wrap'>
            <table className='cdp-table'>
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Outreach</th>
                  <th>Replies</th>
                  <th>Calls</th>
                  <th>Proposals</th>
                  <th>Upwork</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.scorecard.map(day => (
                  <tr key={day.day}>
                    <td>{day.day}</td>
                    <td>{day.outreachSent}</td>
                    <td>{day.replies}</td>
                    <td>{day.callsBooked}</td>
                    <td>{day.proposalsSent}</td>
                    <td>{day.upworkProposals}</td>
                    <td>{day.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  )
}

function UpworkEditRow({
  proposal,
  busy,
  onSave,
  onCancel
}: {
  proposal: UpworkProposal
  busy: boolean
  onSave: (payload: Extract<DeskCommand, { action: 'upwork_edit' }>) => Promise<void>
  onCancel: () => void
}) {
  const [jobTitle, setJobTitle] = useState(proposal.jobTitle)
  const [jobUrl, setJobUrl] = useState(proposal.jobUrl ?? '')
  const [note, setNote] = useState(proposal.note ?? '')
  const [sentOn, setSentOn] = useState(proposal.sentOn)
  const [connects, setConnects] = useState(proposal.connects === null ? '' : String(proposal.connects))
  const [bid, setBid] = useState(proposal.bid ?? '')
  const [status, setStatus] = useState(proposal.status)
  const [validationError, setValidationError] = useState('')

  function submit() {
    const trimmedTitle = jobTitle.trim()
    const trimmedUrl = jobUrl.trim()

    if (!trimmedTitle) {
      setValidationError('Job title is required.')

      return
    }

    if (trimmedUrl && !trimmedUrl.startsWith('https://')) {
      setValidationError('Job link must start with https://.')

      return
    }

    const parsedConnects = connects.trim() === '' ? null : Number(connects)

    if (
      parsedConnects !== null &&
      (!Number.isFinite(parsedConnects) || parsedConnects < 0 || parsedConnects > 500)
    ) {
      setValidationError('Connects must be between 0 and 500.')

      return
    }

    setValidationError('')
    void onSave({
      action: 'upwork_edit',
      id: proposal.id,
      jobTitle: trimmedTitle,
      jobUrl: trimmedUrl || null,
      sentOn: sentOn || null,
      connects: parsedConnects === null ? null : Math.round(parsedConnects),
      bid: bid.trim() || null,
      status,
      note: note.trim() || null
    })
  }

  return (
    <tr>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit job title for ${proposal.jobTitle}`}
            value={jobTitle}
            maxLength={200}
            required
            disabled={busy}
            onChange={event => setJobTitle(event.target.value)}
          />
          <input
            className='cdp-input'
            aria-label={`Edit job link for ${proposal.jobTitle}`}
            type='url'
            placeholder='https://...'
            value={jobUrl}
            maxLength={500}
            disabled={busy}
            onChange={event => setJobUrl(event.target.value)}
          />
          <input
            className='cdp-input'
            aria-label={`Edit note for ${proposal.jobTitle}`}
            placeholder='Note'
            value={note}
            maxLength={1000}
            disabled={busy}
            onChange={event => setNote(event.target.value)}
          />
          {validationError ? <span className='cdp-error'>{validationError}</span> : null}
        </div>
      </td>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit sent date for ${proposal.jobTitle}`}
            type='date'
            value={sentOn}
            disabled={busy}
            onChange={event => setSentOn(event.target.value)}
          />
        </div>
      </td>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit connects for ${proposal.jobTitle}`}
            type='number'
            min={0}
            max={500}
            value={connects}
            disabled={busy}
            onChange={event => setConnects(event.target.value)}
          />
        </div>
      </td>
      <td>
        <div className='cdp-inline-edit'>
          <input
            className='cdp-input'
            aria-label={`Edit bid for ${proposal.jobTitle}`}
            value={bid}
            maxLength={60}
            disabled={busy}
            onChange={event => setBid(event.target.value)}
          />
        </div>
      </td>
      <td>
        <select
          className='cdp-select'
          aria-label={`Edit status for ${proposal.jobTitle}`}
          value={status}
          disabled={busy}
          onChange={event => setStatus(event.target.value as (typeof upworkStatuses)[number])}
        >
          {upworkStatuses.map(item => (
            <option key={item} value={item}>
              {item[0].toUpperCase() + item.slice(1)}
            </option>
          ))}
        </select>
      </td>
      <td style={{ whiteSpace: 'nowrap' }}>
        <button type='button' className='cdp-btn cdp-btn--small cdp-btn--primary' disabled={busy} onClick={submit}>
          {busy ? 'Saving…' : 'Save'}
        </button>{' '}
        <button type='button' className='cdp-btn cdp-btn--small' disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </td>
    </tr>
  )
}

function UpworkTab({ snapshot, busy, run }: RunProps & { snapshot: ClientDeskSnapshot }) {
  const [editingId, setEditingId] = useState<string | null>(null)

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const connects = field(form, 'connects')

    const saved = await run({
      action: 'upwork_save',
      jobTitle: field(form, 'jobTitle'),
      jobUrl: field(form, 'jobUrl') || null,
      sentOn: field(form, 'sentOn') || null,
      connects: connects ? numberField(form, 'connects') : null,
      bid: field(form, 'bid') || null,
      status: 'sent',
      note: field(form, 'note') || null
    })

    if (saved) formElement.reset()
  }

  async function saveEdit(payload: Extract<DeskCommand, { action: 'upwork_edit' }>) {
    const saved = await run(payload)

    if (saved) setEditingId(null)
  }

  return (
    <>
      <section className='cdp-card'>
        <h2>
          Upwork proposals <span className='cdp-muted'>· {snapshot.upwork.length} logged</span>
        </h2>
        {snapshot.upwork.length === 0 ? (
          <p className='cdp-muted'>No proposals logged yet.</p>
        ) : (
          <div className='cdp-table-wrap'>
            <table className='cdp-table'>
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Sent</th>
                  <th>Connects</th>
                  <th>Bid</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {snapshot.upwork.map(proposal =>
                  editingId === proposal.id ? (
                    <UpworkEditRow
                      key={proposal.id}
                      proposal={proposal}
                      busy={busy}
                      onSave={saveEdit}
                      onCancel={() => setEditingId(null)}
                    />
                  ) : (
                    <tr key={proposal.id}>
                      <td>
                        {proposal.jobUrl ? (
                          <a href={proposal.jobUrl} target='_blank' rel='noreferrer noopener'>
                            {proposal.jobTitle}
                          </a>
                        ) : (
                          proposal.jobTitle
                        )}
                        {proposal.note ? <div className='cdp-muted'>{proposal.note}</div> : null}
                      </td>
                      <td>{proposal.sentOn}</td>
                      <td>{proposal.connects ?? ''}</td>
                      <td>{proposal.bid ?? ''}</td>
                      <td>
                        <select
                          className='cdp-select'
                          aria-label={`Status for ${proposal.jobTitle}`}
                          value={proposal.status}
                          disabled={busy}
                          onChange={event =>
                            void run({
                              action: 'upwork_save',
                              id: proposal.id,
                              jobTitle: proposal.jobTitle,
                              jobUrl: proposal.jobUrl,
                              sentOn: proposal.sentOn,
                              connects: proposal.connects,
                              bid: proposal.bid,
                              note: proposal.note,
                              status: event.target.value as (typeof upworkStatuses)[number]
                            })
                          }
                        >
                          {upworkStatuses.map(status => (
                            <option key={status} value={status}>
                              {status[0].toUpperCase() + status.slice(1)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          type='button'
                          className='cdp-btn cdp-btn--small'
                          disabled={busy}
                          onClick={() => setEditingId(proposal.id)}
                        >
                          Edit
                        </button>{' '}
                        <button
                          type='button'
                          className='cdp-btn cdp-btn--small'
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm('Remove this proposal from the log?'))
                              void run({ action: 'upwork_delete', id: proposal.id })
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className='cdp-card'>
        <h2>Log a proposal</h2>
        <form className='cdp-form' onSubmit={event => void add(event)}>
          <label>
            Job title
            <input className='cdp-input' name='jobTitle' required maxLength={200} />
          </label>
          <label>
            Job link
            <input className='cdp-input' name='jobUrl' type='url' pattern='https://.*' maxLength={500} />
          </label>
          <label>
            Sent on
            <input className='cdp-input' name='sentOn' type='date' defaultValue={manilaToday()} />
          </label>
          <label>
            Connects
            <input className='cdp-input' name='connects' type='number' min={0} max={500} />
          </label>
          <label>
            Bid
            <input className='cdp-input' name='bid' maxLength={60} placeholder='$40/hr or $600 fixed' />
          </label>
          <label>
            Note
            <input className='cdp-input' name='note' maxLength={1000} />
          </label>
          <button type='submit' className='cdp-btn cdp-btn--primary' disabled={busy}>
            Log proposal
          </button>
        </form>
      </section>
    </>
  )
}
