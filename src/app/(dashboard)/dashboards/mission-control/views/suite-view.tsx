'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'

import { Hammer, Megaphone, Pencil, Plus, RefreshCw, Rocket, ShieldCheck, Trash2, Users, X } from 'lucide-react'

import {
  STAGE_LABELS,
  STEP_LABELS,
  SUITE_STAGES,
  SUITE_STEPS,
  fitsCap,
  remainingMinor,
  stepBlock,
  type SuiteCurrency,
  type SuiteProject,
  type SuiteStage,
  type SuiteStep
} from '@/lib/mission-control/suite'
import { formatMoney } from '@/lib/mission-control/subscriptions'
import { getSupabase } from '@/lib/supabase'

import { openConsole } from '../components/console-intent'
import { useMissionControl } from '../mission-control-context'
import type { View } from '@/lib/mission-control/views'
import './suite.css'

const SUITE_MISSIONS_KEY = 'mc-suite-missions'

type LinkedMission = { missionId: string; step: SuiteStep; title?: string }

type SpendEditDraft = {
  id: string
  projectId: string
  amount: string
  note: string
  spentOn: string
}

async function call<T>(body?: object): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch('/api/mission-control/suite', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) throw new Error((data as { error?: string }).error || 'The Product Suite is unavailable.')

  return data as T
}

type Draft = {
  id?: string
  name: string
  offer: string
  audience: string
  price: string
  currency: SuiteCurrency
  stage: SuiteStage
  spendCap: string
}

const emptyDraft: Draft = {
  name: '',
  offer: '',
  audience: '',
  price: '',
  currency: 'PHP',
  stage: 'build',
  spendCap: '0'
}

const stepIcons: Record<SuiteStep, typeof Hammer> = { build: Hammer, buyers: Users, launch: Rocket }

function toDraft(project: SuiteProject): Draft {
  return {
    id: project.id,
    name: project.name,
    offer: project.offer,
    audience: project.audience ?? '',
    price: String(project.priceMinor / 100),
    currency: project.currency,
    stage: project.stage,
    spendCap: String(project.spendCapMinor / 100)
  }
}

function SpendForm({
  project,
  busy,
  onLog
}: {
  project: SuiteProject
  busy: boolean
  onLog: (amount: number, note: string) => Promise<boolean>
}) {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const value = Number(amount)
  const over = amount !== '' && Number.isFinite(value) && !fitsCap(project, Math.round(value * 100))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (await onLog(value, note.trim())) {
      setAmount('')
      setNote('')
    }
  }

  return (
    <form className='mc-suite-spend-form' onSubmit={event => void submit(event)}>
      <label>
        Log spend
        <input value={amount} inputMode='decimal' placeholder='0' onChange={event => setAmount(event.target.value)} />
      </label>
      <label className='mc-suite-grow'>
        What for
        <input
          value={note}
          maxLength={120}
          placeholder='e.g. Ads test'
          onChange={event => setNote(event.target.value)}
        />
      </label>
      <button
        type='submit'
        className='mc-ops-ghost-btn mc-ops-btn-sm'
        disabled={busy || !amount || !Number.isFinite(value) || value <= 0 || over}
      >
        Log
      </button>
      {over && <span className='mc-suite-warn'>That would go over the cap.</span>}
    </form>
  )
}

