'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import { AlertTriangle, Calendar, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'

import {
  COVER_LABELS,
  DEFAULT_USD_RATE,
  SUB_CADENCES,
  SUB_COVERS,
  SUB_CURRENCIES,
  formatMoney,
  monthlyPesoMinor,
  summarize,
  type SubCadence,
  type SubCover,
  type SubCurrency,
  type Subscription
} from '@/lib/mission-control/subscriptions'
import { getSupabase } from '@/lib/supabase'

import { emitMcToast, McConfirmDialog, McModal, McToggleSwitch } from './tokari-ui'

type SubscriptionsResponse = {
  items: Subscription[]
  usdRate: number
  rateSet: boolean
  liveRate: number | null
  liveRateDay: string | null
  available: boolean
  error?: string
}

type FormState = {
  id?: string
  name: string
  amount: string
  currency: SubCurrency
  cadence: SubCadence
  covers: SubCover[]
  renewsOn: string
  note: string
  active: boolean
}

const EMPTY_FORM: FormState = {
  name: '',
  amount: '',
  currency: 'USD',
  cadence: 'monthly',
  covers: ['ai_assistant'],
  renewsOn: '',
  note: '',
  active: true
}

function toFormState(sub: Subscription): FormState {
  return {
    id: sub.id,
    name: sub.name,
    amount: (sub.amountMinor / 100).toFixed(sub.amountMinor % 100 === 0 ? 0 : 2),
    currency: sub.currency,
    cadence: sub.cadence,
    covers: sub.covers.length ? [...sub.covers] : ['other'],
    renewsOn: sub.renewsOn ?? '',
    note: sub.note ?? '',
    active: sub.active
  }
}

