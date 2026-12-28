'use client'

import { useState, type FormEvent } from 'react'

import { Power } from 'lucide-react'

import type { AlwaysOnSettings, AlwaysOnSettingsPatch } from '@/lib/mission-control/always-on-types'
import { formatStamp } from '@/lib/mission-control/time'

import { requestAlwaysOn, useAlwaysOnResource } from './always-on-api'
import { secondsLabel, settingsProblem } from './always-on-format'
import { OwnerRulesEditor } from './owner-rules-editor'
import { McConfirmDialog } from './tokari-ui'

import './always-on.css'

type SwitchKey = 'inboxEnabled' | 'timersEnabled' | 'outboxEnabled'

const switches: { key: SwitchKey; label: string; help: string; confirmOn?: string }[] = [
  {
    key: 'inboxEnabled',
    label: 'Event inbox',
    help: 'Ask Hermes, new leads and n8n failures wait in one inbox, so repeats are merged before Hermes starts.'
  },
  {
    key: 'timersEnabled',
    label: 'Timers',
    help: 'Schedules and follow-ups run from timers instead of the old schedule tick.',
    confirmOn:
      'Turning timers on copies your enabled schedules into timers (once), stops the old schedule tick and adds a weekly memory clean-up. Continue?'
  },
  {
    key: 'outboxEnabled',
    label: 'Outbox',
    help: 'Notifications are queued and paced: urgent ones go to Slack, the rest wait for the daily digest.'
  }
]

const timeZones = [
  'Asia/Manila',
  'Asia/Tokyo',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'UTC',
  'America/New_York',
  'Europe/London'
]

type Draft = {
  hubBatchSeconds: string
  emailBatchSeconds: string
  dedupHours: string
  urgentDailyCap: string
  digestTime: string
  timezone: string
  quietStart: string
  quietEnd: string
}

const toDraft = (settings: AlwaysOnSettings): Draft => ({
  hubBatchSeconds: String(settings.hubBatchSeconds),
  emailBatchSeconds: String(settings.emailBatchSeconds),
  dedupHours: String(settings.dedupHours),
  urgentDailyCap: String(settings.urgentDailyCap),
  digestTime: settings.digestTime,
  timezone: settings.timezone,
  quietStart: settings.quietStart ?? '',
  quietEnd: settings.quietEnd ?? ''
})

/** Only the fields that changed, so a save never overwrites a switch flipped elsewhere meanwhile. */
function changes(settings: AlwaysOnSettings, draft: Draft): AlwaysOnSettingsPatch {
  const patch: AlwaysOnSettingsPatch = {}
  const numbers = ['hubBatchSeconds', 'emailBatchSeconds', 'dedupHours', 'urgentDailyCap'] as const

  for (const key of numbers) {
    const value = draft[key].trim() === '' ? Number.NaN : Number(draft[key])

    if (value !== settings[key]) patch[key] = value
  }

  if (draft.digestTime !== settings.digestTime) patch.digestTime = draft.digestTime
  if (draft.timezone.trim() !== settings.timezone) patch.timezone = draft.timezone.trim()

  const quietStart = draft.quietStart || null
  const quietEnd = draft.quietEnd || null

  // Quiet hours are a pair: send both ends together so the server never sees half a change.
  if (quietStart !== settings.quietStart || quietEnd !== settings.quietEnd) {
    patch.quietStart = quietStart
    patch.quietEnd = quietEnd
  }

  return patch
}