/** Build a product, find buyers, launch: each step drafts with Hermes and anything outward waits in Approvals. */
export function SuiteView({ onNavigate }: { onNavigate: (view: View) => void }) {
  const { selectMission } = useMissionControl()
  const [projects, setProjects] = useState<SuiteProject[]>([])
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState<{ message: string; missionId: string | null } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [confirmDeleteSpendId, setConfirmDeleteSpendId] = useState<string | null>(null)
  const [editingSpend, setEditingSpend] = useState<SpendEditDraft | null>(null)
  const [expandedSpendIds, setExpandedSpendIds] = useState<Record<string, boolean>>({})
  const [linkedMissions, setLinkedMissions] = useState<Record<string, LinkedMission>>({})

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SUITE_MISSIONS_KEY)

      // eslint-disable-next-line react-hooks/set-state-in-effect -- read after mount, so the server and first client render match
      if (raw) setLinkedMissions(JSON.parse(raw) as Record<string, LinkedMission>)
    } catch {
      /* ignore storage read errors */
    }
  }, [])

  const load = useCallback(async () => {
    setLoading(true)

    try {
      const data = await call<{ projects: SuiteProject[]; available: boolean }>()

      setProjects(data.projects)
      setAvailable(data.available)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The Product Suite is unavailable.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void load()
  }, [load])

  async function run(body: object, done: string) {
    setBusy(true)

    try {
      await call(body)
      setNotice(done)
      setError('')
      await load()

      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')

      return false
    } finally {
      setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    const price = draft.price === '' ? 0 : Number(draft.price)
    const spendCap = draft.spendCap === '' ? 0 : Number(draft.spendCap)

    if (!draft.name.trim() || !draft.offer.trim()) {
      setError('Add a name and say what the product is.')

      return
    }

    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(spendCap) || spendCap < 0) {
      setError('Price and spend cap must be zero or more.')

      return
    }

    const project = {
      ...(draft.id ? { id: draft.id } : {}),
      name: draft.name.trim(),
      offer: draft.offer.trim(),
      audience: draft.audience.trim() || null,
      price,
      currency: draft.currency,
      stage: draft.stage,
      spendCap
    }

    if (await run({ action: 'save', project }, draft.id ? `Saved ${project.name}.` : `Added ${project.name}.`))
      setDraft(null)
  }

  async function remove(project: SuiteProject) {
    setConfirmDeleteId(null)
    await run({ action: 'delete', id: project.id }, `Removed ${project.name}.`)
  }

  async function saveSpendEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingSpend) return
    const amount = Number(editingSpend.amount)

    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Spend amount must be above zero.')

      return
    }

    const ok = await run(
      {
        action: 'spend_update',
        id: editingSpend.id,
        amountMinor: Math.round(amount * 100),
        note: editingSpend.note.trim() || null,
        spentOn: editingSpend.spentOn || null
      },
      'Updated spend entry.'
    )

    if (ok) setEditingSpend(null)
  }

  async function removeSpend(spendId: string) {
    setConfirmDeleteSpendId(null)
    await run({ action: 'spend_delete', id: spendId }, 'Removed spend entry.')
  }

  async function startStep(project: SuiteProject, step: SuiteStep) {
    setBusy(true)
    setStarted(null)

    try {
      const data = await call<{ run?: { id?: string; title?: string } }>({
        action: 'step',
        projectId: project.id,
        step
      })

      const missionId = typeof data?.run?.id === 'string' ? data.run.id : null

      if (missionId) {
        const nextMap = {
          ...linkedMissions,
          [project.id]: { missionId, step, title: data.run?.title }
        }

        setLinkedMissions(nextMap)

        try {
          window.localStorage.setItem(SUITE_MISSIONS_KEY, JSON.stringify(nextMap))
        } catch {
          /* ignore storage write errors */
        }
      }

      setStarted({
        message: `Hermes is drafting the ${STEP_LABELS[step].title.toLowerCase()} plan for ${project.name}.`,
        missionId
      })
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hermes could not start.')
    } finally {
      setBusy(false)
    }
  }

  function openHub() {
    onNavigate('console')
    openConsole({ tab: 'hub' })
  }

  function openMission(missionId: string) {
    selectMission(missionId)
    onNavigate('tasks')
    window.setTimeout(() => window.dispatchEvent(new Event('mc-open-missions-tab')), 40)
  }

  return (
    <section className='mc-ops-view mc-suite' aria-label='Digital Product Suite'>
      <header className='mc-ops-header'>
        <div>
          <span className='mc-ops-eyebrow'>Build, find buyers, launch</span>
          <h1 className='mc-ops-title'>Product Suite.</h1>
        </div>
        <div className='mc-ops-header-actions'>
          <button type='button' className='mc-ops-ghost-btn' disabled={loading || busy} onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden='true' />
            Refresh
          </button>
          {available && (
            <button type='button' className='mc-ops-primary-btn' onClick={() => setDraft({ ...emptyDraft })}>
              <Plus size={16} aria-hidden='true' />
              New product
            </button>
          )}
        </div>
      </header>

      <p className='mc-suite-rule'>
        <ShieldCheck size={15} aria-hidden='true' /> Each step only drafts. Anything that would send, post, publish or
        spend waits in Approvals for you first.
      </p>

      {error && (
        <div className='mc-ops-banner mc-ops-banner-err' role='alert'>
          <span>{error}</span>
          <button type='button' onClick={() => setError('')} aria-label='Dismiss error'>
            <X size={14} aria-hidden='true' />
          </button>
        </div>
      )}
      {notice && (
        <div className='mc-ops-banner mc-ops-banner-ok' role='status'>
          <span>{notice}</span>
          <button type='button' onClick={() => setNotice('')} aria-label='Dismiss notice'>
            <X size={14} aria-hidden='true' />
          </button>
        </div>
      )}
      {started && (
        <div className='mc-ops-banner mc-ops-banner-ok' role='status'>
          <span>{started.message}</span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            {started.missionId && (
              <button
                type='button'
                className='mc-suite-link'
                onClick={() => openMission(started.missionId as string)}
              >
                Open mission
              </button>
            )}
            <button type='button' className='mc-suite-link' onClick={openHub}>
              Follow it in Ask Hermes
            </button>
            <button type='button' onClick={() => setStarted(null)} aria-label='Dismiss'>
              <X size={14} aria-hidden='true' />
            </button>
          </div>
        </div>
      )}
      {!available && !loading && (
        <div className='mc-ops-banner mc-ops-banner-err' role='status'>
          <span>The Product Suite is not set up in the database yet.</span>
        </div>
      )}

      {draft && (
        <form className='mc-ops-card mc-suite-form' onSubmit={event => void save(event)}>
          <h3>{draft.id ? `Edit ${draft.name}` : 'New product'}</h3>
          <div className='mc-suite-fields'>
            <label>
              Name
              <input
                value={draft.name}
                maxLength={80}
                required
                onChange={event => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
            <label>
              Stage
              <select
                value={draft.stage}
                onChange={event => setDraft({ ...draft, stage: event.target.value as SuiteStage })}
              >
                {SUITE_STAGES.map(stage => (
                  <option key={stage} value={stage}>
                    {STAGE_LABELS[stage]}
                  </option>
                ))}
              </select>
            </label>
            <label className='mc-suite-wide'>
              What it is
              <textarea
                value={draft.offer}
                maxLength={600}
                rows={3}
                required
                onChange={event => setDraft({ ...draft, offer: event.target.value })}
              />
            </label>
            <label className='mc-suite-wide'>
              Who it is for
              <input
                value={draft.audience}
                maxLength={300}
                onChange={event => setDraft({ ...draft, audience: event.target.value })}
              />
            </label>
            <label>
              Price
              <input
                value={draft.price}
                inputMode='decimal'
                onChange={event => setDraft({ ...draft, price: event.target.value })}
              />
            </label>
            <label>
              Currency
              <select
                value={draft.currency}
                onChange={event => setDraft({ ...draft, currency: event.target.value as SuiteCurrency })}
              >
                <option value='PHP'>Pesos</option>
                <option value='USD'>US dollars</option>
              </select>
            </label>
            <label>
              Spend cap
              <input
                value={draft.spendCap}
                inputMode='decimal'
                onChange={event => setDraft({ ...draft, spendCap: event.target.value })}
              />
            </label>
          </div>
          <div className='mc-suite-actions'>
            <button type='submit' className='mc-ops-primary-btn' disabled={busy}>
              Save
            </button>
            <button type='button' className='mc-ops-ghost-btn' onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {projects.length === 0 && !draft && (
        <section className='mc-ops-card'>
          <p className='mc-ops-empty'>
            {loading ? 'Loading products…' : 'No products yet. Add one to plan the build, the buyers and the launch.'}
          </p>
        </section>
      )}

      <div className='mc-suite-grid'>
        {projects.map(project => {
          const left = remainingMinor(project)
          const used = project.spendCapMinor ? Math.min(100, (project.spentMinor / project.spendCapMinor) * 100) : 0
          const block = stepBlock(project)

          return (
            <article key={project.id} className='mc-ops-card mc-suite-card'>
              <header>
                <div>
                  <h3>{project.name}</h3>
                  <span className='mc-suite-stage' data-stage={project.stage}>
                    {STAGE_LABELS[project.stage]}
                  </span>
                </div>
                <div className='mc-suite-row-actions'>
                  {confirmDeleteId === project.id ? (
                    <>
                      <button
                        type='button'
                        className='mc-ops-primary-btn mc-ops-btn-sm'
                        disabled={busy}
                        onClick={() => void remove(project)}
                      >
                        Confirm
                      </button>
                      <button
                        type='button'
                        className='mc-ops-ghost-btn mc-ops-btn-sm'
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type='button'
                        className='mc-ops-ghost-btn mc-ops-btn-sm'
                        aria-label={`Edit ${project.name}`}
                        onClick={() => setDraft(toDraft(project))}
                      >
                        <Pencil size={14} aria-hidden='true' />
                      </button>
                      <button
                        type='button'
                        className='mc-ops-ghost-btn mc-ops-btn-sm'
                        aria-label={`Remove ${project.name}`}
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(project.id)}
                      >
                        <Trash2 size={14} aria-hidden='true' />
                      </button>
                    </>
                  )}
                </div>
              </header>
              <p className='mc-suite-offer'>{project.offer}</p>
              {project.audience && (
                <p className='mc-suite-meta'>
                  <Megaphone size={13} aria-hidden='true' /> {project.audience}
                </p>
              )}
              <p className='mc-suite-meta'>
                Price: {project.priceMinor ? formatMoney(project.priceMinor, project.currency) : 'not set'}
              </p>

              <div className='mc-suite-budget'>
                <div className='mc-suite-budget-line'>
                  <span>
                    Spent {formatMoney(project.spentMinor, project.currency)} of{' '}
                    {formatMoney(project.spendCapMinor, project.currency)}
                  </span>
                  <span>{formatMoney(left, project.currency)} left</span>
                </div>
                <div
                  className='mc-suite-bar'
                  role='progressbar'
                  aria-label='Spend against cap'
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(used)}
                >
                  <span style={{ width: `${used}%` }} data-full={used >= 100 ? 'true' : undefined} />
                </div>
                {project.spend.length > 0 && (() => {
                  const expanded = Boolean(expandedSpendIds[project.id])
                  const visibleSpend = expanded ? project.spend : project.spend.slice(0, 3)

                  return (
                    <>
                      <ul className='mc-suite-spend-list'>
                        {visibleSpend.map(item => (
                          <li key={item.id} className='mc-suite-spend-item'>
                            {editingSpend?.id === item.id ? (
                              <form className='mc-suite-spend-edit' onSubmit={event => void saveSpendEdit(event)}>
                                <input
                                  value={editingSpend.amount}
                                  inputMode='decimal'
                                  aria-label='Spend amount'
                                  onChange={e => setEditingSpend({ ...editingSpend, amount: e.target.value })}
                                />
                                <input
                                  type='date'
                                  value={editingSpend.spentOn}
                                  aria-label='Spend date'
                                  onChange={e => setEditingSpend({ ...editingSpend, spentOn: e.target.value })}
                                />
                                <input
                                  value={editingSpend.note}
                                  maxLength={120}
                                  placeholder='Note'
                                  aria-label='Spend note'
                                  onChange={e => setEditingSpend({ ...editingSpend, note: e.target.value })}
                                />
                                <button type='submit' className='mc-ops-primary-btn mc-ops-btn-sm' disabled={busy}>
                                  Save
                                </button>
                                <button
                                  type='button'
                                  className='mc-ops-ghost-btn mc-ops-btn-sm'
                                  disabled={busy}
                                  onClick={() => setEditingSpend(null)}
                                >
                                  Cancel
                                </button>
                              </form>
                            ) : (
                              <>
                                <span>
                                  {item.spentOn} · {formatMoney(item.amountMinor, project.currency)}
                                  {item.note ? ` · ${item.note}` : ''}
                                </span>
                                <span className='mc-suite-spend-actions'>
                                  {confirmDeleteSpendId === item.id ? (
                                    <>
                                      <button
                                        type='button'
                                        className='mc-ops-primary-btn mc-ops-btn-sm'
                                        disabled={busy}
                                        onClick={() => void removeSpend(item.id)}
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type='button'
                                        className='mc-ops-ghost-btn mc-ops-btn-sm'
                                        disabled={busy}
                                        onClick={() => setConfirmDeleteSpendId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type='button'
                                        className='mc-suite-spend-btn'
                                        aria-label='Edit spend entry'
                                        disabled={busy}
                                        onClick={() =>
                                          setEditingSpend({
                                            id: item.id,
                                            projectId: project.id,
                                            amount: String(item.amountMinor / 100),
                                            note: item.note ?? '',
                                            spentOn: item.spentOn
                                          })
                                        }
                                      >
                                        <Pencil size={12} aria-hidden='true' />
                                      </button>
                                      <button
                                        type='button'
                                        className='mc-suite-spend-btn'
                                        aria-label='Remove spend entry'
                                        disabled={busy}
                                        onClick={() => setConfirmDeleteSpendId(item.id)}
                                      >
                                        <Trash2 size={12} aria-hidden='true' />
                                      </button>
                                    </>
                                  )}
                                </span>
                              </>
                            )}
                          </li>
                        ))}
                      </ul>
                      {project.spend.length > 3 && (
                        <button
                          type='button'
                          className='mc-suite-link'
                          style={{ justifySelf: 'start', fontSize: '0.75rem' }}
                          onClick={() =>
                            setExpandedSpendIds(prev => ({ ...prev, [project.id]: !prev[project.id] }))
                          }
                        >
                          {expanded ? 'Show fewer' : `Show all (${project.spend.length})`}
                        </button>
                      )}
                    </>
                  )
                })()}
                <SpendForm
                  project={project}
                  busy={busy}
                  onLog={(amount, note) =>
                    run(
                      { action: 'spend', projectId: project.id, amount, note: note || null },
                      `Logged spend on ${project.name}.`
                    )
                  }
                />
              </div>

              <div className='mc-suite-steps'>
                {SUITE_STEPS.map(step => {
                  const Icon = stepIcons[step]

                  return (
                    <button
                      key={step}
                      type='button'
                      className='mc-ops-ghost-btn'
                      disabled={busy || Boolean(block)}
                      title={block ?? STEP_LABELS[step].asks}
                      onClick={() => void startStep(project, step)}
                    >
                      <Icon size={15} aria-hidden='true' />
                      {STEP_LABELS[step].button}
                    </button>
                  )
                })}
              </div>
              {linkedMissions[project.id] && (
                <p className='mc-suite-meta'>
                  Latest draft ({STEP_LABELS[linkedMissions[project.id].step].title}):{' '}
                  <button
                    type='button'
                    className='mc-suite-link'
                    onClick={() => openMission(linkedMissions[project.id].missionId)}
                  >
                    Open mission
                  </button>
                </p>
              )}
              {block && <p className='mc-suite-warn'>{block}</p>}
            </article>
          )
        })}
      </div>
    </section>
  )
}
