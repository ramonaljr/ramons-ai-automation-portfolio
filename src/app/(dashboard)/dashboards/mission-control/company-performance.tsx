'use client'

import { useEffect, useState } from 'react'

import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

type Risk = {
  id: string
  assignment: string
  title: string
  task: string
  status: string
  assignee: string
  deadline: string | null
}
type Metrics = {
  completed: number
  overdue: number
  missed: number
  meanHours: number | null
  manual: number
  rework: number
  attempts: number
  priced: number
  cost: number | null
  tokens: number | null
  risks: Risk[]
}

const key = 'mission-control.alerts.v1'

type Preferences = { enabled: boolean; from: number; until: number }
const defaults: Preferences = { enabled: false, from: 21, until: 8 }

export function CompanyPerformance({ brief = false }: { brief?: boolean }) {
  const [data, setData] = useState<Metrics | null>(null)
  const [error, setError] = useState('')
  const [prefs, setPrefs] = useState(defaults)

  useEffect(() => {
    try {
      const value = JSON.parse(localStorage.getItem(key) ?? 'null')

      if (value && typeof value.enabled === 'boolean' && Number.isInteger(value.from) && Number.isInteger(value.until))
        setPrefs(value)
    } catch {
      /* Browser storage can be disabled. */
    }
  }, [])
  useEffect(() => {
    let active = true

    async function load() {
      try {
        const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

        const r = await fetch('/api/mission-control/performance', {
          cache: 'no-store',
          headers: { Authorization: 'Bearer ' + (token ?? '') }
        })

        if (!r.ok) throw new Error()
        const value: Metrics = await r.json()

        if (active) {
          setData(value)
          setError('')
        }
      } catch {
        if (active) setError('Operating metrics are unavailable.')
      }
    }

    void load()
    const timer = window.setInterval(() => void load(), 60000)

    window.addEventListener('mc-missions-changed', load)

    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('mc-missions-changed', load)
    }
  }, [])
  useEffect(() => {
    if (!brief || !data || !prefs.enabled || !('Notification' in window) || Notification.permission !== 'granted')
      return
    const hour = new Date().getHours()

    const quiet =
      prefs.from < prefs.until
        ? hour >= prefs.from && hour < prefs.until
        : prefs.from !== prefs.until && (hour >= prefs.from || hour < prefs.until)

    if (quiet || !data.risks.length) return

    try {
      const fingerprint = data.risks
        .map(r => [r.assignment, r.status, r.deadline].join('/'))
        .sort()
        .join(',')

      if (localStorage.getItem(key + '.seen') === fingerprint) return

      const notice = new Notification('Mission Control needs a decision', {
        body: data.risks.length + ' blocked or overdue assignments. Open your Owner Brief for details.',
        tag: 'mission-control-exceptions'
      })

      notice.onclick = () => {
        window.focus()
        notice.close()
      }

      localStorage.setItem(key + '.seen', fingerprint)
    } catch {
      /* The in-app exception list remains available. */
    }
  }, [brief, data, prefs])

  function save(next: Preferences) {
    setPrefs(next)

    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Session-only settings. */
    }
  }

  async function toggle() {
    if (prefs.enabled) {
      save({ ...prefs, enabled: false })

      return
    }

    if (!('Notification' in window)) {
      setError('Desktop alerts are unavailable in this browser.')

      return
    }

    if ((await Notification.requestPermission()) === 'granted') save({ ...prefs, enabled: true })
    else setError('Desktop alerts are disabled in browser settings.')
  }

  return (
    <section className='mc-panel mc-live-section'>
      <h3>{brief ? 'Commitments needing attention' : 'Company performance'}</h3>
      {error && <p role='status'>{error}</p>}
      {data &&
        (brief ? (
          <>
            {data.risks.length ? (
              data.risks.map(r => (
                <div key={r.assignment} className='mc-live-row'>
                  <a href={'?mission=' + r.id + '#missions'}>
                    {r.title} · {r.task}
                  </a>
                  <span>
                    {r.assignee} · {r.status}
                    {r.deadline ? ' · Due ' + formatStamp(r.deadline) : ''}
                  </span>
                </div>
              ))
            ) : (
              <p className='mc-note'>No overdue or blocked assignments in the current mission records.</p>
            )}
          </>
        ) : (
          <>
            <dl className='mc-live-metrics'>
              {Object.entries({
                'Completed missions': data.completed,
                'Overdue missions': data.overdue,
                'Completed past deadline': data.missed,
                'Average completion time': data.meanHours == null ? 'Unavailable' : data.meanHours + ' h',
                'Owner handoff actions': data.manual,
                'Returned for rework': data.rework,
                'Hermes attempts': data.attempts,
                'Reported token usage': data.tokens ?? 'Unavailable',
                'Reported model cost':
                  data.cost == null
                    ? 'Unavailable'
                    : new Intl.NumberFormat(undefined, {
                        style: 'currency',
                        currency: 'USD',
                        maximumFractionDigits: 4
                      }).format(data.cost)
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p className='mc-note'>
              Cost receipts available for {data.priced} of {data.attempts} attempts.
            </p>
            <h3>Exception notifications</h3>
            <p className='mc-note'>
              Show a desktop alert for new blocked or overdue work while the Owner Brief is open. Quiet hours use this
              device’s local time.
            </p>
            <div className='mc-live-actions'>
              <button onClick={() => void toggle()}>
                {prefs.enabled ? 'Disable desktop alerts' : 'Enable desktop alerts'}
              </button>
              {(['from', 'until'] as const).map(field => (
                <label key={field}>
                  Quiet {field}{' '}
                  <select value={prefs[field]} onChange={e => save({ ...prefs, [field]: Number(e.target.value) })}>
                    {Array.from({ length: 24 }, (_, i) => (
                      <option key={i} value={i}>
                        {String(i).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </>
        ))}
    </section>
  )
}
