'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'

import {
  ArrowRight,
  FileText,
  KeyRound,
  RefreshCw,
  Sparkles
} from 'lucide-react'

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
import type { MissionsResponse } from '@/lib/mission-control/missions'
import type { View } from '@/lib/mission-control/views'
import { getSupabase } from '@/lib/supabase'

import {
  ClientsTab,
  LeadStateChip,
  LeadStatesNote,
  useDeskAlwaysOn,
  type DeskAlwaysOn
} from '../components/client-always-on'
import { deskClients, missionHref, parseWaiting } from '../components/desk-always-on'
import {
  emitMcToast,
  McConfirmDialog,
  McPillTabs,
  McSearchField,
  safeHttpsUrl
} from '../components/tokari-ui'
import { usePipelineSnapshot } from '../components/use-pipeline'
import { useWaitingOnYou } from '../components/waiting-on-you'
import './pipeline.css'

export type PipelineSubTab = 'leads' | 'outreach' | 'pipeline' | 'clients' | 'scorecard' | 'upwork'

export type PipelineViewProps = {
  initialTab?: PipelineSubTab
  onOpenWorkflow?: (missionId: string) => void
  onTabChange?: (tab: PipelineSubTab) => void
  onNavigate?: (view: View) => void
}

const TABS: ReadonlyArray<{ id: PipelineSubTab; label: string }> = [
  { id: 'leads', label: 'Leads inbox' },
  { id: 'outreach', label: 'Outreach' },
  { id: 'pipeline', label: 'Pipeline' },
  { id: 'clients', label: 'Clients' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'upwork', label: 'Upwork log' }
]

type DeskSnapshot = ClientDeskSnapshot
type DeskCommand = ClientDeskCommand

async function request<T>(path: string, body?: object, signal?: AbortSignal): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    signal,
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

function navigateTo(view: View, onNavigate?: (view: View) => void) {
  if (onNavigate) {
    onNavigate(view)

    return
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('mc-navigate', { detail: view }))
    window.location.hash = view
  }
}

function openDealMission(detail: {
  template: 'lead_review' | 'pre_call_brief' | 'post_call_proposal' | 'proposal_review'
  title: string
  objective?: string
  engagementId?: string | null
  priority?: 'low' | 'normal' | 'high' | 'urgent'
  sourceContext: string
}) {
  if (typeof window === 'undefined') return

  window.dispatchEvent(
    new CustomEvent('mc-open-create-mission', {
      detail: {
        template: detail.template,
        title: detail.title.slice(0, 200),
        ...(detail.objective ? { objective: detail.objective.slice(0, 3000) } : {}),
        ...(detail.engagementId ? { engagementId: detail.engagementId } : {}),
        priority: detail.priority ?? 'normal',
        sourceContext: detail.sourceContext.slice(0, 3000)
      }
    })
  )
}

