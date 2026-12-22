'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { AlertTriangle, CalendarClock, Pencil, Plus, RefreshCw, Trash2, X } from 'lucide-react'

import {
  COVER_LABELS,
  DEFAULT_USD_RATE,
  SUB_COVERS,
  formatMoney,
  monthlyPesoMinor,
  summarize,
  type SubCadence,
  type SubCover,
  type SubCurrency,
  type Subscription,
  type SubscriptionSummary
} from '@/lib/mission-control/subscriptions'
import { getSupabase } from '@/lib/supabase'

import './subscriptions.css'

type Snapshot = {
  items: Subscription[]
  usdRate: number
  rateSet: boolean
  liveRate?: number | null
  liveRateDay?: string | null
  available: boolean
}

async function call<T>(body?: object): Promise<T> {
  const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

  const response = await fetch('/api/mission-control/subscriptions', {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) throw new Error((data as { error?: string }).error || 'Subscriptions are unavailable.')

  return data as T
}

type Draft = {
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

const emptyDraft: Draft = {
  name: '',
  amount: '',
  currency: 'PHP',
  cadence: 'monthly',
  covers: ['ai_assistant'],
  renewsOn: '',
  note: '',
  active: true
}

function toDraft(sub: Subscription): Draft {
  return {
    id: sub.id,
    name: sub.name,
    amount: String(sub.amountMinor / 100),
    currency: sub.currency,
    cadence: sub.cadence,
    covers: sub.covers,
    renewsOn: sub.renewsOn ?? '',
    note: sub.note ?? '',
    active: sub.active
  }
}

/** Every AI and app paid for, added up per month in pesos, with overlap and renewal flags. */
export function SubscriptionsView() {
  const [snapshot, setSnapshot] = useState<Snapshot>({
    items: [],
    usdRate: DEFAULT_USD_RATE,
    rateSet: false,
    available: true
  })

  const [draft, setDraft] = useState<Draft | null>(null)
  const [rateInput, setRateInput] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [todayManila, setTodayManila] = useState('')

  useEffect(() => {
    const t = window.setTimeout(
      () => setTodayManila(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date())),
      0
    )

    return () => window.clearTimeout(t)
  }, [])

  const load = useCallback(async () => {
    setLoading(true)

    try {
      const data = await call<Snapshot>()

      setSnapshot(data)
      setRateInput(String(data.usdRate))
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Subscriptions are unavailable.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void load()
  }, [load])

  const summary = useMemo(() => {
    const base = summarize(snapshot.items, snapshot.usdRate) as SubscriptionSummary & {
      missingRenewalCount?: number
      overdueRenewals?: { name: string; renewsOn: string; inDays: number }[]
    }

    const active = snapshot.items.filter(s => s.active)
    const missingRenewalCount = base.missingRenewalCount ?? active.filter(s => !s.renewsOn).length

    const overdueRenewals =
      base.overdueRenewals ??
      (todayManila
        ? active
            .filter(s => s.renewsOn && s.renewsOn < todayManila)
            .map(s => ({
              name: s.name,
              renewsOn: s.renewsOn as string,
              inDays: Math.round(
                (Date.parse(`${s.renewsOn}T00:00:00Z`) - Date.parse(`${todayManila}T00:00:00Z`)) / 86_400_000
              )
            }))
            .sort((a, b) => a.inDays - b.inDays)
        : [])

    return { ...base, missingRenewalCount, overdueRenewals }
  }, [snapshot, todayManila])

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
    const amount = Number(draft.amount)

    if (!draft.name.trim() || !Number.isFinite(amount) || amount <= 0) {
      setError('Add a name and a price above zero.')

      return
    }

    if (!draft.covers.length) {
      setError('Pick at least one thing it covers.')

      return
    }

    const item = {
      ...(draft.id ? { id: draft.id } : {}),
      name: draft.name.trim(),
      amount,
      currency: draft.currency,
      cadence: draft.cadence,
      covers: draft.covers,
      renewsOn: draft.renewsOn || null,
      note: draft.note.trim() || null,
      active: draft.active
    }

    if (await run({ action: 'save', item }, draft.id ? `Saved ${item.name}.` : `Added ${item.name}.`)) setDraft(null)
  }

  async function remove(sub: Subscription) {
    setConfirmDeleteId(null)
    await run({ action: 'delete', id: sub.id }, `Removed ${sub.name}.`)
  }

  async function saveRate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const usdRate = Number(rateInput)

    if (!Number.isFinite(usdRate) || usdRate < 1 || usdRate > 1000) {
      setError('Enter how many pesos one US dollar costs you, between 1 and 1000.')

      return
    }

    await run({ action: 'rate', usdRate }, 'Saved the dollar rate.')
  }

  function toggleCover(cover: SubCover) {
    if (!draft) return
    const has = draft.covers.includes(cover)

    setDraft({
      ...draft,
      covers: has ? draft.covers.filter(c => c !== cover) : [...draft.covers, cover].slice(0, 4)
    })
  }

  const overlapIds = new Set(summary.overlaps.flatMap(o => o.names))

  return (
    <section className='mc-ops-view mc-subs' aria-label='Subscriptions'>
      <header className='mc-ops-header'>
        <div>
          <span className='mc-ops-eyebrow'>Money out</span>
          <h1 className='mc-ops-title'>Subscriptions.</h1>
        </div>
        <div className='mc-ops-header-actions'>
          <button type='button' className='mc-ops-ghost-btn' disabled={loading || busy} onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden='true' />
            Refresh
          </button>
          {snapshot.available && (
            <button type='button' className='mc-ops-primary-btn' onClick={() => setDraft({ ...emptyDraft })}>
              <Plus size={16} aria-hidden='true' />
              Add subscription
            </button>
          )}
        </div>
      </header>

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
      {!snapshot.available && !loading && (
        <div className='mc-ops-banner mc-ops-banner-err' role='status'>
          <span>Subscriptions are not set up in the database yet.</span>
        </div>
      )}

      <div className='mc-ops-kpis' role='region' aria-label='Subscription totals'>
        <article className='mc-ops-kpi' data-tone='accent'>
          <span className='mc-ops-kpi-label'>Per month</span>
          <strong className='mc-ops-kpi-value'>{formatMoney(summary.monthlyPesoMinor)}</strong>
          <span className='mc-ops-kpi-sub'>{summary.activeCount} active, yearly plans spread over 12 months</span>
        </article>
        <article className='mc-ops-kpi' data-tone='info'>
          <span className='mc-ops-kpi-label'>Per year</span>
          <strong className='mc-ops-kpi-value'>{formatMoney(summary.yearlyPesoMinor)}</strong>
          <span className='mc-ops-kpi-sub'>At ₱{snapshot.usdRate} to the dollar</span>
        </article>
        <article className='mc-ops-kpi' data-tone={summary.overlaps.length ? 'warn' : 'ok'}>
          <span className='mc-ops-kpi-label'>Overlap</span>
          <strong className='mc-ops-kpi-value'>{summary.overlaps.length}</strong>
          <span className='mc-ops-kpi-sub'>
            {summary.overlaps.length ? 'Things you pay for twice' : 'Nothing paid for twice'}
          </span>
        </article>
        <article
          className='mc-ops-kpi'
          data-tone={
            summary.overdueRenewals.length || summary.renewingSoon.length || summary.missingRenewalCount
              ? 'warn'
              : 'ok'
          }
        >
          <span className='mc-ops-kpi-label'>Renewing in 30 days</span>
          <strong className='mc-ops-kpi-value'>{summary.renewingSoon.length}</strong>
          <span className='mc-ops-kpi-sub'>
            {summary.overdueRenewals.length > 0
              ? `${summary.overdueRenewals.length} overdue · ${summary.renewingSoon.length} upcoming`
              : summary.renewingSoon[0]
                ? `${summary.renewingSoon[0].name} in ${summary.renewingSoon[0].inDays} days`
                : summary.missingRenewalCount > 0
                  ? `${summary.missingRenewalCount} active missing renewal date`
                  : 'No renewal dates coming up'}
          </span>
        </article>
      </div>

      {(summary.overdueRenewals.length > 0 || summary.missingRenewalCount > 0) && (
        <section className='mc-ops-card mc-subs-overlaps' aria-label='Renewal date warnings'>
          <h3>
            <AlertTriangle size={16} aria-hidden='true' /> Renewal dates need attention
          </h3>
          <ul>
            {summary.overdueRenewals.map(item => (
              <li key={`overdue-${item.name}-${item.renewsOn}`}>
                <strong>{item.name}</strong> renewal date ({item.renewsOn}) is {Math.abs(item.inDays)} day
                {Math.abs(item.inDays) === 1 ? '' : 's'} overdue — update the next renewal date.
              </li>
            ))}
            {summary.missingRenewalCount > 0 && (
              <li>
                <strong>
                  {summary.missingRenewalCount} active subscription
                  {summary.missingRenewalCount === 1 ? '' : 's'}
                </strong>{' '}
                {summary.missingRenewalCount === 1 ? 'has' : 'have'} no renewal date set — add a date so renewals are
                tracked.
              </li>
            )}
          </ul>
        </section>
      )}

      {summary.overlaps.length > 0 && (
        <section className='mc-ops-card mc-subs-overlaps' aria-label='Overlap'>
          <h3>
            <AlertTriangle size={16} aria-hidden='true' /> Paying twice for the same thing
          </h3>
          <ul>
            {summary.overlaps.map(overlap => (
              <li key={overlap.cover}>
                <strong>{COVER_LABELS[overlap.cover]}:</strong> {overlap.names.join(', ')} (
                {formatMoney(overlap.monthlyPesoMinor)} a month together)
              </li>
            ))}
          </ul>
        </section>
      )}

      {summary.renewingSoon.length > 0 && (
        <section className='mc-ops-card mc-subs-renewals' aria-label='Renewals'>
          <h3>
            <CalendarClock size={16} aria-hidden='true' /> Renewing soon
          </h3>
          <ul>
            {summary.renewingSoon.map(item => (
              <li key={`${item.name}-${item.renewsOn}`}>
                <strong>{item.name}</strong> renews on {item.renewsOn}
                {item.inDays === 0 ? ' (today)' : ` (in ${item.inDays} days)`}
              </li>
            ))}
          </ul>
        </section>
      )}

      {draft && (
        <form className='mc-ops-card mc-subs-form' onSubmit={event => void save(event)}>
          <h3>{draft.id ? `Edit ${draft.name}` : 'Add a subscription'}</h3>
          <div className='mc-subs-fields'>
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
              Price
              <input
                value={draft.amount}
                inputMode='decimal'
                required
                onChange={event => setDraft({ ...draft, amount: event.target.value })}
              />
            </label>
            <label>
              Currency
              <select
                value={draft.currency}
                onChange={event => setDraft({ ...draft, currency: event.target.value as SubCurrency })}
              >
                <option value='PHP'>Pesos</option>
                <option value='USD'>US dollars</option>
              </select>
            </label>
            <label>
              Bills
              <select
                value={draft.cadence}
                onChange={event => setDraft({ ...draft, cadence: event.target.value as SubCadence })}
              >
                <option value='monthly'>Every month</option>
                <option value='yearly'>Every year</option>
              </select>
            </label>
            <label>
              Next renewal
              <input
                type='date'
                value={draft.renewsOn}
                onChange={event => setDraft({ ...draft, renewsOn: event.target.value })}
              />
            </label>
            <label className='mc-subs-wide'>
              Note
              <input
                value={draft.note}
                maxLength={200}
                onChange={event => setDraft({ ...draft, note: event.target.value })}
              />
            </label>
          </div>
          <fieldset className='mc-subs-covers'>
            <legend>What it covers (up to 4)</legend>
            {SUB_COVERS.map(cover => (
              <label key={cover} className={draft.covers.includes(cover) ? 'is-on' : undefined}>
                <input type='checkbox' checked={draft.covers.includes(cover)} onChange={() => toggleCover(cover)} />
                {COVER_LABELS[cover]}
              </label>
            ))}
          </fieldset>
          <label className='mc-subs-active'>
            <input
              type='checkbox'
              checked={draft.active}
              onChange={event => setDraft({ ...draft, active: event.target.checked })}
            />
            Still paying for it
          </label>
          <div className='mc-subs-actions'>
            <button type='submit' className='mc-ops-primary-btn' disabled={busy}>
              Save
            </button>
            <button type='button' className='mc-ops-ghost-btn' onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <section className='mc-ops-card' aria-label='Subscription list'>
        {snapshot.items.length === 0 ? (
          <p className='mc-ops-empty'>{loading ? 'Loading subscriptions…' : 'No subscriptions added yet.'}</p>
        ) : (
          <ul className='mc-subs-list'>
            {snapshot.items.map(sub => (
              <li
                key={sub.id}
                className={[
                  sub.active ? '' : 'is-off',
                  sub.active && overlapIds.has(sub.name) ? 'is-overlap' : ''
                ].join(' ')}
              >
                <div className='mc-subs-name'>
                  <strong>
                    {sub.name}{' '}
                    {sub.active && !sub.renewsOn && (
                      <span className='mc-pill' data-tone='warn'>
                        No renewal date
                      </span>
                    )}
                    {sub.active &&
                      sub.renewsOn &&
                      summary.overdueRenewals.some(o => o.name === sub.name && o.renewsOn === sub.renewsOn) && (
                        <span className='mc-pill' data-tone='warn'>
                          Overdue
                        </span>
                      )}
                  </strong>
                  <span>
                    {sub.covers.map(cover => COVER_LABELS[cover]).join(', ')}
                    {sub.renewsOn ? ` · renews ${sub.renewsOn}` : ''}
                    {sub.active ? '' : ' · stopped'}
                  </span>
                </div>
                <div className='mc-subs-price'>
                  <strong>
                    {formatMoney(sub.amountMinor, sub.currency)}
                    {sub.cadence === 'yearly' ? ' a year' : ' a month'}
                  </strong>
                  {(sub.currency === 'USD' || sub.cadence === 'yearly') && (
                    <span>{formatMoney(monthlyPesoMinor(sub, snapshot.usdRate))} a month</span>
                  )}
                </div>
                <div className='mc-subs-row-actions'>
                  {confirmDeleteId === sub.id ? (
                    <>
                      <button
                        type='button'
                        className='mc-ops-primary-btn mc-ops-btn-sm'
                        disabled={busy}
                        onClick={() => void remove(sub)}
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
                        aria-label={`Edit ${sub.name}`}
                        onClick={() => setDraft(toDraft(sub))}
                      >
                        <Pencil size={14} aria-hidden='true' />
                      </button>
                      <button
                        type='button'
                        className='mc-ops-ghost-btn mc-ops-btn-sm'
                        aria-label={`Remove ${sub.name}`}
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(sub.id)}
                      >
                        <Trash2 size={14} aria-hidden='true' />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {snapshot.available && (
        <form className='mc-ops-card mc-subs-rate' onSubmit={event => void saveRate(event)}>
          <label>
            Pesos per US dollar
            <input value={rateInput} inputMode='decimal' onChange={event => setRateInput(event.target.value)} />
          </label>
          <button type='submit' className='mc-ops-ghost-btn' disabled={busy}>
            Save rate
          </button>
          {snapshot.liveRate ? (
            <button
              type='button'
              className='mc-ops-ghost-btn'
              disabled={busy || (snapshot.rateSet && snapshot.usdRate === snapshot.liveRate)}
              onClick={() => void run({ action: 'rate', usdRate: snapshot.liveRate as number }, 'Saved today\'s rate.')}
            >
              Use today&apos;s ₱{snapshot.liveRate}
            </button>
          ) : null}
          {!snapshot.rateSet && (
            <span>
              {snapshot.liveRate
                ? `Using today's rate, ₱${snapshot.liveRate}${snapshot.liveRateDay ? ` (${snapshot.liveRateDay})` : ''}, until you save your own.`
                : `Using ₱${DEFAULT_USD_RATE} until you save your own rate.`}
            </span>
          )}
        </form>
      )}
    </section>
  )
}