/** Settings, Always-on: the switches and numbers in mc_always_on_settings, then the owner rules. */
export function AlwaysOnSettingsPanel() {
  const { status, data, error, replace, reload } = useAlwaysOnResource<AlwaysOnSettings>(
    '/api/mission-control/always-on',
    ''
  )

  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmItem, setConfirmItem] = useState<(typeof switches)[number] | null>(null)
  const [notice, setNotice] = useState('')
  const [problem, setProblem] = useState('')

  // The form edits a copy; until the owner types, it follows the saved settings.
  const form = draft ?? (data ? toDraft(data) : null)

  async function save(patch: AlwaysOnSettingsPatch, key: string, done: string) {
    setBusy(key)
    setNotice('')
    setProblem('')

    try {
      const saved = await requestAlwaysOn<AlwaysOnSettings>('/api/mission-control/always-on', patch)

      replace(saved)
      setNotice(done)

      return true
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : 'The settings could not be saved.')

      return false
    } finally {
      setBusy(null)
    }
  }

  async function toggle(item: (typeof switches)[number], confirmed = false) {
    if (!data || busy) return
    const next = !data[item.key]

    if (next && item.confirmOn && !confirmed) {
      setConfirmItem(item)

      return
    }

    setConfirmItem(null)
    const patch: AlwaysOnSettingsPatch = {}

    patch[item.key] = next
    await save(patch, item.key, `${item.label} turned ${next ? 'on' : 'off'}.`)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!data || !form || busy) return
    const patch = changes(data, form)

    if (Object.keys(patch).length === 0) {
      setNotice('Nothing changed.')

      return
    }

    const issue = settingsProblem(patch)

    if (issue) {
      setProblem(issue)

      return
    }

    if (await save(patch, 'form', 'Always-on settings saved.')) setDraft(null)
  }

  const edit = (key: keyof Draft, value: string) => {
    if (form) setDraft({ ...form, [key]: value })
  }

  return (
    <section className='mc-ops-card mc-ao-card' aria-labelledby='mc-ao-settings-title'>
      <div className='mc-sched-group-head'>
        <div>
          <span className='mc-ops-eyebrow'>Settings</span>
          <h2 id='mc-ao-settings-title'>Always-on</h2>
        </div>
      </div>

      {status === 'unavailable' ? (
        <p className='mc-ao-muted'>Not switched on yet. The database update for always-on has not been applied.</p>
      ) : status === 'loading' ? (
        <p className='mc-ao-muted'>Loading always-on settings…</p>
      ) : status === 'error' || !data || !form ? (
        <p className='mc-ao-muted'>
          {error || 'Always-on settings are unavailable right now.'}{' '}
          <button type='button' className='mc-btn-ghost' onClick={() => void reload()}>
            Try again
          </button>
        </p>
      ) : (
        <>
          <ul className='mc-ao-switches'>
            {switches.map(item => (
              <li key={item.key}>
                <div>
                  <strong id={`mc-ao-switch-${item.key}`}>{item.label}</strong>
                  <p className='mc-ao-help'>{item.help}</p>
                </div>
                <button
                  type='button'
                  role='switch'
                  aria-checked={data[item.key]}
                  aria-labelledby={`mc-ao-switch-${item.key}`}
                  className='mc-ao-switch'
                  disabled={Boolean(busy)}
                  onClick={() => void toggle(item)}
                >
                  <span />
                </button>
              </li>
            ))}
          </ul>

          <form className='mc-ao-settings' onSubmit={event => void submit(event)}>
            <label className='mc-ao-field'>
              <span>Ask Hermes batching (seconds)</span>
              <input
                type='number'
                min={0}
                max={300}
                step={1}
                value={form.hubBatchSeconds}
                onChange={event => edit('hubBatchSeconds', event.target.value)}
              />
              <small>
                Questions this close together become one run. Now: {secondsLabel(Number(form.hubBatchSeconds))}.
              </small>
            </label>
            <label className='mc-ao-field'>
              <span>Client email batching (seconds)</span>
              <input
                type='number'
                min={0}
                max={900}
                step={1}
                value={form.emailBatchSeconds}
                onChange={event => edit('emailBatchSeconds', event.target.value)}
              />
              <small>
                Emails on one thread this close together become one run. Now:{' '}
                {secondsLabel(Number(form.emailBatchSeconds))}.
              </small>
            </label>
            <label className='mc-ao-field'>
              <span>Repeat window (hours)</span>
              <input
                type='number'
                min={1}
                max={168}
                step={1}
                value={form.dedupHours}
                onChange={event => edit('dedupHours', event.target.value)}
              />
              <small>The same lead, email or failure again within this window is skipped.</small>
            </label>
            <label className='mc-ao-field'>
              <span>Urgent messages per day</span>
              <input
                type='number'
                min={1}
                max={50}
                step={1}
                value={form.urgentDailyCap}
                onChange={event => edit('urgentDailyCap', event.target.value)}
              />
              <small>Most urgent Slack messages a day; the rest go to the digest.</small>
            </label>
            <label className='mc-ao-field'>
              <span>Daily digest time</span>
              <input
                type='time'
                required
                value={form.digestTime}
                onChange={event => edit('digestTime', event.target.value)}
              />
              <small>When the one daily summary goes to Slack, in your time zone.</small>
            </label>
            <label className='mc-ao-field'>
              <span>Time zone</span>
              <input
                list='mc-ao-time-zones'
                required
                value={form.timezone}
                onChange={event => edit('timezone', event.target.value)}
              />
              <datalist id='mc-ao-time-zones'>
                {timeZones.map(zone => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
              <small>Used for the digest time and quiet hours.</small>
            </label>
            <fieldset className='mc-ao-field mc-ao-quiet'>
              <legend>Quiet hours</legend>
              <div>
                <input
                  type='time'
                  aria-label='Quiet hours start'
                  value={form.quietStart}
                  onChange={event => edit('quietStart', event.target.value)}
                />
                <span aria-hidden='true'>to</span>
                <input
                  type='time'
                  aria-label='Quiet hours end'
                  value={form.quietEnd}
                  onChange={event => edit('quietEnd', event.target.value)}
                />
                {(form.quietStart || form.quietEnd) && (
                  <button
                    type='button'
                    className='mc-btn-ghost'
                    onClick={() => setDraft({ ...form, quietStart: '', quietEnd: '' })}
                  >
                    Clear
                  </button>
                )}
              </div>
              <small>Urgent messages in these hours are held, not dropped. Leave empty for none.</small>
            </fieldset>

            <div className='mc-ao-form-foot'>
              <button type='submit' className='mc-btn-primary' disabled={Boolean(busy)}>
                {busy === 'form' ? 'Saving…' : 'Save always-on settings'}
              </button>
              {draft && (
                <button type='button' className='mc-btn-ghost' disabled={Boolean(busy)} onClick={() => setDraft(null)}>
                  Undo changes
                </button>
              )}
            </div>
          </form>

          <p className='mc-ao-help'>
            <Power size={12} aria-hidden='true' />{' '}
            {data.mutedUntil ? `Muted until ${formatStamp(data.mutedUntil)}. ` : ''}
            {data.lastDigestOn ? `Last digest sent for ${data.lastDigestOn}.` : 'No digest sent yet.'}
          </p>
        </>
      )}

      {problem && (
        <p className='mc-ao-error' role='alert'>
          {problem}
        </p>
      )}
      {notice && (
        <p className='mc-ao-notice' role='status'>
          {notice}
        </p>
      )}

      <OwnerRulesEditor />

      <McConfirmDialog
        open={Boolean(confirmItem)}
        title={confirmItem ? `Turn ${confirmItem.label} on?` : 'Confirm change'}
        description={confirmItem?.confirmOn ?? ''}
        confirmLabel='Turn on'
        busy={Boolean(confirmItem && busy === confirmItem.key)}
        onConfirm={() => {
          if (confirmItem) void toggle(confirmItem, true)
        }}
        onClose={() => setConfirmItem(null)}
      />
    </section>
  )
}