function extractCreatedMissionId(
  created: MissionsResponse | { id?: string; mission?: { id?: string } },
  engagementId: string,
  submittedAtMs: number
): string | null {
  if ('missions' in created && Array.isArray(created.missions)) {
    const matchingEngagement = created.missions
      .filter(m => m.engagementId === engagementId && m.template === 'client_kickoff')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

    if (matchingEngagement[0]?.id) return matchingEngagement[0].id

    const newestRecent = [...created.missions]
      .filter(m => {
        const ts = Date.parse(m.createdAt)

        return Number.isFinite(ts) && ts >= submittedAtMs - 15_000
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

    if (newestRecent[0]?.id) return newestRecent[0].id
  }

  const legacy = created as { id?: string; mission?: { id?: string } }

  return legacy?.mission?.id ?? legacy?.id ?? null
}

export function PipelineView({ initialTab = 'leads', onOpenWorkflow, onTabChange, onNavigate }: PipelineViewProps) {
  const { snapshot, error: storeError, busy, refresh, runCommand } = usePipelineSnapshot()
  const sharedWaiting = useWaitingOnYou()

  const [tab, setTab] = useState<PipelineSubTab>(isPipelineSubTab(initialTab) ? initialTab : 'leads')
  const [trackedInitialTab, setTrackedInitialTab] = useState(initialTab)
  const [version, setVersion] = useState(1)
  const loadedAt = useRef(0)

  const alwaysOnRaw = useDeskAlwaysOn(version, { skipWaiting: true })

  const mergedAlwaysOn: DeskAlwaysOn = useMemo(() => {
    const waitingState: DeskAlwaysOn['waiting'] =
      sharedWaiting.status === 'ready'
        ? { state: 'ok', data: parseWaiting(sharedWaiting.data) }
        : sharedWaiting.status === 'unavailable'
          ? { state: 'off' }
          : sharedWaiting.status === 'error'
            ? { state: 'error' }
            : { state: 'loading' }

    return {
      ...alwaysOnRaw,
      waiting: waitingState
    }
  }, [alwaysOnRaw, sharedWaiting.data, sharedWaiting.status])

  if (initialTab !== trackedInitialTab) {
    setTrackedInitialTab(initialTab)

    if (isPipelineSubTab(initialTab)) setTab(initialTab)
  }

  const load = useCallback(async () => {
    loadedAt.current = Date.now()
    await Promise.allSettled([refresh(), sharedWaiting.reload()])
    setVersion(current => current + 1)
  }, [refresh, sharedWaiting])

  useEffect(() => {
    loadedAt.current = Date.now()

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > 30_000) void load()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [load])

  const run = useCallback(
    async (command: DeskCommand): Promise<DeskSnapshot | null> => {
      const result = await runCommand(command)

      if (!result.ok) {
        emitMcToast(result.error || 'That change did not save.', 'bad')

        return null
      }

      return result.snapshot ?? null
    },
    [runCommand]
  )

  const summary = useMemo(() => (snapshot ? deskSummary(snapshot, manilaToday()) : null), [snapshot])
  const waitingItems = mergedAlwaysOn.waiting.state === 'ok' ? mergedAlwaysOn.waiting.data : null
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
    <section className='mc-v2-page cdp mc-pipeline' aria-label='Leads and Pipeline'>
      <div className='cdp-wrap'>
        <header className='mc-v2-page-head'>
          <div className='mc-v2-page-title'>
            <span className='mc-v2-eyebrow'>Work</span>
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
            ) : (
              <p>Track inbound leads, follow-ups, deals, clients, and Upwork bids.</p>
            )}
          </div>
          <button type='button' className='mc-v2-btn' disabled={busy} onClick={() => void load()}>
            <RefreshCw size={14} aria-hidden='true' /> Refresh
          </button>
        </header>

        <McPillTabs<PipelineSubTab>
          layoutId='mc-pipe-tab'
          ariaLabel='Pipeline sections'
          value={tab}
          onChange={choose}
          tabs={TABS.map(item => ({ id: item.id, label: item.label, count: tabCount(item.id) }))}
        />

        {storeError ? (
          <p className='cdp-error' role='alert'>
            {storeError}
          </p>
        ) : null}
        {!snapshot && !storeError ? <p className='cdp-muted'>Loading…</p> : null}

        {snapshot && tab === 'leads' ? (
          <LeadsTab
            snapshot={snapshot}
            busy={busy}
            run={run}
            onRefresh={load}
            onOpenOutreach={() => choose('outreach')}
            onOpenWorkflow={onOpenWorkflow}
            onNavigate={onNavigate}
            leadStates={mergedAlwaysOn.leadStates}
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
            onNavigate={onNavigate}
            leadStates={mergedAlwaysOn.leadStates}
            kickoffByEngagement={kickoffByEngagement}
          />
        ) : null}
        {snapshot && tab === 'pipeline' ? <PipelineTab rows={snapshot.outreach} busy={busy} run={run} /> : null}
        {snapshot && tab === 'clients' ? (
          <ClientsTab clients={clients} data={mergedAlwaysOn} onOpenMission={onOpenWorkflow} />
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
  const [confirmKind, setConfirmKind] = useState<'client' | 'kickoff' | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
    }
  }, [])

  async function makeClient() {
    const saved = await run({ action: kind === 'lead' ? 'lead_to_client' : 'outreach_to_client', id: row.id })

    if (saved) emitMcToast(`${row.name} added as a Client Desk client.`, 'ok')
    setConfirmKind(null)
  }

  async function startKickoff(engagementId: string) {
    setConfirmKind(null)
    setKickoff('starting')
    const submittedAtMs = Date.now()
    const controller = new AbortController()

    try {
      const created = await request<MissionsResponse | { id?: string; mission?: { id?: string } }>(
        '/api/mission-control/missions',
        kickoffCommand({ ...row, engagementId }, crypto.randomUUID()),
        controller.signal
      )

      if (!mountedRef.current) return
      const newId = extractCreatedMissionId(created, engagementId, submittedAtMs)

      setStartedMissionId(newId)
      setKickoff('started')
      emitMcToast(`Kickoff mission started for ${row.company || row.name}.`, 'ok')
      onKickoffStarted?.()
    } catch (problem) {
      if (!mountedRef.current) return
      const message = problem instanceof Error ? problem.message : 'The kickoff did not start.'

      setKickoff(message)
      emitMcToast(message, 'bad')
    }
  }

  if (!row.engagementId) {
    if (row.status === 'lost' || row.status === 'dismissed') return null

    return (
      <>
        <button type='button' className='cdp-btn cdp-btn--small' disabled={busy} onClick={() => setConfirmKind('client')}>
          Make client
        </button>
        <McConfirmDialog
          open={confirmKind === 'client'}
          title='Make client'
          description={`Mark ${row.name} as won and add them as a client in Client Desk?`}
          confirmLabel={busy ? 'Saving…' : 'Make client'}
          busy={busy}
          onConfirm={makeClient}
          onClose={() => setConfirmKind(null)}
        />
      </>
    )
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
          onClick={() => setConfirmKind('kickoff')}
        >
          {kickoff === 'starting' ? 'Starting...' : 'Start kickoff'}
        </button>
      )}
      {kickoff !== 'idle' && kickoff !== 'starting' && kickoff !== 'started' ? (
        <span className='cdp-error'> {kickoff}</span>
      ) : null}
      <McConfirmDialog
        open={confirmKind === 'kickoff'}
        title='Start client kickoff'
        description={`Start a client kickoff in Mission Control for ${row.company || row.name}? Hermes plans the work; nothing is sent without your approval.`}
        confirmLabel='Start kickoff'
        busy={kickoff === 'starting'}
        onConfirm={() => startKickoff(row.engagementId as string)}
        onClose={() => setConfirmKind(null)}
      />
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
  onRefresh,
  onOpenOutreach,
  onOpenWorkflow,
  onNavigate,
  leadStates,
  kickoffByEngagement
}: RunProps & {
  snapshot: DeskSnapshot
  onRefresh: () => Promise<void>
  onOpenOutreach: () => void
  onOpenWorkflow?: (missionId: string) => void
  onNavigate?: (view: View) => void
  leadStates: DeskAlwaysOn['leadStates']
  kickoffByEngagement: Map<string, string>
}) {
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null)
  const [addingOutreachId, setAddingOutreachId] = useState<string | null>(null)
  const [outreachNotice, setOutreachNotice] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Lead | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | (typeof leadStatuses)[number]>('all')

  const fresh = snapshot.leads.filter(lead => lead.status === 'new').length

  // The Hermes column shows only once lead states load; until then one muted line says why.
  const states = leadStates.state === 'ok' ? leadStates.data : null

  const inOutreachIds = useMemo(
    () => new Set(snapshot.outreach.map(row => row.leadId).filter((id): id is string => Boolean(id))),
    [snapshot.outreach]
  )

  const filteredLeads = useMemo(() => {
    const query = search.trim().toLowerCase()

    return snapshot.leads.filter(lead => {
      if (statusFilter !== 'all' && lead.status !== statusFilter) return false
      if (!query) return true

      return (
        lead.name.toLowerCase().includes(query) ||
        (lead.company ?? '').toLowerCase().includes(query) ||
        (lead.email ?? '').toLowerCase().includes(query) ||
        (lead.channel ?? '').toLowerCase().includes(query) ||
        (lead.note ?? '').toLowerCase().includes(query)
      )
    })
  }, [search, snapshot.leads, statusFilter])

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

    if (saved) {
      formElement.reset()
      emitMcToast('Lead added to inbox.', 'ok')
    }
  }

  async function saveLeadEdit(payload: Extract<DeskCommand, { action: 'lead_edit' }>) {
    const saved = await run(payload)

    if (saved) {
      setEditingLeadId(null)
      emitMcToast('Lead updated.', 'ok')
    }
  }

  async function addToOutreach(lead: Lead) {
    setAddingOutreachId(lead.id)
    setOutreachNotice('')

    try {
      const saved = await run({ action: 'lead_to_outreach', id: lead.id })

      if (saved) {
        setOutreachNotice(`Added ${lead.name} to Outreach.`)
        emitMcToast(`Added ${lead.name} to Outreach.`, 'ok')
      }
    } finally {
      setAddingOutreachId(null)
    }
  }

  async function confirmDeleteLead() {
    if (!deleteTarget) return
    const target = deleteTarget

    setDeleteTarget(null)
    const saved = await run({ action: 'lead_delete', id: target.id })

    if (saved) emitMcToast(`Deleted ${target.name}.`, 'ok')
  }

  return (
    <>
      <section className='cdp-card'>
        <div className='cdp-card-head'>
          <h2>
            Leads inbox <span className='cdp-muted'>· {fresh} new</span>
          </h2>
        </div>
        {snapshot.leads.length > 0 ? <LeadStatesNote states={leadStates} /> : null}
        {outreachNotice ? (
          <p className='cdp-status-bar' role='status'>
            <span>{outreachNotice}</span>
            <button type='button' className='cdp-btn cdp-btn--small' onClick={onOpenOutreach}>
              View Outreach
            </button>
          </p>
        ) : null}

        <div className='cdp-toolbar'>
          <McSearchField
            value={search}
            onChange={setSearch}
            placeholder='Search leads…'
            ariaLabel='Search leads'
            className='cdp-search'
          />
          <div className='cdp-chips' role='group' aria-label='Filter leads by status'>
            <button
              type='button'
              className='cdp-chip'
              aria-pressed={statusFilter === 'all'}
              onClick={() => setStatusFilter('all')}
            >
              All ({snapshot.leads.length})
            </button>
            {leadStatuses.map(status => (
              <button
                key={status}
                type='button'
                className='cdp-chip'
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {status[0].toUpperCase() + status.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {filteredLeads.length === 0 ? (
          <p className='cdp-muted'>
            {snapshot.leads.length === 0
              ? 'No leads yet. Add one below, or connect a form or n8n flow with the inbox key.'
              : 'No leads match that search or status filter.'}
          </p>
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
                {(showAll ? filteredLeads : filteredLeads.slice(0, ROWS_SHOWN)).map(lead =>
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
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            onClick={() =>
                              openDealMission({
                                template: 'lead_review',
                                title: `Lead review · ${lead.company || lead.name}`,
                                engagementId: lead.engagementId,
                                sourceContext: `Lead: ${lead.name}${lead.company ? ` (${lead.company})` : ''}${lead.email ? ` · ${lead.email}` : ''}${lead.note ? `\nNote: ${lead.note}` : ''}`
                              })
                            }
                          >
                            <Sparkles size={12} aria-hidden='true' /> Lead review
                          </button>
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            onClick={() =>
                              openDealMission({
                                template: 'pre_call_brief',
                                title: `Pre-call brief · ${lead.company || lead.name}`,
                                engagementId: lead.engagementId,
                                sourceContext: `Lead: ${lead.name}${lead.company ? ` (${lead.company})` : ''}${lead.note ? `\nNote: ${lead.note}` : ''}`
                              })
                            }
                          >
                            Pre-call brief
                          </button>
                          <ClientActions
                            row={lead}
                            kind='lead'
                            busy={busy}
                            run={run}
                            kickoffMissionId={lead.engagementId ? kickoffByEngagement.get(lead.engagementId) : null}
                            onOpenWorkflow={onOpenWorkflow}
                            onKickoffStarted={() => void onRefresh()}
                          />
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            disabled={busy}
                            onClick={() => setEditingLeadId(lead.id)}
                          >
                            Edit
                          </button>
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small cdp-btn--danger'
                            disabled={busy}
                            onClick={() => setDeleteTarget(lead)}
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
        <ShowAll total={filteredLeads.length} open={showAll} onToggle={() => setShowAll(open => !open)} />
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

      <section className='cdp-card'>
        <div className='cdp-ingest-cta'>
          <div>
            <h2 style={{ marginBottom: 4 }}>Connect a lead source</h2>
            <p className='cdp-muted'>
              {snapshot.ingestKeySet
                ? 'A lead ingest key is configured. Rotate or copy webhook details in Integrations.'
                : 'Generate your lead ingest key in Integrations to connect forms and n8n flows.'}
            </p>
          </div>
          <button
            type='button'
            className='cdp-btn'
            onClick={() => navigateTo('integrations', onNavigate)}
          >
            <KeyRound size={14} aria-hidden='true' /> Manage lead ingest key in Integrations{' '}
            <ArrowRight size={13} aria-hidden='true' />
          </button>
        </div>
      </section>

      <McConfirmDialog
        open={deleteTarget !== null}
        title='Delete lead'
        description={
          deleteTarget ? `Delete ${deleteTarget.name} from the Leads inbox? This can't be undone.` : ''
        }
        confirmLabel='Delete lead'
        tone='danger'
        busy={busy}
        onConfirm={confirmDeleteLead}
        onClose={() => setDeleteTarget(null)}
      />
    </>
  )
}

function OutreachTab({
  rows,
  busy,
  run,
  onRefresh,
  onOpenWorkflow,
  onNavigate,
  leadStates,
  kickoffByEngagement
}: RunProps & {
  rows: OutreachRow[]
  onRefresh: () => Promise<void>
  onOpenWorkflow?: (missionId: string) => void
  onNavigate?: (view: View) => void
  leadStates: DeskAlwaysOn['leadStates']
  kickoffByEngagement: Map<string, string>
}) {
  const [editing, setEditing] = useState<OutreachRow | null>(null)
  const [drafting, setDrafting] = useState<string | null>(null)
  const [draftNote, setDraftNote] = useState<{ text: string; isError?: boolean } | null>(null)
  const [removeTarget, setRemoveTarget] = useState<OutreachRow | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | (typeof outreachStatuses)[number]>('all')
  const today = manilaToday()
  const due = dueFollowUps(rows, today)

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase()

    return rows.filter(row => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (!query) return true

      return (
        row.name.toLowerCase().includes(query) ||
        (row.company ?? '').toLowerCase().includes(query) ||
        (row.relationship ?? '').toLowerCase().includes(query) ||
        (row.likelyProblem ?? '').toLowerCase().includes(query) ||
        (row.channel ?? '').toLowerCase().includes(query)
      )
    })
  }, [rows, search, statusFilter])

  function openAskHermes() {
    try {
      sessionStorage.setItem('mc-conv-tab', 'ask')
    } catch {
      // Ignore storage errors.
    }

    navigateTo('conversations', onNavigate)
  }

  // Asks Hermes for a follow-up draft. It only drafts: the text waits in Conversations -> Ask Hermes.
  async function draftFollowUp(row: OutreachRow) {
    setDrafting(row.id)
    setDraftNote(null)
    const controller = new AbortController()

    try {
      const result = await request<{ queued?: unknown; run?: unknown }>(
        '/api/mission-control/hub',
        { action: 'ask', prompt: followUpPrompt(row), mode: 'answer' },
        controller.signal
      )

      const queued = Boolean(result?.queued) && !result?.run

      const msg = queued
        ? `Follow-up request for ${row.name} queued in the event inbox. Open Ask Hermes to watch for the draft — nothing is sent.`
        : `Hermes is drafting a follow-up for ${row.name}. Open Ask Hermes to read it — nothing is sent.`

      setDraftNote({ text: msg })
      emitMcToast(
        queued
          ? `Follow-up draft queued for ${row.name}.`
          : `Hermes started drafting a follow-up for ${row.name}.`,
        'ok'
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Hermes could not take the request.'

      setDraftNote({ text: msg, isError: true })
      emitMcToast(msg, 'bad')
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
      emitMcToast(editing ? 'Outreach row updated.' : 'Added to Outreach tracker.', 'ok')
      setEditing(null)
      formElement.reset()
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return
    const target = removeTarget

    setRemoveTarget(null)
    const saved = await run({ action: 'outreach_delete', id: target.id })

    if (saved) emitMcToast(`Removed ${target.name} from Outreach.`, 'ok')
  }

  return (
    <>
      <section className='cdp-card'>
        <div className='cdp-card-head'>
          <h2>
            Outreach tracker{' '}
            <span className='cdp-muted'>
              · {due.length} follow-up{due.length === 1 ? '' : 's'} due
            </span>
          </h2>
        </div>

        {draftNote && (
          <div className='cdp-status-bar' role='status'>
            <span className={draftNote.isError ? 'cdp-error' : undefined}>{draftNote.text}</span>
            {!draftNote.isError && (
              <button
                type='button'
                className='cdp-btn cdp-btn--small cdp-btn--primary'
                onClick={openAskHermes}
              >
                Open in Ask Hermes <ArrowRight size={12} aria-hidden='true' />
              </button>
            )}
          </div>
        )}

        <div className='cdp-toolbar'>
          <McSearchField
            value={search}
            onChange={setSearch}
            placeholder='Search outreach…'
            ariaLabel='Search outreach'
            className='cdp-search'
          />
          <div className='cdp-chips' role='group' aria-label='Filter outreach by status'>
            <button
              type='button'
              className='cdp-chip'
              aria-pressed={statusFilter === 'all'}
              onClick={() => setStatusFilter('all')}
            >
              All ({rows.length})
            </button>
            {outreachStatuses.map(status => (
              <button
                key={status}
                type='button'
                className='cdp-chip'
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {outreachStatusLabels[status]}
              </button>
            ))}
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <p className='cdp-muted'>
            {rows.length === 0
              ? 'Nobody on the list yet. Add someone below or move a lead over from the inbox.'
              : 'No outreach rows match that search or status filter.'}
          </p>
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
                {(showAll ? filteredRows : filteredRows.slice(0, ROWS_SHOWN)).map(row => {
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
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            onClick={() =>
                              openDealMission({
                                template: 'pre_call_brief',
                                title: `Pre-call brief · ${row.company || row.name}`,
                                engagementId: row.engagementId,
                                sourceContext: `Outreach: ${row.name}${row.company ? ` (${row.company})` : ''}${row.likelyProblem ? `\nProblem: ${row.likelyProblem}` : ''}`
                              })
                            }
                          >
                            <Sparkles size={12} aria-hidden='true' /> Pre-call brief
                          </button>
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            onClick={() =>
                              openDealMission({
                                template: 'post_call_proposal',
                                title: `Post-call proposal · ${row.company || row.name}`,
                                engagementId: row.engagementId,
                                sourceContext: `Outreach: ${row.name}${row.company ? ` (${row.company})` : ''}${row.likelyProblem ? `\nProblem: ${row.likelyProblem}` : ''}`
                              })
                            }
                          >
                            <FileText size={12} aria-hidden='true' /> Post-call proposal
                          </button>
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small'
                            onClick={() =>
                              openDealMission({
                                template: 'proposal_review',
                                title: `Proposal review · ${row.company || row.name}`,
                                engagementId: row.engagementId,
                                sourceContext: `Outreach: ${row.name}${row.company ? ` (${row.company})` : ''}`
                              })
                            }
                          >
                            Proposal review
                          </button>
                          <ClientActions
                            row={row}
                            kind='outreach'
                            busy={busy}
                            run={run}
                            kickoffMissionId={row.engagementId ? kickoffByEngagement.get(row.engagementId) : null}
                            onOpenWorkflow={onOpenWorkflow}
                            onKickoffStarted={() => void onRefresh()}
                          />
                          <button type='button' className='cdp-btn cdp-btn--small' onClick={() => setEditing(row)}>
                            Edit
                          </button>
                          <button
                            type='button'
                            className='cdp-btn cdp-btn--small cdp-btn--danger'
                            disabled={busy}
                            onClick={() => setRemoveTarget(row)}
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
        <ShowAll total={filteredRows.length} open={showAll} onToggle={() => setShowAll(open => !open)} />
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

      <McConfirmDialog
        open={removeTarget !== null}
        title='Remove outreach row'
        description={removeTarget ? `Remove ${removeTarget.name} from the tracker?` : ''}
        confirmLabel='Remove'
        tone='danger'
        busy={busy}
        onConfirm={confirmRemove}
        onClose={() => setRemoveTarget(null)}
      />
    </>
  )
}

function PipelineTab({ rows, busy, run }: RunProps & { rows: OutreachRow[] }) {
  const counts = pipelineCounts(rows)

  return (
    <section className='cdp-card'>
      <h2>Pipeline</h2>
      <p className='cdp-muted' style={{ marginBottom: 14 }}>
        Built from the outreach tracker. Change a stage here or in Outreach to move someone along.
      </p>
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

    const saved = await run({
      action: 'scorecard_save',
      day: selectedDay || today,
      outreachSent: toCount(outreachSent),
      replies: toCount(replies),
      callsBooked: toCount(callsBooked),
      proposalsSent: toCount(proposalsSent),
      upworkProposals: toCount(upworkProposals),
      note: note.trim() || null
    })

    if (saved) emitMcToast(`Saved scorecard for ${selectedDay || today}.`, 'ok')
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

    if (trimmedUrl && !safeHttpsUrl(trimmedUrl)) {
      setValidationError('Job link must be a valid https:// URL.')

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
  const [removeTarget, setRemoveTarget] = useState<UpworkProposal | null>(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | (typeof upworkStatuses)[number]>('all')

  const filteredProposals = useMemo(() => {
    const query = search.trim().toLowerCase()

    return snapshot.upwork.filter(proposal => {
      if (statusFilter !== 'all' && proposal.status !== statusFilter) return false
      if (!query) return true

      return (
        proposal.jobTitle.toLowerCase().includes(query) ||
        (proposal.note ?? '').toLowerCase().includes(query) ||
        (proposal.bid ?? '').toLowerCase().includes(query)
      )
    })
  }, [search, snapshot.upwork, statusFilter])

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

    if (saved) {
      formElement.reset()
      emitMcToast('Upwork proposal logged.', 'ok')
    }
  }

  async function saveEdit(payload: Extract<DeskCommand, { action: 'upwork_edit' }>) {
    const saved = await run(payload)

    if (saved) {
      setEditingId(null)
      emitMcToast('Upwork proposal updated.', 'ok')
    }
  }

  async function confirmRemove() {
    if (!removeTarget) return
    const target = removeTarget

    setRemoveTarget(null)
    const saved = await run({ action: 'upwork_delete', id: target.id })

    if (saved) emitMcToast(`Removed "${target.jobTitle}".`, 'ok')
  }

  return (
    <>
      <section className='cdp-card'>
        <div className='cdp-card-head'>
          <h2>
            Upwork proposals <span className='cdp-muted'>· {snapshot.upwork.length} logged</span>
          </h2>
        </div>

        <div className='cdp-toolbar'>
          <McSearchField
            value={search}
            onChange={setSearch}
            placeholder='Search proposals…'
            ariaLabel='Search Upwork proposals'
            className='cdp-search'
          />
          <div className='cdp-chips' role='group' aria-label='Filter proposals by status'>
            <button
              type='button'
              className='cdp-chip'
              aria-pressed={statusFilter === 'all'}
              onClick={() => setStatusFilter('all')}
            >
              All ({snapshot.upwork.length})
            </button>
            {upworkStatuses.map(status => (
              <button
                key={status}
                type='button'
                className='cdp-chip'
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {status[0].toUpperCase() + status.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {filteredProposals.length === 0 ? (
          <p className='cdp-muted'>
            {snapshot.upwork.length === 0
              ? 'No proposals logged yet.'
              : 'No proposals match that search or status filter.'}
          </p>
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
                {filteredProposals.map(proposal => {
                  const safeUrl = safeHttpsUrl(proposal.jobUrl)

                  return editingId === proposal.id ? (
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
                        {safeUrl ? (
                          <a href={safeUrl} target='_blank' rel='noreferrer noopener'>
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
                          className='cdp-btn cdp-btn--small cdp-btn--danger'
                          disabled={busy}
                          onClick={() => setRemoveTarget(proposal)}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  )
                })}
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

      <McConfirmDialog
        open={removeTarget !== null}
        title='Remove proposal'
        description={removeTarget ? `Remove "${removeTarget.jobTitle}" from the Upwork log?` : ''}
        confirmLabel='Remove proposal'
        tone='danger'
        busy={busy}
        onConfirm={confirmRemove}
        onClose={() => setRemoveTarget(null)}
      />
    </>
  )
}
