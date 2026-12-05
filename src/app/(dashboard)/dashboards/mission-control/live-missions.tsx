'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { getSupabase } from '@/lib/supabase'

import { missionAssignees, missionTemplates, type MissionsResponse } from '@/lib/mission-control/missions'
import type { HermesWorkerDiagnostics } from '@/lib/mission-control/types'
import { MissionApprovals } from './mission-approvals'
import { PlanReview } from './plan-review'

type ArtifactKind = 'note' | 'document' | 'record' | 'link'
type Data = MissionsResponse
type LiveView = 'today' | 'missions' | 'agents' | 'timeline'

const display = (value: string) => value.replaceAll('_', ' ')
const date = (value: string | null) => (value ? new Date(value).toLocaleString() : 'Not set')

export function LiveMissions({ view }: { view: LiveView }) {
  const [runtime, setRuntime] = useState<HermesWorkerDiagnostics | null>(null)
  const [pendingActions, setPendingActions] = useState<number | null>(null)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState('')
  const [template, setTemplate] = useState('client_kickoff')
  const [engagementId, setEngagementId] = useState('')
  const [title, setTitle] = useState('')
  const [objective, setObjective] = useState('')
  const [definitionOfDone, setDefinitionOfDone] = useState('')
  const [sourceContext, setSourceContext] = useState('')
  const [due, setDue] = useState('')
  const [note, setNote] = useState('')
  const [reference, setReference] = useState('')
  const [priority, setPriority] = useState('normal')
  const [reassignTo, setReassignTo] = useState('')
  const [boardMission, setBoardMission] = useState('')
  const [boardEngagement, setBoardEngagement] = useState('')
  const [boardDepartment, setBoardDepartment] = useState('')
  const busyRef = useRef(false)
  const requestSequence = useRef(0)
  const requestId = useRef<string | null>(null)
  const pendingCreate = useRef<object | null>(null)
  const [kind, setKind] = useState<ArtifactKind>('note')

  const request = useCallback(async (body?: object) => {
    const sequence = ++requestSequence.current
    const session = await getSupabase()?.auth.getSession()
    const token = session?.data.session?.access_token

    const response = await fetch('/api/mission-control/missions', {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    })

    const result = await response.json().catch(() => ({}))

    if (!response.ok) {
      const error = new Error(
        result.error ||
          result.message ||
          (response.status === 401 ? 'Sign in to access live missions.' : 'Live missions are unavailable.')
      ) as Error & { status?: number }

      error.status = response.status
      throw error
    }

    if (sequence === requestSequence.current) {
      setData(result)
      setError('')
    }

    return result as Data
  }, [])

  useEffect(() => {
    setSelected(new URLSearchParams(window.location.search).get('mission') || '')
    void request().catch(e => setError(e.message))
    const refresh = () => void request().catch(e => setError(e.message))

    const loadActions = async () => {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        const response = await fetch('/api/mission-control/actions', {
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        })

        if (!response.ok) throw new Error('Unavailable')
        const result = await response.json()

        setPendingActions(
          result.enabled
            ? result.actions.filter(
                (a: { status: string; expires_at: string }) =>
                  a.status === 'pending' && new Date(a.expires_at).getTime() > Date.now()
              ).length
            : null
        )
      } catch {
        setPendingActions(null)
      }
    }

    const loadRuntime = async () => {
      try {
        const session = await getSupabase()?.auth.getSession()
        const token = session?.data.session?.access_token

        const response = await fetch('/api/mission-control/runtime', {
          cache: 'no-store',
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        })

        if (!response.ok) throw new Error('Unavailable')
        setRuntime(await response.json())
      } catch {
        setRuntime(null)
      }
    }

    const refreshAll = () => {
      if (busyRef.current) return
      refresh()
      void loadActions()
      void loadRuntime()
    }

    void loadActions()
    void loadRuntime()
    const timer = window.setInterval(refreshAll, 30_000)

    window.addEventListener('mc-actions-changed', refreshAll)
    window.addEventListener('mc-missions-changed', refreshAll)
    const follow = (event: Event) => setSelected(String((event as CustomEvent<unknown>).detail ?? ''))

    window.addEventListener('mc-mission-selected', follow)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('mc-actions-changed', refreshAll)
      window.removeEventListener('mc-missions-changed', refreshAll)
      window.removeEventListener('mc-mission-selected', follow)
    }
  }, [request])

  function selectMission(id: string) {
    setSelected(id)
    const url = new URL(window.location.href)

    if (id) url.searchParams.set('mission', id)
    else url.searchParams.delete('mission')
    window.history.replaceState(null, '', url)

    // Missions renders a second instance for the timeline; keep both on the same mission.
    window.dispatchEvent(new CustomEvent('mc-mission-selected', { detail: id }))
  }

  async function submit(body: object) {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    const submittedNote = note
    const submittedReference = reference

    try {
      const creating = 'action' in body && body.action === 'create'
      const command = creating ? (pendingCreate.current ||= body) : body

      await request(command)

      if (creating) {
        requestId.current = null
        pendingCreate.current = null
      }

      window.dispatchEvent(new Event('mc-missions-changed'))
      if ('note' in body || 'artifact' in body) setNote(current => (current === submittedNote ? '' : current))
      if ('artifact' in body) setReference(current => (current === submittedReference ? '' : current))
    } catch (e) {
      if (
        'action' in body &&
        body.action === 'create' &&
        e instanceof Error &&
        'status' in e &&
        typeof e.status === 'number' &&
        e.status >= 400 &&
        e.status < 500
      ) {
        pendingCreate.current = null
        requestId.current = null
      }

      setError(
        (e instanceof Error ? e.message : 'Action failed.') +
          (pendingCreate.current ? ' Retrying creation will use the original request and values.' : '')
      )
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const mission = data?.missions.find(item => item.id === selected)
  const assignments = data?.missions.flatMap(m => m.assignments.map(a => ({ ...a, mission: m }))) || []
  const open = data?.missions.filter(m => !['completed', 'canceled'].includes(m.status)) || []

  const attention = assignments.filter(
    a => a.mission.lifecycle === 'active' && ['blocked', 'returned', 'submitted'].includes(a.status)
  )

  const events = mission?.audit || []

  return (
    <div className='mc-live'>
      {error && (
        <p className='mc-live-alert' role='alert'>
          {error}{' '}
          <button type='button' onClick={() => void request().catch(e => setError(e.message))}>
            Retry
          </button>
        </p>
      )}
      {!data && !error && <p className='mc-note'>Loading live missions…</p>}
      {data && (
        <>
          <button
            type='button'
            className='mc-live-refresh'
            disabled={busy}
            onClick={() => void request().catch(e => setError(e.message))}
          >
            Refresh live work
          </button>
          {view === 'today' && (
            <>
              <section className='mc-panel mc-needs'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>TODAY</span>
                    <h3>Needs you</h3>
                  </div>
                  <b className='mc-count'>{attention.length + (pendingActions ?? 0)}</b>
                </div>
                {pendingActions ? (
                  <div className='mc-needs-row' data-status='decision'>
                    <span className='mc-dot' data-tone='accent' />
                    <div>
                      <strong>
                        {pendingActions} ClickUp decision{pendingActions === 1 ? '' : 's'} waiting
                      </strong>
                    </div>
                    <button
                      type='button'
                      onClick={() => {
                        window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                        window.location.hash = 'missions'
                      }}
                    >
                      Review
                    </button>
                  </div>
                ) : null}
                {attention.slice(0, 6).map(a => (
                  <div className='mc-needs-row' data-status={a.status} key={a.id}>
                    <span className='mc-dot' data-tone={a.status === 'submitted' ? 'accent' : 'warn'} />
                    <div>
                      <strong>{a.mission.title}</strong>
                      <span>{a.title}</span>
                    </div>
                    <button
                      type='button'
                      onClick={() => {
                        selectMission(a.mission.id)
                        window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                      }}
                    >
                      {a.status === 'submitted' ? 'Accept or return' : 'Unblock'}
                    </button>
                  </div>
                ))}
                {attention.length > 6 && <p className='mc-note'>and {attention.length - 6} more</p>}
                {!attention.length && !pendingActions && <p className='mc-note'>Nothing needs you right now.</p>}
              </section>
              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>TODAY</span>
                    <h3>Live missions</h3>
                  </div>
                </div>
                {open.length ? (
                  open.map(m => {
                    const total = m.assignments.length
                    const done = m.assignments.filter(a => a.status === 'accepted').length
                    const pct = total ? Math.round((done / total) * 100) : 0
                    const lead = m.assignments.find(a => a.status !== 'accepted') || m.assignments[0]

                    return (
                      <button
                        key={m.id}
                        type='button'
                        className='mc-mission-row'
                        onClick={() => {
                          selectMission(m.id)
                          window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                        }}
                      >
                        <strong>{m.title}</strong>
                        <span>{lead ? `${lead.assignee} · ${lead.department}` : 'Unassigned'}</span>
                        <span className='mc-progress' aria-label={`${done} of ${total} accepted`}>
                          <i style={{ width: pct + '%' }} />
                        </span>
                        <span>{m.dueAt ? `Due ${date(m.dueAt)}` : 'No due date'}</span>
                      </button>
                    )
                  })
                ) : (
                  <p className='mc-note'>No open missions.</p>
                )}
              </section>
            </>
          )}
          {view === 'agents' && (
            <>
              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>LIVE WORK</span>
                    <h3>Department queues</h3>
                  </div>
                </div>
                <p className='mc-note'>
                  Worker diagnostics: {runtime ? display(runtime.status) : 'unavailable'}
                  {runtime?.lastPollAt ? ` · Last poll ${date(runtime.lastPollAt)}` : ''}. Assignment readiness is
                  separate from worker health.
                </p>
                {runtime?.profiles.map(profile => (
                  <div className='mc-live-row' key={profile.profile}>
                    <strong>{profile.profile}</strong>
                    <span>
                      Last check: {profile.lastCheck || 'unknown'} · Active runs: {profile.active.length}
                    </span>
                  </div>
                ))}
                {assignments.length ? (
                  Object.entries(Object.groupBy(assignments, a => a.department)).map(([name, queue]) => (
                    <div className='mc-live-row' key={name}>
                      <strong>{name}</strong>
                      <span>
                        {queue?.filter(a => a.status === 'ready').length || 0} ready ·{' '}
                        {queue?.filter(a => a.status === 'blocked').length || 0} blocked ·{' '}
                        {queue?.filter(a => a.status === 'submitted').length || 0} awaiting acceptance ·{' '}
                        {queue?.length || 0} total
                      </span>
                    </div>
                  ))
                ) : (
                  <p className='mc-note'>
                    No live assignments yet. Readiness reflects assignment status, not agent availability.
                  </p>
                )}
              </section>
              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>LIVE MISSIONS</span>
                    <h3>Mission assignments</h3>
                  </div>
                </div>
                <div className='mc-live-form'>
                  <label>
                    Mission
                    <select value={boardMission} onChange={e => setBoardMission(e.target.value)}>
                      <option value=''>All missions</option>
                      {data.missions.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Client / project
                    <select value={boardEngagement} onChange={e => setBoardEngagement(e.target.value)}>
                      <option value=''>All engagements</option>
                      {data.engagements.map(e => (
                        <option key={e.id} value={e.id}>
                          {e.client} · {e.project}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Department
                    <select value={boardDepartment} onChange={e => setBoardDepartment(e.target.value)}>
                      <option value=''>All departments</option>
                      {Array.from(new Set(assignments.map(a => a.department)))
                        .sort()
                        .map(d => (
                          <option key={d}>{d}</option>
                        ))}
                    </select>
                  </label>
                </div>
                {assignments
                  .filter(
                    a =>
                      (!boardMission || a.mission.id === boardMission) &&
                      (!boardEngagement || a.mission.engagementId === boardEngagement) &&
                      (!boardDepartment || a.department === boardDepartment)
                  )
                  .map(a => (
                    <button
                      key={a.id}
                      type='button'
                      className='mc-live-choice'
                      onClick={() => {
                        selectMission(a.mission.id)
                        window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'missions' }))
                      }}
                    >
                      <strong>{a.title}</strong>
                      <span>
                        {a.mission.title} · {a.department} · {display(a.status)} · Due {date(a.dueAt)}
                      </span>
                    </button>
                  ))}
                {!assignments.length && <p className='mc-note'>No live mission assignments.</p>}
              </section>
            </>
          )}
          {view === 'missions' && (
            <div className='mc-missions-split'>
              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>LIVE WORK</span>
                    <h3>Start a mission</h3>
                  </div>
                </div>
                <form
                  className='mc-live-form'
                  onSubmit={e => {
                    e.preventDefault()
                    void submit({
                      action: 'create',
                      requestId: requestId.current || (requestId.current = crypto.randomUUID()),
                      template,
                      ...(engagementId ? { engagementId } : {}),
                      ...(title.trim() ? { title: title.trim() } : {}),
                      ...(objective.trim() ? { objective: objective.trim() } : {}),
                      ...(definitionOfDone.trim() ? { definitionOfDone: definitionOfDone.trim() } : {}),
                      ...(sourceContext.trim() ? { sourceContext: sourceContext.trim() } : {}),
                      ...(due ? { dueAt: new Date(due).toISOString() } : {}),
                      priority
                    })
                  }}
                >
                  <label>
                    Template
                    <select value={template} onChange={e => setTemplate(e.target.value)}>
                      {missionTemplates.map(item => (
                        <option key={item} value={item}>
                          {display(item)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Client / project
                    <select value={engagementId} onChange={e => setEngagementId(e.target.value)}>
                      <option value=''>None selected</option>
                      {data.engagements.map(e => (
                        <option key={e.id} value={e.id}>
                          {e.client} · {e.project}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Title (optional)
                    <input value={title} onChange={e => setTitle(e.target.value)} />
                  </label>
                  <label>
                    Objective (optional)
                    <textarea
                      required={template === 'custom_mission'}
                      value={objective}
                      onChange={e => setObjective(e.target.value)}
                      maxLength={3000}
                    />
                  </label>
                  <label>
                    Definition of done (optional)
                    <textarea
                      value={definitionOfDone}
                      onChange={e => setDefinitionOfDone(e.target.value)}
                      maxLength={3000}
                    />
                  </label>
                  <label>
                    Source context (optional)
                    <textarea value={sourceContext} onChange={e => setSourceContext(e.target.value)} maxLength={3000} />
                  </label>
                  <label>
                    Due (optional)
                    <input type='datetime-local' value={due} onChange={e => setDue(e.target.value)} />
                  </label>
                  <label>
                    Priority
                    <select value={priority} onChange={e => setPriority(e.target.value)}>
                      {['low', 'normal', 'high', 'urgent'].map(p => (
                        <option key={p}>{p}</option>
                      ))}
                    </select>
                  </label>
                  <button disabled={busy} type='submit'>
                    Create mission
                  </button>
                </form>
              </section>
              <section className='mc-panel mc-live-section'>
                <div className='mc-panel-heading'>
                  <div>
                    <span>LIVE WORK</span>
                    <h3>Missions</h3>
                  </div>
                </div>
                {data.missions.length ? (
                  data.missions.map(m => (
                    <button
                      type='button'
                      className='mc-live-choice'
                      key={m.id}
                      onClick={() => selectMission(m.id)}
                      aria-pressed={selected === m.id}
                    >
                      <strong>{m.title}</strong>
                      <span>
                        {display(m.status)} · Due {date(m.dueAt)}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className='mc-note'>No live missions yet. Create one above to start.</p>
                )}
              </section>
              {mission && (
                <section className='mc-panel mc-live-section'>
                  <div className='mc-panel-heading'>
                    <div>
                      <span>MISSION DETAIL</span>
                      <h3>{mission.title}</h3>
                    </div>
                  </div>
                  <p>{mission.objective}</p>
                  <p>
                    <strong>Definition of done:</strong> {mission.definitionOfDone}
                  </p>
                  {mission.sourceContext && (
                    <p>
                      <strong>Source context:</strong> {mission.sourceContext}
                    </p>
                  )}
                  <p className='mc-note'>
                    Status: {display(mission.status)} · Due: {date(mission.dueAt)} · Priority: {mission.priority} ·
                    Lifecycle: {mission.lifecycle}
                  </p>
                  <div className='mc-live-form'>
                    <label>
                      Update due date
                      <input type='datetime-local' value={due} onChange={e => setDue(e.target.value)} />
                    </label>
                    <button
                      type='button'
                      disabled={busy}
                      onClick={() =>
                        void submit({
                          action: 'set_mission_due',
                          missionId: mission.id,
                          expectedVersion: mission.version,
                          dueAt: due ? new Date(due).toISOString() : null
                        })
                      }
                    >
                      Save mission due date
                    </button>
                    <label>
                      Update priority
                      <select value={priority} onChange={e => setPriority(e.target.value)}>
                        {['low', 'normal', 'high', 'urgent'].map(p => (
                          <option key={p}>{p}</option>
                        ))}
                      </select>
                    </label>
                    <button
                      type='button'
                      disabled={busy}
                      onClick={() =>
                        void submit({
                          action: 'set_priority',
                          missionId: mission.id,
                          expectedVersion: mission.version,
                          priority
                        })
                      }
                    >
                      Save priority
                    </button>
                  </div>
                  <div className='mc-live-actions'>
                    {mission.lifecycle === 'active' && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void submit({ action: 'pause', missionId: mission.id, expectedVersion: mission.version })
                        }
                      >
                        Pause mission
                      </button>
                    )}
                    {mission.lifecycle === 'paused' && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void submit({ action: 'resume', missionId: mission.id, expectedVersion: mission.version })
                        }
                      >
                        Resume mission
                      </button>
                    )}
                    {mission.lifecycle !== 'canceled' && (
                      <button
                        disabled={busy || !note.trim()}
                        onClick={() =>
                          void submit({
                            action: 'cancel',
                            missionId: mission.id,
                            expectedVersion: mission.version,
                            note: note.trim()
                          })
                        }
                      >
                        Cancel mission
                      </button>
                    )}
                    {mission.lifecycle === 'canceled' && (
                      <button
                        disabled={busy || !note.trim()}
                        onClick={() =>
                          void submit({
                            action: 'reopen',
                            missionId: mission.id,
                            expectedVersion: mission.version,
                            note: note.trim()
                          })
                        }
                      >
                        Reopen mission
                      </button>
                    )}
                  </div>
                  <p className='mc-note'>
                    Enter a reason below to cancel or reopen. Clearing the due date and saving removes it.
                  </p>
                  {mission.assignments.map(a => (
                    <div className='mc-live-assignment' key={a.id}>
                      <strong>{a.title}</strong>
                      {mission.lifecycle === 'active' &&
                        a.executionMode !== 'external_receipt' &&
                        ['waiting', 'ready', 'returned', 'blocked'].includes(a.status) && (
                          <div className='mc-live-form'>
                            <label>
                              Reassign {a.title}
                              <select value={reassignTo} onChange={e => setReassignTo(e.target.value)}>
                                <option value=''>Select profile</option>
                                {missionAssignees.map(profile => (
                                  <option key={profile.id} value={profile.id}>
                                    {profile.department} · {profile.id}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <button
                              type='button'
                              disabled={busy || !reassignTo || !note.trim() || reassignTo === a.assignee}
                              onClick={() =>
                                void submit({
                                  action: 'reassign',
                                  missionId: mission.id,
                                  assignmentId: a.id,
                                  expectedVersion: a.version,
                                  assignee: reassignTo,
                                  note: note.trim()
                                })
                              }
                            >
                              Reassign
                            </button>
                          </div>
                        )}
                      <p>
                        {a.department} · {a.assignee || 'Unassigned'} · {display(a.status)} · Due {date(a.dueAt)}
                      </p>
                      <p>{a.instructions}</p>
                      <p className='mc-note'>
                        Depends on: {a.dependsOn.length ? a.dependsOn.join(', ') : 'None'} · Handoff to:{' '}
                        {a.handoffTo.length ? a.handoffTo.join(', ') : 'None listed'}
                      </p>
                      {a.artifact && (
                        <p>
                          Outcome / evidence: {a.artifact.summary} · {a.artifact.kind}: {a.artifact.reference}
                        </p>
                      )}
                      {a.executionMode === 'external_receipt' && (
                        <p className='mc-note'>
                          Execution: {display(a.executionMode)}. Evidence is recorded by the connected process.
                        </p>
                      )}
                      {a.status === 'blocked' && (
                        <p>
                          Blocked:{' '}
                          {mission.audit.filter(e => e.assignmentId === a.id && e.action === 'block').at(-1)?.note ||
                            'No reason recorded'}
                        </p>
                      )}
                      <div className='mc-live-actions'>
                        {a.executionMode !== 'external_receipt' &&
                          ['ready', 'returned', 'blocked'].includes(a.status) && (
                            <button
                              disabled={busy}
                              onClick={() =>
                                void submit({
                                  action: 'start',
                                  missionId: mission.id,
                                  assignmentId: a.id,
                                  expectedVersion: a.version
                                })
                              }
                            >
                              Start
                            </button>
                          )}
                        {a.status === 'in_progress' && a.executionMode !== 'external_receipt' && (
                          <>
                            <button
                              disabled={busy || !note.trim() || !reference.trim()}
                              onClick={() =>
                                void submit({
                                  action: 'submit',
                                  missionId: mission.id,
                                  assignmentId: a.id,
                                  expectedVersion: a.version,
                                  artifact: { kind, reference: reference.trim(), summary: note.trim() }
                                })
                              }
                            >
                              Submit handoff
                            </button>
                            <button
                              disabled={busy || !note.trim()}
                              onClick={() =>
                                void submit({
                                  action: 'block',
                                  missionId: mission.id,
                                  assignmentId: a.id,
                                  expectedVersion: a.version,
                                  note: note.trim()
                                })
                              }
                            >
                              Mark blocked
                            </button>
                          </>
                        )}
                        {a.status === 'submitted' && (
                          <>
                            {mission.template === 'custom_mission' && a.key === 'route_plan' ? (
                              <PlanReview
                                summary={a.artifact?.summary || ''}
                                busy={busy}
                                onAccept={() =>
                                  void submit({
                                    action: 'accept',
                                    missionId: mission.id,
                                    assignmentId: a.id,
                                    expectedVersion: a.version
                                  })
                                }
                              />
                            ) : (
                              <button
                                disabled={busy}
                                onClick={() =>
                                  void submit({
                                    action: 'accept',
                                    missionId: mission.id,
                                    assignmentId: a.id,
                                    expectedVersion: a.version,
                                    ...(note.trim() ? { note: note.trim() } : {})
                                  })
                                }
                              >
                                Accept
                              </button>
                            )}
                            {a.executionMode !== 'external_receipt' && (
                              <button
                                disabled={busy || !note.trim()}
                                onClick={() =>
                                  void submit({
                                    action: 'return',
                                    missionId: mission.id,
                                    assignmentId: a.id,
                                    expectedVersion: a.version,
                                    note: note.trim()
                                  })
                                }
                              >
                                Return
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  <div className='mc-live-form'>
                    <label>
                      Handoff summary / reason
                      <textarea value={note} onChange={e => setNote(e.target.value)} />
                    </label>
                    <label>
                      Evidence type
                      <select value={kind} onChange={e => setKind(e.target.value as ArtifactKind)}>
                        <option value='note'>Note</option>
                        <option value='document'>Document</option>
                        <option value='record'>Record</option>
                        <option value='link'>Link</option>
                      </select>
                    </label>
                    <label>
                      Evidence reference
                      <input value={reference} onChange={e => setReference(e.target.value)} />
                    </label>
                  </div>
                  {mission.template === 'client_kickoff' && (
                    <MissionApprovals missionId={mission.id} mission={mission} />
                  )}
                  <p className='mc-note'>
                    Enter a summary and evidence reference before submitting a handoff. A reason is required to block or
                    return work.
                  </p>
                </section>
              )}
            </div>
          )}
          {view === 'timeline' && (
            <section className='mc-panel mc-live-section'>
              <div className='mc-panel-heading'>
                <div>
                  <span>LIVE WORK</span>
                  <h3>Mission timeline</h3>
                </div>
              </div>
              <label className='mc-live-select'>
                Mission
                <select value={selected} onChange={e => selectMission(e.target.value)}>
                  <option value=''>Select a mission</option>
                  {data.missions.map(m => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </label>
              {mission ? (
                events.length ? (
                  events.map(e => (
                    <div className='mc-timeline-row' key={e.id}>
                      <span>•</span>
                      <div>
                        <b>{display(e.action)}</b>
                        <p>
                          {e.actor} · {date(e.createdAt)}
                          {e.assignmentId
                            ? ` · ${mission.assignments.find(a => a.id === e.assignmentId)?.title || e.assignmentId}`
                            : ''}
                        </p>
                        {e.note && <p>{e.note}</p>}
                        {e.artifact && (
                          <p>
                            {e.artifact.summary} · {e.artifact.reference}
                          </p>
                        )}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className='mc-note'>No events recorded for this mission.</p>
                )
              ) : (
                <p className='mc-note'>Select a mission to see its recorded events.</p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  )
}
