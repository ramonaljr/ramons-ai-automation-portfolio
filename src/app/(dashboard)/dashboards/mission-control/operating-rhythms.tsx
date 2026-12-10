'use client'

import { useEffect, useState } from 'react'

import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

type Schedule = {
  template: string
  cadence_days: number
  enabled: boolean
  next_at: string
  last_at: string | null
  last_mission: string | null
}
type Settings = { schedules: Schedule[]; proposalList: string | null; configuredList: string | null }

export function OperatingRhythms() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [template, setTemplate] = useState('founder_brief')
  const [days, setDays] = useState(1)
  const [next, setNext] = useState('')

  async function request(body?: object): Promise<Settings> {
    const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

    const response = await fetch('/api/mission-control/operations', {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + (token ?? ''),
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    })

    const data = await response.json()

    if (!response.ok) throw new Error(data.error || 'Operating settings are unavailable.')

    return data
  }

  useEffect(() => {
    let active = true

    void request()
      .then(x => {
        if (active) setSettings(x)
      })
      .catch(e => {
        if (active) setError(e.message)
      })

    return () => {
      active = false
    }
  }, [])

  async function save(body: object) {
    setBusy(true)

    try {
      await request(body)
      setSettings(await request())
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save settings.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className='mc-panel mc-live-section'>
      <h3>Recurring work</h3>
      {error && <p role='alert'>{error}</p>}
      {settings && (
        <>
          <form
            className='mc-live-form'
            onSubmit={e => {
              e.preventDefault()
              void save({ action: 'schedule', template, days, nextAt: new Date(next).toISOString(), enabled: true })
            }}
          >
            <label>
              Workflow
              <select value={template} onChange={e => setTemplate(e.target.value)}>
                {['founder_brief', 'weekly_review', 'lead_review', 'milestone_billing', 'renewal_review'].map(x => (
                  <option key={x} value={x}>
                    {x.replaceAll('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Frequency
              <select value={days} onChange={e => setDays(Number(e.target.value))}>
                <option value={1}>Daily</option>
                <option value={7}>Weekly</option>
              </select>
            </label>
            <label>
              Next run in your local time
              <input type='datetime-local' required value={next} onChange={e => setNext(e.target.value)} />
            </label>
            <button disabled={busy}>Save schedule</button>
          </form>
          <p className='mc-note'>
            The runtime worker starts due missions. After downtime, each schedule creates one current review.
          </p>
          {settings.schedules.map(s => (
            <div key={s.template} className='mc-live-row'>
              <strong>{s.template.replaceAll('_', ' ')}</strong>
              <span>
                {s.enabled ? 'Enabled' : 'Paused'} · Every {s.cadence_days} day(s) · Next{' '}
                {formatStamp(s.next_at)}
                {s.last_at ? ' · Last run ' + formatStamp(s.last_at) : ''}
              </span>
              {s.last_mission && <a href={'?mission=' + s.last_mission + '#missions'}>Last mission</a>}
              <button
                disabled={busy}
                onClick={() =>
                  void save({
                    action: 'schedule',
                    template: s.template,
                    days: s.cadence_days,
                    nextAt: s.next_at,
                    enabled: !s.enabled
                  })
                }
              >
                {s.enabled ? 'Pause' : 'Resume'}
              </button>
            </div>
          ))}
          <h3>Automatic kickoff proposals</h3>
          <p className='mc-note'>Stage a proposal from the accepted Delivery checklist for owner approval.</p>
          <button
            disabled={busy || !settings.configuredList}
            onClick={() => void save({ action: 'destination', enabled: !settings.proposalList })}
          >
            {settings.proposalList
              ? 'Disable proposals for list ' + settings.proposalList
              : settings.configuredList
                ? 'Enable for list ' + settings.configuredList
                : 'ClickUp destination unconfigured'}
          </button>
        </>
      )}
    </section>
  )
}
