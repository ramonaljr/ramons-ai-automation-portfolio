'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react'

import {
  buildPolicyMatrix,
  emptyGovernance,
  groupViolations,
  reviewLabel,
  violationLabels,
  type Governance,
  type PendingReview
} from '@/lib/mission-control/governance'
import { toolLabel } from '@/lib/mission-control/capabilities'
import { formatStamp } from '@/lib/mission-control/time'
import {
  buildCapitalRows,
  formatTokens,
  summarizeCapital,
  type TokenCapital
} from '@/lib/mission-control/token-capital'
import { getSupabase } from '@/lib/supabase'

import { emitMcToast, McConfirmDialog } from './tokari-ui'

type PendingKillSwitch = {
  scope: 'kind' | 'department'
  value: string
  paused: boolean
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  if (!token) throw new Error('Sign in to access governance and token capital.')

  const response = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {})
    }
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error((data as { error?: string }).error || 'Request failed.')
  }

  return data as T
}

export function GovernancePanel({ onChanged }: { onChanged?: () => void }) {
  const [governance, setGovernance] = useState<Governance | null>(null)
  const [capital, setCapital] = useState<TokenCapital | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [thresholdDraft, setThresholdDraft] = useState('3')
  const [confirmSwitch, setConfirmSwitch] = useState<PendingKillSwitch | null>(null)
  const [reviewingId, setReviewingId] = useState<string | null>(null)
  const [reviewNote, setReviewNote] = useState('')
  const [nowMs, setNowMs] = useState(() => Date.now())
  const loadSeqRef = useRef(0)

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    const seq = ++loadSeqRef.current

    try {
      const [govRaw, capRaw] = await Promise.all([
        fetchJson<Partial<Governance>>('/api/mission-control/governance', { signal }),
        fetchJson<Partial<TokenCapital>>('/api/mission-control/agents/capital?days=14', { signal })
      ])

      if (signal?.aborted || seq !== loadSeqRef.current) return
      setError('')

      const defaults = emptyGovernance()

      const nextGov: Governance = {
        ...defaults,
        ...govRaw,
        available: govRaw?.available === true,
        autoPauseThreshold:
          typeof govRaw?.autoPauseThreshold === 'number' && Number.isFinite(govRaw.autoPauseThreshold)
            ? govRaw.autoPauseThreshold
            : defaults.autoPauseThreshold,
        violations: Array.isArray(govRaw?.violations) ? govRaw.violations : [],
        tools: Array.isArray(govRaw?.tools) ? govRaw.tools : defaults.tools,
        agents: Array.isArray(govRaw?.agents) ? govRaw.agents : [],
        pendingReviews: Array.isArray(govRaw?.pendingReviews) ? govRaw.pendingReviews : [],
        killSwitches: Array.isArray(govRaw?.killSwitches) ? govRaw.killSwitches : [],
        kinds: Array.isArray(govRaw?.kinds) ? govRaw.kinds : defaults.kinds,
        departments: Array.isArray(govRaw?.departments) ? govRaw.departments : []
      }

      const nextCap: TokenCapital = {
        available: capRaw?.available === true,
        day: typeof capRaw?.day === 'string' ? capRaw.day : null,
        ownerCeiling: {
          dailyTokenBudget: capRaw?.ownerCeiling?.dailyTokenBudget ?? null,
          dailyCostBudgetUsd: capRaw?.ownerCeiling?.dailyCostBudgetUsd ?? null
        },
        agents: Array.isArray(capRaw?.agents) ? capRaw.agents : []
      }

      setGovernance(nextGov)
      setCapital(nextCap)
      setThresholdDraft(String(nextGov.autoPauseThreshold))
      setNowMs(Date.now())
    } catch (cause) {
      if (signal?.aborted || seq !== loadSeqRef.current) return
      setError(cause instanceof Error ? cause.message : 'Governance and capital data are unavailable.')
    } finally {
      if (!signal?.aborted && seq === loadSeqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadAll(controller.signal)
    })

    return () => controller.abort()
  }, [loadAll])

  const policyRows = useMemo(() => (governance ? buildPolicyMatrix(governance) : []), [governance])
  const violationGroups = useMemo(() => (governance ? groupViolations(governance.violations) : []), [governance])
  const capitalRows = useMemo(() => (capital ? buildCapitalRows(capital) : []), [capital])
  const capitalSummary = useMemo(() => (capital ? summarizeCapital(capital) : null), [capital])

  const engagedSet = useMemo(() => {
    const set = new Set<string>()

    for (const item of governance?.killSwitches ?? []) {
      set.add(`${item.scope}:${item.value}`)
    }

    return set
  }, [governance])

  async function saveThreshold(event: FormEvent) {
    event.preventDefault()
    if (busyKey) return
    const threshold = Number(thresholdDraft)

    if (!Number.isInteger(threshold) || threshold < 1 || threshold > 50) {
      setError('Threshold must be a whole number from 1 to 50.')

      return
    }

    setBusyKey('threshold')
    setError('')

    try {
      await fetchJson('/api/mission-control/governance', {
        method: 'POST',
        body: JSON.stringify({ action: 'set_threshold', threshold })
      })
      emitMcToast(`Auto-pause threshold saved (${threshold}/24h).`, 'ok')
      await loadAll()
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not update threshold.'

      setError(msg)
      emitMcToast(msg, 'bad')
    } finally {
      setBusyKey(null)
    }
  }

  async function applyKillSwitch(target: PendingKillSwitch) {
    if (busyKey) return
    setBusyKey(`kill:${target.scope}:${target.value}`)
    setError('')

    try {
      await fetchJson('/api/mission-control/governance/kill-switch', {
        method: 'POST',
        body: JSON.stringify({
          action: 'kill_switch',
          scope: target.scope,
          value: target.value,
          paused: target.paused
        })
      })
      setConfirmSwitch(null)
      emitMcToast(
        `${target.paused ? 'Paused' : 'Resumed'} all ${target.scope} agents: ${target.value}.`,
        target.paused ? 'warn' : 'ok'
      )
      await loadAll()
      onChanged?.()
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Kill switch failed.'

      setError(msg)
      emitMcToast(msg, 'bad')
    } finally {
      setBusyKey(null)
    }
  }

  async function submitReview(review: PendingReview) {
    if (busyKey) return
    setBusyKey(`review:${review.id}`)
    setError('')

    try {
      await fetchJson('/api/mission-control/agents/review', {
        method: 'POST',
        body: JSON.stringify({
          agentId: review.id,
          ...(reviewNote.trim() ? { note: reviewNote.trim() } : {})
        })
      })
      setReviewingId(null)
      setReviewNote('')
      emitMcToast(`Signed off review for ${review.displayName}. Next review in 30 days.`, 'ok')
      await loadAll()
      onChanged?.()
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Could not record review.'

      setError(msg)
      emitMcToast(msg, 'bad')
    } finally {
      setBusyKey(null)
    }
  }

  if (loading) {
    return (
      <div className='mc-v2-card'>
        <p className='mc-v2-note'>Loading governance policy matrix and token capital…</p>
      </div>
    )
  }

  return (
    <div className='mc-v2-page' aria-label='Governance and token capital'>
      {error && (
        <div className='mc-setup-alert' role='alert' style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span>{error}</span>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadAll()}>
            <RefreshCw size={13} aria-hidden='true' /> Retry
          </button>
        </div>
      )}

      {/* Token Capital */}
      <article className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>Token capital</h2>
            <p className='mc-v2-note'>
              Daily token usage per agent against configured caps{capital?.day ? ` (${capital.day} UTC)` : ''}. USD reflects metered runs only.
            </p>
          </div>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadAll()}>
            <RefreshCw size={13} aria-hidden='true' /> Refresh
          </button>
        </div>

        {!capital?.available ? (
          <p className='mc-v2-note'>Token capital is not switched on yet. Apply the token capital database migration to track per-agent budgets.</p>
        ) : (
          <>
            {capitalSummary && (
              <div className='mc-v2-kpi-grid'>
                <div className='mc-v2-kpi'>
                  <span className='mc-v2-kpi-label'>Tokens today</span>
                  <strong className='mc-v2-kpi-value'>{formatTokens(capitalSummary.tokensToday)}</strong>
                  <span className='mc-v2-kpi-meta'>{capitalSummary.meteredRuns} metered runs</span>
                </div>
                <div className='mc-v2-kpi'>
                  <span className='mc-v2-kpi-label'>Budgeted agents</span>
                  <strong className='mc-v2-kpi-value'>
                    {capitalSummary.budgeted}/{capital.agents.length}
                  </strong>
                  <span className='mc-v2-kpi-meta'>Sum: {formatTokens(capitalSummary.budgetSum)} tok/day</span>
                </div>
                <div className='mc-v2-kpi'>
                  <span className='mc-v2-kpi-label'>Held agents</span>
                  <strong className='mc-v2-kpi-value'>{capitalSummary.held}</strong>
                  <span className='mc-v2-kpi-meta'>Budget or usage holds</span>
                </div>
                <div className='mc-v2-kpi'>
                  <span className='mc-v2-kpi-label'>Owner ceiling</span>
                  <strong className='mc-v2-kpi-value'>
                    {capital.ownerCeiling.dailyTokenBudget
                      ? formatTokens(capital.ownerCeiling.dailyTokenBudget)
                      : 'No cap'}
                  </strong>
                  <span className='mc-v2-kpi-meta'>
                    {capitalSummary.overCeiling ? 'Agent budgets exceed ceiling' : 'Within ceiling'}
                  </span>
                </div>
              </div>
            )}

            {capitalSummary?.overCeiling && (
              <p className='mc-setup-alert' role='status'>
                Warning: per-agent daily budgets sum to {formatTokens(capitalSummary.budgetSum)}, above the owner ceiling.
              </p>
            )}

            {capitalRows.length === 0 ? (
              <p className='mc-v2-note'>No agents reported token usage yet.</p>
            ) : (
              <div className='mc-v2-table-wrap'>
                <table className='mc-v2-table'>
                  <thead>
                    <tr>
                      <th scope='col'>Agent</th>
                      <th scope='col'>Used / Budget</th>
                      <th scope='col'>Utilization</th>
                      <th scope='col'>Cost (USD)</th>
                      <th scope='col'>Projected / mo</th>
                      <th scope='col'>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {capitalRows.map(row => (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.name}</strong>
                          <div style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>{row.department}</div>
                        </td>
                        <td className='mc-setup-mono'>
                          {formatTokens(row.used)} / {row.budget ? formatTokens(row.budget) : 'No cap'}
                        </td>
                        <td style={{ minWidth: 140 }}>
                          {row.percent !== null ? (
                            <div className='mc-setup-meter-wrap'>
                              <div className='mc-setup-meter-track'>
                                <div
                                  className='mc-setup-meter-fill'
                                  data-tone={row.tone}
                                  style={{ width: `${row.percent}%` }}
                                />
                              </div>
                              <span className='mc-setup-mono'>{row.percent}%</span>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>No budget set</span>
                          )}
                        </td>
                        <td className='mc-setup-mono'>
                          {row.costUsd !== null ? `$${row.costUsd.toFixed(4)}` : 'n/a (subscription)'}
                        </td>
                        <td className='mc-setup-mono'>{formatTokens(row.projectedMonth)}</td>
                        <td>
                          <span
                            className='mc-v2-pill'
                            data-tone={row.hold ? 'bad' : row.tone === 'accent' ? 'wait' : row.budget ? 'good' : undefined}
                          >
                            {row.label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </article>

      {/* Governance: Kill switches, threshold, violations, reviews, policy matrix */}
      {!governance?.available ? (
        <article className='mc-v2-card'>
          <h2>Governance controls</h2>
          <p className='mc-v2-note'>Governance is not switched on yet. Apply the governance database migration to enable kill switches, auto-pause thresholds, violation feeds, and review sign-offs.</p>
        </article>
      ) : (
        <>
          <article className='mc-v2-card'>
            <div className='mc-v2-card-head'>
              <div>
                <h2>Emergency kill switches</h2>
                <p className='mc-v2-note'>Pause or resume every agent matching a kind or department with one confirmed action.</p>
              </div>
              {governance.killSwitches.length > 0 && (
                <span className='mc-v2-pill' data-tone='bad'>
                  {governance.killSwitches.length} engaged
                </span>
              )}
            </div>

            <div className='mc-setup-kill-grid'>
              <div>
                <h3 style={{ fontSize: '0.82rem', color: 'var(--mc-muted)', marginBottom: 8 }}>By agent kind</h3>
                <div className='mc-setup-chips'>
                  {governance.kinds.map(kind => {
                    const engaged = engagedSet.has(`kind:${kind}`)

                    return (
                      <button
                        key={kind}
                        type='button'
                        className={`mc-v2-btn is-sm${engaged ? ' is-primary' : ' is-danger'}`}
                        disabled={Boolean(busyKey)}
                        onClick={() => setConfirmSwitch({ scope: 'kind', value: kind, paused: !engaged })}
                      >
                        <ShieldAlert size={13} aria-hidden='true' />
                        {engaged ? `Resume ${kind}` : `Pause ${kind}`}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <h3 style={{ fontSize: '0.82rem', color: 'var(--mc-muted)', marginBottom: 8 }}>By department</h3>
                <div className='mc-setup-chips'>
                  {governance.departments.length === 0 ? (
                    <span className='mc-v2-note'>No departments registered.</span>
                  ) : (
                    governance.departments.map(dept => {
                      const engaged = engagedSet.has(`department:${dept}`)

                      return (
                        <button
                          key={dept}
                          type='button'
                          className={`mc-v2-btn is-sm${engaged ? ' is-primary' : ' is-danger'}`}
                          disabled={Boolean(busyKey)}
                          onClick={() => setConfirmSwitch({ scope: 'department', value: dept, paused: !engaged })}
                        >
                          {engaged ? `Resume ${dept}` : `Pause ${dept}`}
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            </div>
          </article>

          <div className='mc-v2-grid-2'>
            <article className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <h2>Violation feed &amp; auto-pause</h2>
                  <p className='mc-v2-note'>Last 7 days of policy refusals, failed checks, fallbacks, and budget holds.</p>
                </div>
                <span className='mc-v2-pill' data-tone={governance.violations.length > 0 ? 'wait' : 'good'}>
                  {governance.violations.length} events
                </span>
              </div>

              <form className='mc-setup-toolbar' onSubmit={event => void saveThreshold(event)}>
                <label className='mc-setup-field' style={{ display: 'inline-flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <span>Auto-pause after</span>
                  <input
                    className='mc-setup-input'
                    style={{ width: 72 }}
                    type='number'
                    min={1}
                    max={50}
                    value={thresholdDraft}
                    onChange={event => setThresholdDraft(event.target.value)}
                  />
                  <span>violations / 24h</span>
                </label>
                <button type='submit' className='mc-v2-btn is-sm is-primary' disabled={Boolean(busyKey)}>
                  {busyKey === 'threshold' ? 'Saving…' : 'Save'}
                </button>
              </form>

              {violationGroups.length > 0 && (
                <div className='mc-setup-chips'>
                  {violationGroups.map(group => (
                    <span key={group.agentSlug} className='mc-v2-pill' data-tone='wait'>
                      {group.agentName}: {group.count}
                    </span>
                  ))}
                </div>
              )}

              {governance.violations.length === 0 ? (
                <p className='mc-v2-note'>No violations recorded in the last 7 days.</p>
              ) : (
                <div className='mc-setup-list' style={{ maxHeight: 300 }}>
                  {governance.violations.slice(0, 20).map((item, idx) => (
                    <div key={`${item.agentId}-${item.at}-${idx}`} className='mc-setup-row'>
                      <div className='mc-setup-row-top'>
                        <strong className='mc-setup-row-title'>{item.agentName}</strong>
                        <span className='mc-v2-pill' data-tone={item.kind === 'budget_breach' ? 'bad' : 'wait'}>
                          {violationLabels[item.kind]}
                        </span>
                      </div>
                      <p className='mc-v2-note'>{item.detail}</p>
                      <span className='mc-setup-row-meta'>{formatStamp(item.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </article>

            <article className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <h2>Pending reviews</h2>
                  <p className='mc-v2-note'>Signing off pushes the next owner review 30 days out without changing status.</p>
                </div>
                <span className='mc-v2-pill'>{governance.pendingReviews.length}</span>
              </div>

              {governance.pendingReviews.length === 0 ? (
                <p className='mc-v2-note'>All agents are up to date on owner reviews.</p>
              ) : (
                <div className='mc-setup-list' style={{ maxHeight: 340 }}>
                  {governance.pendingReviews.map(review => {
                    const label = reviewLabel(review, nowMs)
                    const isOpen = reviewingId === review.id

                    return (
                      <div key={review.id} className='mc-setup-row'>
                        <div className='mc-setup-row-top'>
                          <div>
                            <strong className='mc-setup-row-title'>{review.displayName}</strong>
                            <div className='mc-setup-row-meta'>{review.department}</div>
                          </div>
                          <span className='mc-v2-pill' data-tone={label.overdue ? 'bad' : 'wait'}>
                            {label.text}
                          </span>
                        </div>
                        {isOpen ? (
                          <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
                            <input
                              className='mc-setup-input'
                              maxLength={500}
                              placeholder='Optional review note…'
                              value={reviewNote}
                              onChange={event => setReviewNote(event.target.value)}
                            />
                            <div className='mc-setup-toolbar'>
                              <button
                                type='button'
                                className='mc-v2-btn is-sm is-primary'
                                disabled={Boolean(busyKey)}
                                onClick={() => void submitReview(review)}
                              >
                                <CheckCircle2 size={13} aria-hidden='true' />
                                {busyKey === `review:${review.id}` ? 'Signing off…' : 'Confirm sign-off'}
                              </button>
                              <button
                                type='button'
                                className='mc-v2-btn is-sm'
                                onClick={() => {
                                  setReviewingId(null)
                                  setReviewNote('')
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className='mc-setup-toolbar' style={{ marginTop: 6 }}>
                            <button
                              type='button'
                              className='mc-v2-btn is-sm'
                              disabled={Boolean(busyKey)}
                              onClick={() => {
                                setReviewingId(review.id)
                                setReviewNote('')
                              }}
                            >
                              Sign off review
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </article>
          </div>

          <article className='mc-v2-card'>
            <div className='mc-v2-card-head'>
              <h2>Tool policy matrix</h2>
              <span className='mc-v2-pill'>
                {policyRows.length} agents · {governance.tools.length} tools
              </span>
            </div>
            <div className='mc-v2-table-wrap'>
              <table className='mc-v2-table'>
                <thead>
                  <tr>
                    <th scope='col'>Agent</th>
                    <th scope='col'>Policy</th>
                    <th scope='col'>Allowed</th>
                    {governance.tools.map(tool => (
                      <th key={tool} scope='col' style={{ fontSize: '0.68rem', textAlign: 'center' }}>
                        {toolLabel(tool)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {policyRows.map(row => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.name}</strong>
                      </td>
                      <td>{row.policyLabel}</td>
                      <td className='mc-setup-mono'>
                        {row.allowedCount}/{governance.tools.length}
                      </td>
                      {row.cells.map(cell => (
                        <td
                          key={cell.tool}
                          style={{
                            textAlign: 'center',
                            color: cell.cell === 'allowed' ? 'var(--mc-ok)' : 'var(--mc-muted)'
                          }}
                        >
                          {cell.cell === 'allowed' ? '✓' : '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}

      <McConfirmDialog
        open={Boolean(confirmSwitch)}
        title={
          confirmSwitch
            ? `${confirmSwitch.paused ? 'Pause' : 'Resume'} ${confirmSwitch.scope}: ${confirmSwitch.value}?`
            : 'Confirm kill switch'
        }
        description={
          confirmSwitch?.paused
            ? `This pauses every active agent matching ${confirmSwitch.scope} "${confirmSwitch.value}" immediately and writes an audit entry per agent.`
            : `This resumes agents previously paused by the "${confirmSwitch?.value}" kill switch.`
        }
        confirmLabel={confirmSwitch?.paused ? 'Pause agents' : 'Resume agents'}
        tone={confirmSwitch?.paused ? 'danger' : 'primary'}
        busy={Boolean(busyKey)}
        onConfirm={() => {
          if (confirmSwitch) void applyKillSwitch(confirmSwitch)
        }}
        onClose={() => setConfirmSwitch(null)}
      />
    </div>
  )
}