export function SubscriptionsPanel({ liveTick = 0 }: { liveTick?: number }) {
  const [items, setItems] = useState<Subscription[]>([])
  const [usdRate, setUsdRate] = useState<number>(DEFAULT_USD_RATE)
  const [rateDraft, setRateDraft] = useState<string>(String(DEFAULT_USD_RATE))
  const [rateSet, setRateSet] = useState(false)
  const [liveRate, setLiveRate] = useState<number | null>(null)
  const [liveRateDay, setLiveRateDay] = useState<string | null>(null)
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [savingRate, setSavingRate] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Subscription | null>(null)

  const seqRef = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)

  const loadSubscriptions = useCallback(async () => {
    controllerRef.current?.abort()
    const controller = new AbortController()

    controllerRef.current = controller
    const seq = ++seqRef.current

    setLoading(true)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) {
        if (seq === seqRef.current) {
          setItems([])
          setError('Sign in to view recurring subscriptions.')
        }

        return
      }

      const response = await fetch('/api/mission-control/subscriptions', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal
      })

      const data = (await response.json().catch(() => null)) as SubscriptionsResponse | null

      if (seq !== seqRef.current) return

      if (!response.ok || !data) {
        throw new Error(data?.error || 'Subscriptions are unavailable right now.')
      }

      setItems(Array.isArray(data.items) ? data.items : [])
      setUsdRate(typeof data.usdRate === 'number' && data.usdRate > 0 ? data.usdRate : DEFAULT_USD_RATE)
      setRateDraft(String(typeof data.usdRate === 'number' && data.usdRate > 0 ? data.usdRate : DEFAULT_USD_RATE))
      setRateSet(Boolean(data.rateSet))
      setLiveRate(typeof data.liveRate === 'number' ? data.liveRate : null)
      setLiveRateDay(typeof data.liveRateDay === 'string' ? data.liveRateDay : null)
      setAvailable(data.available !== false)
      setError('')
    } catch (cause) {
      if (controller.signal.aborted || seq !== seqRef.current) return
      setError(cause instanceof Error ? cause.message : 'Subscriptions are unavailable right now.')
    } finally {
      if (seq === seqRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads subscriptions on mount and liveTick changes
    void loadSubscriptions()

    return () => {
      controllerRef.current?.abort()
    }
  }, [loadSubscriptions, liveTick])

  const summary = useMemo(() => summarize(items, usdRate), [items, usdRate])

  const monthlyUsdEquivalent = useMemo(
    () => (usdRate > 0 ? Math.round(summary.monthlyPesoMinor / usdRate) : 0),
    [summary.monthlyPesoMinor, usdRate]
  )

  const sortedItems = useMemo(
    () =>
      [...items].sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1

        return monthlyPesoMinor(b, usdRate) - monthlyPesoMinor(a, usdRate)
      }),
    [items, usdRate]
  )

  const overlapCovers = useMemo(() => new Set(summary.overlaps.map(o => o.cover)), [summary.overlaps])

  async function postCommand(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      if (!token) return { ok: false, error: 'Sign in to update subscriptions.' }

      const response = await fetch('/api/mission-control/subscriptions', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(body)
      })

      const data = (await response.json().catch(() => null)) as { error?: string } | null

      if (!response.ok) {
        return { ok: false, error: data?.error || 'Could not save subscription change.' }
      }

      return { ok: true }
    } catch {
      return { ok: false, error: 'Subscription service did not answer.' }
    }
  }

  function openAdd() {
    setForm({ ...EMPTY_FORM, covers: ['ai_assistant'] })
    setFormError('')
    setModalOpen(true)
  }

  function openEdit(sub: Subscription) {
    setForm(toFormState(sub))
    setFormError('')
    setModalOpen(true)
  }

  function toggleCover(cover: SubCover) {
    setForm(current => {
      if (current.covers.includes(cover)) {
        if (current.covers.length === 1) return current

        return { ...current, covers: current.covers.filter(c => c !== cover) }
      }

      if (current.covers.length >= 4) return current

      return { ...current, covers: [...current.covers, cover] }
    })
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const name = form.name.trim()
    const amount = Number(form.amount)

    if (!name) {
      setFormError('Enter a tool or subscription name.')

      return
    }

    if (!Number.isFinite(amount) || amount < 0.01) {
      setFormError('Enter a valid amount of at least 0.01.')

      return
    }

    if (form.covers.length === 0) {
      setFormError('Choose at least one category.')

      return
    }

    setSaving(true)
    setFormError('')

    const res = await postCommand({
      action: 'save',
      item: {
        ...(form.id ? { id: form.id } : {}),
        name,
        amount: Math.round(amount * 100) / 100,
        currency: form.currency,
        cadence: form.cadence,
        covers: form.covers,
        renewsOn: form.renewsOn.trim() || null,
        note: form.note.trim() || null,
        active: form.active
      }
    })

    setSaving(false)

    if (!res.ok) {
      setFormError(res.error || 'Could not save subscription.')
      emitMcToast(res.error || 'Could not save subscription.', 'bad')

      return
    }

    setModalOpen(false)
    emitMcToast(form.id ? `Updated · ${name}` : `Added · ${name}`, 'ok')
    await loadSubscriptions()
  }

  async function handleToggleActive(sub: Subscription, nextActive: boolean) {
    setTogglingId(sub.id)

    const res = await postCommand({
      action: 'save',
      item: {
        id: sub.id,
        name: sub.name,
        amount: sub.amountMinor / 100,
        currency: sub.currency,
        cadence: sub.cadence,
        covers: sub.covers,
        renewsOn: sub.renewsOn,
        note: sub.note,
        active: nextActive
      }
    })

    setTogglingId(null)

    if (!res.ok) {
      emitMcToast(res.error || 'Could not update subscription status.', 'bad')

      return
    }

    emitMcToast(nextActive ? `Resumed · ${sub.name}` : `Paused · ${sub.name}`, 'ok')
    await loadSubscriptions()
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return
    setSaving(true)
    const target = deleteTarget
    const res = await postCommand({ action: 'delete', id: target.id })

    setSaving(false)
    setDeleteTarget(null)

    if (!res.ok) {
      emitMcToast(res.error || 'Could not delete subscription.', 'bad')

      return
    }

    emitMcToast(`Removed · ${target.name}`, 'warn')
    await loadSubscriptions()
  }

  async function handleSaveRate(event: FormEvent) {
    event.preventDefault()
    const nextRate = Number(rateDraft)

    if (!Number.isFinite(nextRate) || nextRate < 1 || nextRate > 1000) {
      emitMcToast('Enter a USD/PHP rate between 1 and 1,000.', 'warn')

      return
    }

    setSavingRate(true)
    const res = await postCommand({ action: 'rate', usdRate: Math.round(nextRate * 100) / 100 })

    setSavingRate(false)

    if (!res.ok) {
      emitMcToast(res.error || 'Could not save FX rate.', 'bad')

      return
    }

    emitMcToast(`Saved FX rate · ₱${nextRate.toFixed(2)} / USD`, 'ok')
    await loadSubscriptions()
  }

  return (
    <div className='mc-ts-subs-stack'>
      {error && (
        <div className='mc-ts-banner is-warn' role='status'>
          <span>{error}</span>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void loadSubscriptions()}>
            Retry
          </button>
        </div>
      )}

      {!available && !loading && (
        <div className='mc-ts-banner is-warn' role='status'>
          <span>Subscriptions storage is not applied yet in this database. Totals will populate once migrated.</span>
        </div>
      )}

      <div className='mc-v2-kpi-grid'>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Monthly burn (PHP)</span>
          <strong className='mc-v2-kpi-value'>{formatMoney(summary.monthlyPesoMinor, 'PHP')}</strong>
          <span className='mc-v2-kpi-meta'>
            ≈ {formatMoney(monthlyUsdEquivalent, 'USD')}/mo at ₱{usdRate.toFixed(2)}
          </span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Annualized run rate</span>
          <strong className='mc-v2-kpi-value'>{formatMoney(summary.yearlyPesoMinor, 'PHP')}</strong>
          <span className='mc-v2-kpi-meta'>
            {summary.activeCount} active · {items.length - summary.activeCount} paused
          </span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Overlapping tools</span>
          <strong className='mc-v2-kpi-value'>{summary.overlaps.length}</strong>
          <span className='mc-v2-kpi-meta'>
            {summary.overlaps.length === 0
              ? 'No duplicate categories'
              : `${summary.overlaps.map(o => COVER_LABELS[o.cover]).slice(0, 2).join(', ')}`}
          </span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Renewals (30d)</span>
          <strong className='mc-v2-kpi-value'>{summary.renewingSoon.length}</strong>
          <span className='mc-v2-kpi-meta'>
            {summary.overdueRenewals.length > 0
              ? `${summary.overdueRenewals.length} overdue`
              : `${summary.missingRenewalCount} missing date`}
          </span>
        </div>
      </div>

      {summary.overlaps.length > 0 && (
        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Overlap warnings</h2>
              <p className='mc-v2-note'>Multiple active subscriptions cover the same category.</p>
            </div>
            <span className='mc-v2-pill' data-tone='wait'>
              <AlertTriangle size={13} aria-hidden='true' />
              {summary.overlaps.length} overlap{summary.overlaps.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className='mc-ts-overlap-grid'>
            {summary.overlaps.map(overlap => (
              <div key={overlap.cover} className='mc-ts-overlap-card'>
                <div className='mc-ts-meter-head'>
                  <strong>{COVER_LABELS[overlap.cover]}</strong>
                  <span className='mc-ts-mono'>{formatMoney(overlap.monthlyPesoMinor, 'PHP')}/mo</span>
                </div>
                <p className='mc-v2-note'>{overlap.names.join(' · ')}</p>
              </div>
            ))}
          </div>
        </article>
      )}

      {(summary.overdueRenewals.length > 0 || summary.renewingSoon.length > 0) && (
        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Upcoming &amp; overdue renewals</h2>
              <p className='mc-v2-note'>Tracked in Asia/Manila time.</p>
            </div>
          </div>

          <div className='mc-ts-renewal-row'>
            {summary.overdueRenewals.map(item => (
              <span key={`overdue:${item.name}:${item.renewsOn}`} className='mc-v2-pill' data-tone='bad'>
                <Calendar size={12} aria-hidden='true' />
                {item.name} · overdue {Math.abs(item.inDays)}d ({item.renewsOn})
              </span>
            ))}
            {summary.renewingSoon.map(item => (
              <span key={`soon:${item.name}:${item.renewsOn}`} className='mc-v2-pill' data-tone='wait'>
                <Calendar size={12} aria-hidden='true' />
                {item.name} · {item.inDays === 0 ? 'today' : `in ${item.inDays}d`} ({item.renewsOn})
              </span>
            ))}
          </div>
        </article>
      )}

      <article className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>Recurring tools &amp; spend</h2>
            <p className='mc-v2-note'>
              USD→PHP rate: ₱{usdRate.toFixed(2)} {rateSet ? '(saved owner rate)' : liveRate ? `(ECB ref ${liveRateDay || 'today'})` : '(default fallback)'}
            </p>
          </div>

          <div className='mc-ts-actions'>
            <form className='mc-ts-fx-form' onSubmit={e => void handleSaveRate(e)}>
              <label className='mc-v2-sr' htmlFor='mc-fx-rate-input'>
                USD to PHP rate
              </label>
              <input
                id='mc-fx-rate-input'
                type='number'
                min={1}
                max={1000}
                step='0.01'
                className='mc-ts-fx-input'
                value={rateDraft}
                onChange={event => setRateDraft(event.target.value)}
                aria-label='USD to PHP exchange rate'
              />
              <button type='submit' className='mc-v2-btn is-sm' disabled={savingRate || !available}>
                {savingRate ? 'Saving…' : 'Set FX'}
              </button>
            </form>

            <button type='button' className='mc-v2-btn is-sm' disabled={loading} onClick={() => void loadSubscriptions()}>
              <RefreshCw size={14} className={loading ? 'mc-v2-spin' : undefined} aria-hidden='true' />
              Refresh
            </button>

            <button type='button' className='mc-v2-btn is-primary is-sm' disabled={!available} onClick={openAdd}>
              <Plus size={14} aria-hidden='true' />
              Add tool
            </button>
          </div>
        </div>

        {loading && items.length === 0 ? (
          <p className='mc-v2-note'>Loading subscriptions…</p>
        ) : sortedItems.length === 0 ? (
          <div className='mc-v2-empty'>
            <strong>No recurring tools tracked yet</strong>
            <p className='mc-v2-note'>Add your AI plans, hosting, domains, and SaaS tools to monitor burn and overlaps.</p>
            {available && (
              <button type='button' className='mc-v2-btn is-primary is-sm' onClick={openAdd}>
                <Plus size={14} aria-hidden='true' />
                Add first tool
              </button>
            )}
          </div>
        ) : (
          <div className='mc-v2-table-wrap'>
            <table className='mc-v2-table'>
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>Billed</th>
                  <th>PHP / mo</th>
                  <th>Covers</th>
                  <th>Renews</th>
                  <th>Active</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.map(sub => {
                  const pesoMo = monthlyPesoMinor(sub, usdRate)
                  const hasOverlap = sub.active && sub.covers.some(c => overlapCovers.has(c))

                  return (
                    <tr key={sub.id} className={sub.active ? undefined : 'mc-ts-row-paused'}>
                      <td>
                        <div className='mc-ts-sub-name'>
                          <strong>{sub.name}</strong>
                          {sub.note && <small className='mc-v2-note'>{sub.note}</small>}
                        </div>
                      </td>
                      <td className='mc-ts-mono'>
                        {formatMoney(sub.amountMinor, sub.currency)}/{sub.cadence === 'yearly' ? 'yr' : 'mo'}
                      </td>
                      <td className='mc-ts-mono'>
                        {sub.active ? formatMoney(pesoMo, 'PHP') : '—'}
                      </td>
                      <td>
                        <div className='mc-ts-cover-chips'>
                          {sub.covers.map(cover => (
                            <span
                              key={cover}
                              className='mc-v2-pill'
                              data-tone={hasOverlap && overlapCovers.has(cover) ? 'wait' : undefined}
                            >
                              {COVER_LABELS[cover]}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className='mc-ts-mono'>{sub.renewsOn || '—'}</td>
                      <td>
                        <McToggleSwitch
                          checked={sub.active}
                          disabled={togglingId === sub.id || !available}
                          label={sub.active ? 'Active' : 'Paused'}
                          onChange={next => void handleToggleActive(sub, next)}
                        />
                      </td>
                      <td>
                        <div className='mc-ts-actions'>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm is-ghost'
                            aria-label={`Edit ${sub.name}`}
                            onClick={() => openEdit(sub)}
                          >
                            <Pencil size={13} aria-hidden='true' />
                          </button>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm is-ghost'
                            aria-label={`Delete ${sub.name}`}
                            onClick={() => setDeleteTarget(sub)}
                          >
                            <Trash2 size={13} aria-hidden='true' />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <McModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={form.id ? 'Edit subscription' : 'Add subscription'}
        eyebrow='Spend & Subscriptions'
      >
        <form className='mc-ts-form' onSubmit={event => void handleSubmit(event)}>
          <label className='mc-ts-field'>
            Tool name
            <input
              type='text'
              maxLength={80}
              value={form.name}
              onChange={event => setForm(c => ({ ...c, name: event.target.value }))}
              placeholder='e.g. Claude Pro, Vercel Pro, OpenAI API'
              required
            />
          </label>

          <div className='mc-ts-form-row'>
            <label className='mc-ts-field'>
              Amount
              <input
                type='number'
                min='0.01'
                max='10000000'
                step='0.01'
                value={form.amount}
                onChange={event => setForm(c => ({ ...c, amount: event.target.value }))}
                placeholder='20.00'
                required
              />
            </label>

            <label className='mc-ts-field'>
              Currency
              <select
                value={form.currency}
                onChange={event => setForm(c => ({ ...c, currency: event.target.value as SubCurrency }))}
              >
                {SUB_CURRENCIES.map(currency => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className='mc-ts-form-row'>
            <label className='mc-ts-field'>
              Billing cadence
              <select
                value={form.cadence}
                onChange={event => setForm(c => ({ ...c, cadence: event.target.value as SubCadence }))}
              >
                {SUB_CADENCES.map(cadence => (
                  <option key={cadence} value={cadence}>
                    {cadence === 'monthly' ? 'Monthly' : 'Yearly'}
                  </option>
                ))}
              </select>
            </label>

            <label className='mc-ts-field'>
              Next renewal date
              <input
                type='date'
                value={form.renewsOn}
                onChange={event => setForm(c => ({ ...c, renewsOn: event.target.value }))}
              />
            </label>
          </div>

          <div className='mc-ts-field'>
            <span>Categories (pick 1–4)</span>
            <div className='mc-ts-chips' role='group' aria-label='Subscription categories'>
              {SUB_COVERS.map(cover => {
                const selected = form.covers.includes(cover)

                return (
                  <button
                    key={cover}
                    type='button'
                    className='mc-ts-chip'
                    aria-pressed={selected}
                    onClick={() => toggleCover(cover)}
                  >
                    {COVER_LABELS[cover]}
                  </button>
                )
              })}
            </div>
          </div>

          <label className='mc-ts-field'>
            Note (optional)
            <input
              type='text'
              maxLength={200}
              value={form.note}
              onChange={event => setForm(c => ({ ...c, note: event.target.value }))}
              placeholder='Seat details, card used, or cancel reminder'
            />
          </label>

          <McToggleSwitch
            checked={form.active}
            label={form.active ? 'Active recurring spend' : 'Paused subscription'}
            description='Paused tools are excluded from monthly burn and overlap warnings.'
            onChange={next => setForm(c => ({ ...c, active: next }))}
          />

          {formError && (
            <p className='mc-ts-banner is-error' role='alert'>
              {formError}
            </p>
          )}

          <div className='mc-ts-modal-foot'>
            <button type='button' className='mc-v2-btn' disabled={saving} onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type='submit' className='mc-v2-btn is-primary' disabled={saving}>
              {saving ? 'Saving…' : form.id ? 'Save changes' : 'Add tool'}
            </button>
          </div>
        </form>
      </McModal>

      <McConfirmDialog
        open={Boolean(deleteTarget)}
        title='Delete subscription?'
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" from your recurring spend tracker? This cannot be undone.`
            : ''
        }
        confirmLabel={saving ? 'Removing…' : 'Delete'}
        tone='danger'
        busy={saving}
        onConfirm={handleDeleteConfirm}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  )
}
