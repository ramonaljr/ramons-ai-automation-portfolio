'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import Link from 'next/link'

import type { autoToOpportunity } from '@/lib/ideas/pure';
import { ACTIVE_STATUSES } from '@/lib/ideas/pure'
import { AlertBanner } from '@/components/ui/alert-banner'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterChips } from '@/components/ui/filter-chips'
import { Progress } from '@/components/ui/progress'
import type {
  BusinessMode,
  EngagementSummary,
  IdeaMessage,
  IdeaRunRow,
  IdeaRunSummary,
  IdeasSection,
  IdeaWorkerStatus
} from '@/lib/ideas/types'
import { getSupabase } from '@/lib/supabase'
import { AutomationOutput } from './components/automation-output'
import { BusinessOutput } from './components/business-output'
import { RunChat } from './components/run-chat'
import { getStageProgress, StageBar } from './components/stage-bar'

export function IdeasWorkspace() {
  const [section, setSection] = useState<IdeasSection>('business')
  const [bizMode, setBizMode] = useState<BusinessMode>('industry')
  const [topic, setTopic] = useState('')
  const [clientName, setClientName] = useState('')
  const [notes, setNotes] = useState('')
  const [selectedEngId, setSelectedEngId] = useState('')

  const [runs, setRuns] = useState<IdeaRunSummary[]>([])
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [selectedRun, setSelectedRun] = useState<IdeaRunRow | null>(null)
  const [messages, setMessages] = useState<IdeaMessage[]>([])
  const [worker, setWorker] = useState<IdeaWorkerStatus | null>(null)
  const [engagements, setEngagements] = useState<EngagementSummary[]>([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [mobilePane, setMobilePane] = useState<'runs' | 'detail'>('runs')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [liveMsg, setLiveMsg] = useState('')
  const importRef = useRef<HTMLInputElement | null>(null)
  const selectedIdRef = useRef<string | null>(null)

  selectedIdRef.current = selectedRunId

  const apiFetch = useCallback(async (path: string, init?: RequestInit) => {
    const sb = getSupabase()
    const { data } = (await sb?.auth.getSession()) ?? { data: { session: null } }
    const token = data.session?.access_token

    if (!token) throw new Error('Sign in to access Ideas.')

    const res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {})
      }
    })

    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>

    if (!res.ok) throw new Error(String(payload.error ?? 'Request failed.'))

    return payload
  }, [])

  const loadRuns = useCallback(async () => {
    try {
      const [runsRes, engRes] = await Promise.all([
        apiFetch('/api/ideas/runs'),
        apiFetch('/api/ideas/engagements').catch(() => ({ engagements: [] }))
      ])

      const list = (runsRes.runs ?? []) as IdeaRunSummary[]

      setRuns(list)
      setWorker((runsRes.worker ?? null) as IdeaWorkerStatus | null)
      const engList = (engRes.engagements ?? []) as EngagementSummary[]

      setEngagements(engList)

      if (!selectedIdRef.current && list.length > 0) {
        setSelectedRunId(list[0].id)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load runs.')
    }
  }, [apiFetch])

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const res = await apiFetch(`/api/ideas/runs/${encodeURIComponent(id)}`)
        const row = res.run as IdeaRunRow

        setSelectedRun((prev) => {
          if (prev && prev.id === row.id && prev.updated_at > row.updated_at) return prev

          return row
        })
        setMessages((res.messages ?? []) as IdeaMessage[])
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load run details.')
      }
    },
    [apiFetch]
  )

  useEffect(() => {
    void loadRuns()
  }, [loadRuns])

  useEffect(() => {
    if (selectedRunId) {
      void loadDetail(selectedRunId)
    } else {
      setSelectedRun(null)
      setMessages([])
    }
  }, [selectedRunId, loadDetail])

  useEffect(() => {
    const sb = getSupabase()

    if (!sb) return

    const channel = sb
      .channel('ideas-workspace-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'idea_runs' }, (payload) => {
        void loadRuns()
        const changedId = (payload.new as { id?: string } | null)?.id

        if (changedId && changedId === selectedIdRef.current) {
          void loadDetail(changedId)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'idea_messages' }, (payload) => {
        const runId = (payload.new as { run_id?: string } | null)?.run_id

        if (runId && runId === selectedIdRef.current) {
          void loadDetail(runId)
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'idea_worker' }, () => {
        void loadRuns()
      })
      .subscribe()

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadRuns()
        if (selectedIdRef.current) void loadDetail(selectedIdRef.current)
      }
    }

    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      void sb.removeChannel(channel)
    }
  }, [loadRuns, loadDetail])

  const sectionRuns = useMemo(() => runs.filter((r) => r.section === section), [runs, section])

  const statusCounts = useMemo(() => {
    let active = 0
    let waiting = 0
    let done = 0
    let failed = 0

    for (const r of sectionRuns) {
      if (r.status && ACTIVE_STATUSES.has(r.status)) active += 1
      if (r.status === 'waiting_gate1' || r.status === 'waiting_gate2' || r.status === 'waiting_reply') waiting += 1
      if (r.status === 'done') done += 1
      if (r.status === 'failed') failed += 1
    }

    return { active, waiting, done, failed }
  }, [sectionRuns])

  const filteredRuns = useMemo(() => {
    return sectionRuns.filter((r) => {
      if (statusFilter === 'all') return true
      if (statusFilter === 'active') return Boolean(r.status && ACTIVE_STATUSES.has(r.status))

      if (statusFilter === 'waiting') {
        return r.status === 'waiting_gate1' || r.status === 'waiting_gate2' || r.status === 'waiting_reply'
      }

      return r.status === statusFilter
    })
  }, [sectionRuns, statusFilter])

  const activeRuns = useMemo(
    () => runs.filter((r) => Boolean(r.status && ACTIVE_STATUSES.has(r.status))),
    [runs]
  )

  const liveFocusRun = useMemo(
    () =>
      activeRuns.find((r) => r.id === selectedRunId) ??
      activeRuns.find((r) => r.status === 'running') ??
      activeRuns[0] ??
      null,
    [activeRuns, selectedRunId]
  )

  const runningCount = useMemo(
    () => activeRuns.filter((r) => r.status === 'running' || r.status === 'queued' || r.status === 'answered').length,
    [activeRuns]
  )

  const waitingGateCount = useMemo(
    () =>
      activeRuns.filter(
        (r) => r.status === 'waiting_gate1' || r.status === 'waiting_gate2' || r.status === 'waiting_reply'
      ).length,
    [activeRuns]
  )

  const liveProgress = liveFocusRun
    ? getStageProgress(liveFocusRun.section, liveFocusRun.stage ?? '', liveFocusRun.status ?? 'queued')
    : null

  async function handleStartRun(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)

    try {
      const res = await apiFetch('/api/ideas/runs', {
        method: 'POST',
        body: JSON.stringify({
          kind: section === 'automation' ? 'auto@2' : 'business',
          mode: section === 'business' ? bizMode : undefined,
          topic,
          client: section === 'automation' ? clientName : undefined,
          engagement_id: section === 'automation' && selectedEngId ? selectedEngId : undefined,
          notes: section === 'automation' ? notes : undefined
        })
      })

      const created = res.run as IdeaRunRow

      setTopic('')
      setNotes('')
      setLiveMsg('Run queued.')
      await loadRuns()
      setSelectedRunId(created.id)
      setMobilePane('detail')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start run.')
    } finally {
      setBusy(false)
    }
  }

  async function handleImport(file: File) {
    setError('')
    setBusy(true)

    try {
      const parsed = JSON.parse(await file.text()) as unknown

      const res = await apiFetch('/api/ideas/runs', {
        method: 'POST',
        body: JSON.stringify({ action: 'import', run: parsed })
      })

      const created = res.run as IdeaRunRow

      setLiveMsg('Run imported.')
      await loadRuns()
      setSelectedRunId(created.id)
      setMobilePane('detail')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import run JSON.')
    } finally {
      setBusy(false)
      if (importRef.current) importRef.current.value = ''
    }
  }

  async function handleToggleWorkerPause() {
    if (!worker) return
    setBusy(true)

    try {
      const res = await apiFetch('/api/ideas/worker', {
        method: 'PATCH',
        body: JSON.stringify({ paused: !worker.paused })
      })

      setWorker(res.worker as IdeaWorkerStatus)
      setLiveMsg(!worker.paused ? 'Worker paused.' : 'Worker resumed.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update worker.')
    } finally {
      setBusy(false)
    }
  }

  async function handleRunAction(action: 'cancel' | 'retry') {
    if (!selectedRun) return
    setBusy(true)

    try {
      await apiFetch(`/api/ideas/runs/${encodeURIComponent(selectedRun.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ action })
      })
      setLiveMsg(action === 'cancel' ? 'Run cancelled.' : 'Run re-queued.')
      await Promise.all([loadRuns(), loadDetail(selectedRun.id)])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteRun() {
    if (!selectedRun) return
    setBusy(true)

    try {
      await apiFetch(`/api/ideas/runs/${encodeURIComponent(selectedRun.id)}`, { method: 'DELETE' })
      setLiveMsg('Run deleted.')
      setSelectedRunId(null)
      await loadRuns()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete run.')
    } finally {
      setBusy(false)
    }
  }

  async function handleAddOpportunity(engagementId: string, opp: ReturnType<typeof autoToOpportunity>) {
    setBusy(true)

    try {
      await apiFetch('/api/ideas/engagements', {
        method: 'POST',
        body: JSON.stringify({ engagementId, opportunity: opp })
      })
      setLiveMsg('Added workflow to client engagement.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add opportunity.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='ideas-shell'>
      <div className='ideas-sr-only' aria-live='polite'>
        {liveMsg}
      </div>

      <header className='ideas-header'>
        <div>
          <div style={{ fontSize: 12, color: 'var(--ideas-ink-3)', fontWeight: 600 }}>IDEAS WORKSPACE</div>
          <h1 className='ideas-serif' style={{ margin: '2px 0 0', fontSize: 24 }}>
            Automation & Business Ideas
          </h1>
        </div>

        <div className='ideas-nav-links'>
          <span
            className={`ideas-pill ${worker?.online ? (worker.paused ? 'ideas-pill-warn' : 'ideas-pill-ok') : 'ideas-pill-err'}`}
          >
            {worker?.online ? (worker.paused ? 'Worker Paused' : 'Worker Online') : 'Worker Offline'}
          </span>
          {worker?.canPause ? (
            <button type='button' className='ideas-btn' disabled={busy} onClick={() => void handleToggleWorkerPause()}>
              {worker.paused ? 'Resume Worker' : 'Pause Worker'}
            </button>
          ) : null}
          <Link href='/dashboards' className='ideas-btn ideas-btn-ghost'>
            All Dashboards
          </Link>
          <a href='/dashboard' className='ideas-btn ideas-btn-ghost'>
            Client Desk
          </a>
        </div>
      </header>

      {activeRuns.length > 0 && liveFocusRun && liveProgress ? (
        <div className='ideas-live-ticker' role='status' aria-label='Live Idea Runs'>
          <div className='ideas-live-ticker-inner'>
            <div className='ideas-live-ticker-meta'>
              <span className='ideas-canvas-badge'>
                <span className='ideas-live-dot' aria-hidden />
                <span>Live Idea Runs</span>
              </span>
              <span className='ideas-pill ideas-pill-bronze'>
                {activeRuns.length} active
                {runningCount > 0 ? ` · ${runningCount} running` : ''}
                {waitingGateCount > 0 ? ` · ${waitingGateCount} waiting gate` : ''}
              </span>
              <button
                type='button'
                className='ideas-live-ticker-link'
                onClick={() => {
                  setSection(liveFocusRun.section)
                  setSelectedRunId(liveFocusRun.id)
                  setMobilePane('detail')
                }}
              >
                {liveFocusRun.title}
              </button>
            </div>
            <div className='ideas-live-ticker-progress'>
              <Progress
                value={liveProgress.step}
                max={liveProgress.total}
                type='bar'
                tone='accent'
                size='sm'
                label={liveProgress.label}
                valueText={`Step ${liveProgress.step} of ${liveProgress.total}`}
              />
            </div>
          </div>
        </div>
      ) : null}

      <div className='ideas-layout'>
        <aside className={`ideas-sidebar ${mobilePane === 'detail' ? 'ideas-pane-hidden' : ''}`}>
          <section className='ideas-card'>
            <div className='ideas-segmented' role='group' aria-label='Idea pipeline track'>
              <button
                type='button'
                aria-pressed={section === 'business'}
                onClick={() => setSection('business')}
              >
                Business Ideas
              </button>
              <button
                type='button'
                aria-pressed={section === 'automation'}
                onClick={() => setSection('automation')}
              >
                Automation
              </button>
            </div>

            <form onSubmit={(e) => void handleStartRun(e)} style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
              {section === 'business' ? (
                <div className='ideas-segmented' role='group' aria-label='Business idea mode'>
                  <button
                    type='button'
                    aria-pressed={bizMode === 'industry'}
                    onClick={() => setBizMode('industry')}
                  >
                    Explore industry
                  </button>
                  <button
                    type='button'
                    aria-pressed={bizMode === 'idea'}
                    onClick={() => setBizMode('idea')}
                  >
                    Test my idea
                  </button>
                </div>
              ) : (
                <>
                  <label className='ideas-field'>
                    <span className='ideas-label'>For client (optional)</span>
                    <select
                      className='ideas-select'
                      value={selectedEngId}
                      onChange={(e) => {
                        const id = e.target.value

                        setSelectedEngId(id)
                        const found = engagements.find((eng) => eng.id === id)

                        if (found && !clientName) setClientName(found.client)
                      }}
                    >
                      <option value=''>Custom / standalone</option>
                      {engagements.map((eng) => (
                        <option key={eng.id} value={eng.id}>
                          {eng.client}{eng.project ? ` — ${eng.project}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className='ideas-field'>
                    <span className='ideas-label'>Client or company name</span>
                    <input
                      className='ideas-input'
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder='e.g. Acme Logistics'
                    />
                  </label>
                </>
              )}

              <label className='ideas-field'>
                <span className='ideas-label'>
                  {section === 'business'
                    ? bizMode === 'idea'
                      ? 'Your business idea to stress-test'
                      : 'Industry or market to explore'
                    : 'Workflow problem & outcome goal'}
                </span>
                <textarea
                  className='ideas-textarea'
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder={
                    section === 'business'
                      ? bizMode === 'idea'
                        ? 'Describe the product, target buyer, and pricing hypothesis...'
                        : 'e.g. Independent dental clinics in the US'
                      : 'Describe the manual process, bottlenecks, and target KPIs...'
                  }
                />
              </label>

              {section === 'automation' ? (
                <label className='ideas-field'>
                  <span className='ideas-label'>Extra notes (optional)</span>
                  <input
                    className='ideas-input'
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder='Tools used, volume, constraints...'
                  />
                </label>
              ) : null}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type='submit' className='ideas-btn ideas-btn-primary' style={{ flex: 1 }} disabled={busy}>
                  Start Run
                </button>
                <button
                  type='button'
                  className='ideas-btn'
                  disabled={busy}
                  onClick={() => importRef.current?.click()}
                >
                  Import JSON
                </button>
                <input
                  ref={importRef}
                  type='file'
                  accept='application/json,.json'
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const file = e.target.files?.[0]

                    if (file) void handleImport(file)
                  }}
                />
              </div>
            </form>

            {!worker?.online ? (
              <AlertBanner variant='warning' title='Worker offline' className='mt-3'>
                Start it locally with <code>pnpm ideas:worker</code> to process queued runs.
              </AlertBanner>
            ) : null}
          </section>

          <section className='ideas-card'>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <h2 className='ideas-serif' style={{ margin: 0, fontSize: 17 }}>
                Runs ({filteredRuns.length})
              </h2>
            </div>

            <FilterChips
              aria-label='Filter runs by status'
              multiple={false}
              all='All'
              allCount={sectionRuns.length}
              clearLabel={false}
              size='sm'
              className='mb-3'
              value={statusFilter === 'all' ? [] : [statusFilter]}
              onValueChange={(next) => setStatusFilter(next[0] ?? 'all')}
              options={[
                { value: 'active', label: 'Active', count: statusCounts.active },
                { value: 'waiting', label: 'Waiting Gate', count: statusCounts.waiting },
                { value: 'done', label: 'Done', count: statusCounts.done },
                { value: 'failed', label: 'Error', count: statusCounts.failed }
              ]}
            />

            <div className='ideas-run-list'>
              {filteredRuns.length === 0 ? (
                <EmptyState
                  variant={statusFilter === 'all' ? 'first-use' : 'no-results'}
                  size='sm'
                  align='start'
                  meta={statusFilter === 'all' ? '0 runs yet' : `0 of ${sectionRuns.length} match`}
                  title={statusFilter === 'all' ? `No ${section} runs yet` : 'No runs match this filter'}
                  description={
                    statusFilter === 'all'
                      ? 'Describe a topic above to queue your first run.'
                      : 'Switch back to All runs or start a new run.'
                  }
                  primaryAction={
                    statusFilter !== 'all' ? { label: 'Show all', onClick: () => setStatusFilter('all') } : undefined
                  }
                  className='py-3'
                />
              ) : (
                filteredRuns.map((item) => (
                  <button
                    key={item.id}
                    type='button'
                    className='ideas-run-item'
                    aria-current={item.id === selectedRunId ? 'true' : undefined}
                    onClick={() => {
                      setSelectedRunId(item.id)
                      setMobilePane('detail')
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                      <strong style={{ fontSize: 14 }}>{item.title}</strong>
                      <span className='ideas-pill'>{item.status ?? 'queued'}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ideas-ink-3)', marginTop: 4 }}>
                      {item.countsLine || item.date}
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>
        </aside>

        <main className='ideas-main'>
          <div className='ideas-mobile-tabs'>
            <button
              type='button'
              className={`ideas-btn ${mobilePane === 'runs' ? 'ideas-btn-primary' : ''}`}
              onClick={() => setMobilePane('runs')}
            >
              Runs ({filteredRuns.length})
            </button>
            <button
              type='button'
              className={`ideas-btn ${mobilePane === 'detail' ? 'ideas-btn-primary' : ''}`}
              onClick={() => setMobilePane('detail')}
            >
              Workspace
            </button>
          </div>

          {error ? (
            <AlertBanner
              variant='danger'
              title={error}
              dismissible
              onOpenChange={(open) => {
                if (!open) setError('')
              }}
            />
          ) : null}

          <div className={mobilePane === 'runs' ? 'ideas-pane-hidden' : ''} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {!selectedRun ? (
              <div className='ideas-card'>
                <EmptyState
                  variant='first-use'
                  headingAs='h2'
                  meta={section === 'automation' ? 'Automation Pipeline' : 'Business Ideas Pipeline'}
                  title='Select or start a run'
                  description='Choose a run from the list or queue a new Business Idea or Automation run on the left.'
                  className='mx-auto py-6'
                />
              </div>
            ) : (
              <>
                <section className='ideas-card'>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                    <div>
                      <h2 className='ideas-serif' style={{ margin: 0, fontSize: 22 }}>
                        {selectedRun.input?.text?.slice(0, 90) || selectedRun.run}
                      </h2>
                      <div style={{ fontSize: 12, color: 'var(--ideas-ink-3)', marginTop: 4 }}>
                        {selectedRun.run} · Updated {new Date(selectedRun.updated_at).toLocaleString()}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {selectedRun.status && ACTIVE_STATUSES.has(selectedRun.status) ? (
                        <button type='button' className='ideas-btn' disabled={busy} onClick={() => void handleRunAction('cancel')}>
                          Cancel
                        </button>
                      ) : null}
                      {(selectedRun.status === 'failed' || selectedRun.status === 'cancelled') ? (
                        <button type='button' className='ideas-btn ideas-btn-primary' disabled={busy} onClick={() => void handleRunAction('retry')}>
                          Retry
                        </button>
                      ) : null}
                      <button type='button' className='ideas-btn' disabled={busy} onClick={() => void handleDeleteRun()}>
                        Delete
                      </button>
                    </div>
                  </div>

                  {selectedRun.error ? (
                    <AlertBanner
                      variant='danger'
                      title='Run failed'
                      className='mb-3'
                      action={
                        selectedRun.status === 'failed' || selectedRun.status === 'cancelled'
                          ? { label: 'Retry', onClick: () => void handleRunAction('retry') }
                          : undefined
                      }
                    >
                      {selectedRun.error}
                    </AlertBanner>
                  ) : null}

                  <StageBar
                    section={selectedRun.data?.format?.startsWith('auto') || selectedRun.input?.pipeline?.startsWith('auto') ? 'automation' : 'business'}
                    stage={selectedRun.stage ?? ''}
                    status={selectedRun.status ?? 'queued'}
                  />
                </section>

                <RunChat
                  run={selectedRun}
                  messages={messages}
                  busy={busy}
                  onSendMessage={async (body, kind) => {
                    setBusy(true)

                    try {
                      await apiFetch(`/api/ideas/runs/${encodeURIComponent(selectedRun.id)}/messages`, {
                        method: 'POST',
                        body: JSON.stringify({ body, kind })
                      })
                      await loadDetail(selectedRun.id)
                    } finally {
                      setBusy(false)
                    }
                  }}
                  onAnswerQuestion={async (messageId, answer) => {
                    setBusy(true)

                    try {
                      await apiFetch(`/api/ideas/runs/${encodeURIComponent(selectedRun.id)}/messages`, {
                        method: 'PATCH',
                        body: JSON.stringify({ messageId, answer })
                      })
                      await Promise.all([loadRuns(), loadDetail(selectedRun.id)])
                    } finally {
                      setBusy(false)
                    }
                  }}
                  onAnswerGate={async (answer) => {
                    setBusy(true)

                    try {
                      await apiFetch(`/api/ideas/runs/${encodeURIComponent(selectedRun.id)}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ action: 'answer_gate', answer })
                      })
                      setLiveMsg('Gate decision submitted.')
                      await Promise.all([loadRuns(), loadDetail(selectedRun.id)])
                    } finally {
                      setBusy(false)
                    }
                  }}
                />

                {selectedRun.data?.format?.startsWith('auto') || selectedRun.input?.pipeline?.startsWith('auto') ? (
                  <AutomationOutput
                    run={selectedRun}
                    engagements={engagements}
                    busy={busy}
                    onSavePilot={async (checkin) => {
                      setBusy(true)

                      try {
                        await apiFetch(`/api/ideas/runs/${encodeURIComponent(selectedRun.id)}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ action: 'save_pilot', checkin })
                        })
                        setLiveMsg('Pilot check-in saved.')
                        await loadDetail(selectedRun.id)
                      } finally {
                        setBusy(false)
                      }
                    }}
                    onAddOpportunity={handleAddOpportunity}
                  />
                ) : (
                  <BusinessOutput run={selectedRun} />
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
