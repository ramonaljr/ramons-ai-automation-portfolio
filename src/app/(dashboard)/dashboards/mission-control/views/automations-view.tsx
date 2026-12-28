'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'

import { CalendarClock, Pencil, Plus, RefreshCw, X, Zap } from 'lucide-react'

import { formatCountdown, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { AlwaysOnSettings } from '@/lib/mission-control/always-on-types'
import type { MissionTemplate } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { AutomationFlowCards } from '../components/automation-flow-cards'
import { emitMcToast, McSearchField, McToggleSwitch } from '../components/tokari-ui'
import { TimersPanel } from '../components/timers-panel'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'

import './track-system.css'

export type CronScheduleItem = {
  template: string
  cadence_days: number
  enabled: boolean
  next_at: string
  last_at: string | null
  last_mission: string | null
}

type OperationsSettings = {
  schedules: CronScheduleItem[]
  proposalList: string | null
  configuredList: string | null
}

const SUPPORTED_WORKFLOWS = [
  'founder_brief',
  'weekly_review',
  'lead_review',
  'milestone_billing',
  'renewal_review',
  'outbound_prospecting',
  'content_campaign',
  'ops_audit'
] as const

type SupportedWorkflow = (typeof SUPPORTED_WORKFLOWS)[number]

function humanizeWorkflow(template: string): string {
  return template.replaceAll('_', ' ').replace(/\b\w/g, char => char.toUpperCase())
}

function toLocalDateTimeInput(iso?: string): string {
  const date = iso && Number.isFinite(Date.parse(iso)) ? new Date(iso) : new Date(Date.now() + 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function AutomationsView({ onNavigate, onOpenWorkflow }: McViewProps) {
  const { missionsData, actionsInbox, liveTick, submitMissionCommand, busy: missionBusy } = useMissionControl()
  const [settings, setSettings] = useState<OperationsSettings | null>(null)
  const [timersEnabled, setTimersEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [runningTemplate, setRunningTemplate] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [nowMs, setNowMs] = useState(0)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<string | null>(null)
  const [template, setTemplate] = useState<SupportedWorkflow>('founder_brief')
  const [days, setDays] = useState<number>(1)
  const [nextLocal, setNextLocal] = useState<string>('')
  const [enabledOnSave, setEnabledOnSave] = useState(true)

  const requestOperations = useCallback(async (body?: object, signal?: AbortSignal): Promise<OperationsSettings> => {
    const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

    const response = await fetch('/api/mission-control/operations', {
      method: body ? 'POST' : 'GET',
      cache: 'no-store',
      signal,
      headers: {
        Authorization: 'Bearer ' + (token ?? ''),
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    })

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(data.error || 'Operating schedule service is unavailable.')
    }

    return data as OperationsSettings
  }, [])

  const loadSchedules = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const data = await requestOperations(undefined, signal)

        if (signal?.aborted) return
        setSettings(data)
        setError('')
      } catch (cause) {
        if (signal?.aborted) return
        setError(cause instanceof Error ? cause.message : 'Could not load schedules.')
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [requestOperations]
  )

  useEffect(() => {
    const controller = new AbortController()

    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) void loadSchedules(controller.signal)
    })

    // Check whether always-on mc_timers is driving recurring ticks instead of legacy schedule ticks.
    void (async () => {
      try {
        const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

        if (!token) return

        const response = await fetch('/api/mission-control/always-on', {
          cache: 'no-store',
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` }
        })

        if (!response.ok || controller.signal.aborted) return
        const ao = (await response.json()) as Partial<AlwaysOnSettings>

        if (!controller.signal.aborted && typeof ao.timersEnabled === 'boolean') {
          setTimersEnabled(ao.timersEnabled)
        }
      } catch {
        /* always-on status is optional */
      }
    })()

    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      controller.abort()
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [loadSchedules])

  useEffect(() => {
    if (!modalOpen) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setModalOpen(false)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [modalOpen])

  async function saveSchedule(body: object, successMessage: string) {
    setBusy(true)
    setError('')
    setNotice('')

    try {
      await requestOperations(body)
      const fresh = await requestOperations()

      setSettings(fresh)
      setNotice(successMessage)
      emitMcToast(successMessage, 'ok')

      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save schedule.')

      return false
    } finally {
      setBusy(false)
    }
  }

  async function handleRunNow(schedule: CronScheduleItem) {
    setRunningTemplate(schedule.template)
    setError('')
    setNotice('')

    const result = await submitMissionCommand({
      action: 'create',
      requestId: crypto.randomUUID(),
      template: schedule.template as MissionTemplate
    })

    setRunningTemplate(null)

    if (!result.ok) {
      setError(result.error || `Could not launch ${humanizeWorkflow(schedule.template)}.`)

      return
    }

    const msg = `Triggered ${humanizeWorkflow(schedule.template)} mission now.`

    setNotice(msg)
    emitMcToast(msg, 'ok')
  }

  function openNewModal() {
    setEditingTemplate(null)
    setTemplate('founder_brief')
    setDays(1)
    setNextLocal(toLocalDateTimeInput())
    setEnabledOnSave(true)
    setModalOpen(true)
  }

  function openEditModal(schedule: CronScheduleItem) {
    const matched = SUPPORTED_WORKFLOWS.includes(schedule.template as SupportedWorkflow)
      ? (schedule.template as SupportedWorkflow)
      : 'founder_brief'

    setEditingTemplate(schedule.template)
    setTemplate(matched)
    setDays(schedule.cadence_days)
    setNextLocal(toLocalDateTimeInput(schedule.next_at))
    setEnabledOnSave(schedule.enabled)
    setModalOpen(true)
  }

  async function handleModalSubmit(event: FormEvent) {
    event.preventDefault()
    const parsed = Date.parse(nextLocal)

    if (!Number.isFinite(parsed)) {
      setError('Choose a valid local date and time.')

      return
    }

    const ok = await saveSchedule(
      {
        action: 'schedule',
        template,
        days,
        nextAt: new Date(parsed).toISOString(),
        enabled: enabledOnSave
      },
      editingTemplate
        ? `Updated ${humanizeWorkflow(template)} schedule.`
        : `Saved ${humanizeWorkflow(template)} schedule.`
    )

    if (ok) setModalOpen(false)
  }

  const schedules = useMemo(() => settings?.schedules ?? [], [settings?.schedules])

  const filteredSchedules = useMemo(() => {
    const q = query.trim().toLowerCase()

    if (!q) return schedules

    return schedules.filter(
      s => s.template.toLowerCase().includes(q) || humanizeWorkflow(s.template).toLowerCase().includes(q)
    )
  }, [query, schedules])

  const connectors = actionsInbox?.connectors ?? []
  const liveConnectors = connectors.filter(c => c.enabled && c.n8nActive !== false).length

  const stats = useMemo(() => {
    const active = schedules.filter(s => s.enabled)
    const paused = schedules.filter(s => !s.enabled)

    const earliest = active
      .map(s => ({ iso: s.next_at, ms: Date.parse(s.next_at) }))
      .filter(item => Number.isFinite(item.ms))
      .sort((a, b) => a.ms - b.ms)[0]

    return {
      total: schedules.length,
      activeCount: active.length,
      pausedCount: paused.length,
      nextRunIso: earliest?.iso ?? null
    }
  }, [schedules])

  const dailySchedules = useMemo(() => filteredSchedules.filter(s => s.cadence_days <= 1), [filteredSchedules])
  const periodicSchedules = useMemo(() => filteredSchedules.filter(s => s.cadence_days > 1), [filteredSchedules])

  const historyByTemplate = useMemo(() => {
    const missions = missionsData?.missions ?? []
    const baseMs = nowMs || 0
    const dayKeys: string[] = []

    if (baseMs > 0) {
      const todayUtc = new Date(baseMs)

      for (let offset = 13; offset >= 0; offset--) {
        const d = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate() - offset))

        dayKeys.push(d.toISOString().slice(0, 10))
      }
    }

    return (tpl: string) => {
      if (dayKeys.length === 0) return []
      const matching = missions.filter(m => m.template === tpl)

      return dayKeys.map(dayKey => {
        const dayMissions = matching.filter(m => m.createdAt.slice(0, 10) === dayKey)

        if (dayMissions.length === 0) return { dayKey, tone: 'idle' as const, height: 6, count: 0 }

        const hasError = dayMissions.some(m => m.status === 'blocked')
        const hasOk = dayMissions.some(m => m.status === 'completed')

        const hasActive = dayMissions.some(
          m => m.status !== 'canceled' && m.status !== 'completed' && m.status !== 'blocked'
        )

        return {
          dayKey,
          tone: hasError
            ? ('error' as const)
            : hasOk
              ? ('ok' as const)
              : hasActive
                ? ('active' as const)
                : ('idle' as const),
          height: Math.min(20, 8 + dayMissions.length * 4),
          count: dayMissions.length
        }
      })
    }
  }, [missionsData, nowMs])

  const timersRefreshKey = useMemo(
    () => `${liveTick}:${missionsData?.missions.map(m => `${m.id}:${m.version}`).join(',') ?? ''}`,
    [liveTick, missionsData]
  )

  const nextCountdown = stats.nextRunIso && nowMs > 0 ? formatCountdown(stats.nextRunIso, nowMs) : 'None'

  function renderScheduleRow(schedule: CronScheduleItem) {
    const isDaily = schedule.cadence_days <= 1
    const isTriggering = runningTemplate === schedule.template
    const bars14 = historyByTemplate(schedule.template)
    const countdown = schedule.enabled ? (nowMs > 0 ? formatCountdown(schedule.next_at, nowMs) : 'Scheduled') : 'Paused'

    return (
      <article key={schedule.template} className='mc-ts-sched-row' data-paused={!schedule.enabled ? 'true' : undefined}>
        <div className='mc-ts-sched-main'>
          <div className='mc-ts-sched-title-row'>
            <h3>{humanizeWorkflow(schedule.template)}</h3>
            <span className='mc-v2-pill' data-tone={schedule.enabled ? 'good' : 'wait'}>
              {schedule.enabled ? 'Active' : 'Paused'}
            </span>
            <span className='mc-v2-pill'>
              {isDaily ? 'Daily' : schedule.cadence_days === 30 ? 'Monthly' : `Every ${schedule.cadence_days}d`}
            </span>
          </div>

          <div className='mc-ts-sched-meta'>
            <span>
              Next: <time dateTime={schedule.next_at}>{formatStamp(schedule.next_at)}</time>
            </span>
            {schedule.last_at && nowMs > 0 && <span>Last run: {relativeTimeShort(schedule.last_at, nowMs)}</span>}
            {schedule.last_mission && (
              <button
                type='button'
                className='mc-ts-link-btn'
                onClick={() => onOpenWorkflow(schedule.last_mission as string)}
              >
                Open last mission
              </button>
            )}
          </div>
        </div>

        <div className='mc-ts-sched-right'>
          {bars14.length > 0 && (
            <div className='mc-ts-bars-14' aria-label='14-day run history'>
              {bars14.map(bar => (
                <span
                  key={bar.dayKey}
                  className='mc-ts-bar-day'
                  data-tone={bar.tone}
                  style={{ height: `${bar.height}px` }}
                  title={`${bar.dayKey}: ${bar.count} run${bar.count === 1 ? '' : 's'}`}
                />
              ))}
            </div>
          )}

          <span className='mc-ts-countdown'>{countdown}</span>

          <div className='mc-ts-sched-actions'>
            <button
              type='button'
              className='mc-v2-btn is-sm'
              disabled={busy || missionBusy || isTriggering}
              onClick={() => void handleRunNow(schedule)}
              title='Launch this workflow immediately'
            >
              <Zap size={13} aria-hidden='true' />
              {isTriggering ? 'Running...' : 'Run now'}
            </button>
            <button
              type='button'
              className='mc-v2-btn is-sm is-ghost'
              disabled={busy}
              onClick={() => openEditModal(schedule)}
              title='Edit cadence or next run'
            >
              <Pencil size={13} aria-hidden='true' />
              Edit
            </button>
            <McToggleSwitch
              checked={schedule.enabled}
              disabled={busy}
              label={schedule.enabled ? 'On' : 'Off'}
              onChange={next =>
                void saveSchedule(
                  {
                    action: 'schedule',
                    template: schedule.template,
                    days: schedule.cadence_days,
                    nextAt: schedule.next_at,
                    enabled: next
                  },
                  `${humanizeWorkflow(schedule.template)} ${next ? 'enabled' : 'paused'}.`
                )
              }
            />
          </div>
        </div>
      </article>
    )
  }

  return (
    <section className='mc-v2-page' aria-label='Automations'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Set up</span>
          <h1>Automations</h1>
          <p>
            {stats.total === 0
              ? 'Scheduled rhythms, n8n flows, and live follow-up timers.'
              : [
                  `${stats.activeCount} active`,
                  stats.pausedCount > 0 ? `${stats.pausedCount} paused` : null,
                  stats.nextRunIso && nowMs > 0 ? `next run ${formatCountdown(stats.nextRunIso, nowMs)}` : null
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </p>
        </div>

        <div className='mc-ts-actions'>
          <button
            type='button'
            className='mc-v2-btn'
            disabled={loading || busy}
            onClick={() => void loadSchedules()}
          >
            <RefreshCw size={14} className={loading ? 'mc-v2-spin' : undefined} aria-hidden='true' />
            Refresh
          </button>
          <button type='button' className='mc-v2-btn is-primary' onClick={openNewModal}>
            <Plus size={15} aria-hidden='true' />
            New schedule
          </button>
        </div>
      </header>

      {timersEnabled && (
        <div className='mc-ts-banner is-warn' role='status'>
          <span>
            <strong>Always-on timers are active:</strong> <code>mc_timers</code> now drives recurring schedule ticks. Editing legacy schedule rows below will not trigger runs until you manage or cancel the corresponding timer in the Timers panel.
          </span>
        </div>
      )}

      {error && (
        <div className='mc-ts-banner is-error' role='alert'>
          <span>{error}</span>
          <button type='button' className='mc-ts-banner-close' onClick={() => setError('')} aria-label='Dismiss error'>
            <X size={14} aria-hidden='true' />
          </button>
        </div>
      )}

      {notice && (
        <div className='mc-ts-banner is-ok' role='status'>
          <span>{notice}</span>
          <button
            type='button'
            className='mc-ts-banner-close'
            onClick={() => setNotice('')}
            aria-label='Dismiss notice'
          >
            <X size={14} aria-hidden='true' />
          </button>
        </div>
      )}

      <div className='mc-v2-kpi-grid'>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Active schedules</span>
          <strong className='mc-v2-kpi-value'>{stats.activeCount}</strong>
          <span className='mc-v2-kpi-meta'>{stats.total} total configured</span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Paused</span>
          <strong className='mc-v2-kpi-value'>{stats.pausedCount}</strong>
          <span className='mc-v2-kpi-meta'>Ready to re-enable</span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Next run</span>
          <strong className='mc-v2-kpi-value'>{nextCountdown}</strong>
          <span className='mc-v2-kpi-meta'>
            {stats.nextRunIso ? formatStamp(stats.nextRunIso) : 'No active schedule'}
          </span>
        </div>
        <div className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Live n8n flows</span>
          <strong className='mc-v2-kpi-value'>
            {liveConnectors}/{connectors.length}
          </strong>
          <span className='mc-v2-kpi-meta'>Owner-gated outbound actions</span>
        </div>
      </div>

      <article className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>n8n automation flows</h2>
            <p className='mc-v2-note'>Connected webhooks, live connector state, and owner approval gates.</p>
          </div>
          <button
            type='button'
            className='mc-v2-btn is-sm'
            onClick={() => onNavigate('integrations')}
          >
            Manage integrations
          </button>
        </div>
        <AutomationFlowCards
          layout='grid'
          onViewRuns={() => onNavigate('conversations')}
        />
      </article>

      <article className='mc-v2-card'>
        <div className='mc-v2-card-head'>
          <div>
            <h2>Recurring schedules</h2>
            <p className='mc-v2-note'>Missions that launch automatically on a daily, weekly, or monthly cadence.</p>
          </div>
          <div className='mc-ts-actions'>
            <div style={{ minWidth: 220 }}>
              <McSearchField
                value={query}
                onChange={setQuery}
                placeholder='Search schedules…'
              />
            </div>
            <button type='button' className='mc-v2-btn is-sm' onClick={openNewModal}>
              <Plus size={14} aria-hidden='true' />
              New schedule
            </button>
          </div>
        </div>

        {loading && schedules.length === 0 ? (
          <div className='mc-v2-empty'>
            <CalendarClock size={20} aria-hidden='true' />
            <p className='mc-v2-note'>Loading schedules...</p>
          </div>
        ) : schedules.length === 0 ? (
          <div className='mc-v2-empty'>
            <CalendarClock size={20} aria-hidden='true' />
            <strong>No schedules yet</strong>
            <p className='mc-v2-note'>Create a daily or weekly workflow and it starts automatically.</p>
            <button type='button' className='mc-v2-btn is-primary is-sm' onClick={openNewModal}>
              <Plus size={14} aria-hidden='true' />
              New schedule
            </button>
          </div>
        ) : (
          <div className='mc-v2-page'>
            <section aria-label='Daily schedules' className='mc-ts-sched-list'>
              <div className='mc-v2-card-head'>
                <h3>Every day</h3>
                <span className='mc-v2-pill'>{dailySchedules.length}</span>
              </div>
              {dailySchedules.length === 0 ? (
                <p className='mc-v2-note'>No daily jobs match.</p>
              ) : (
                dailySchedules.map(renderScheduleRow)
              )}
            </section>

            <section aria-label='Weekly, monthly, and other schedules' className='mc-ts-sched-list'>
              <div className='mc-v2-card-head'>
                <h3>Weekly, monthly and other</h3>
                <span className='mc-v2-pill'>{periodicSchedules.length}</span>
              </div>
              {periodicSchedules.length === 0 ? (
                <p className='mc-v2-note'>No periodic jobs match.</p>
              ) : (
                periodicSchedules.map(renderScheduleRow)
              )}
            </section>
          </div>
        )}
      </article>

      {settings?.configuredList && (
        <article className='mc-v2-card'>
          <div className='mc-v2-card-head'>
            <div>
              <h2>Automatic kickoff proposals</h2>
              <p className='mc-v2-note'>
                Stage a proposal from the accepted Delivery checklist for owner approval.
              </p>
            </div>
            <button
              type='button'
              className={`mc-v2-btn is-sm ${settings.proposalList ? '' : 'is-primary'}`}
              disabled={busy}
              onClick={() =>
                void saveSchedule(
                  { action: 'destination', enabled: !settings.proposalList },
                  settings.proposalList ? 'Kickoff proposals disabled.' : 'Kickoff proposals enabled.'
                )
              }
            >
              {settings.proposalList
                ? `Disable for list ${settings.proposalList}`
                : `Enable for list ${settings.configuredList}`}
            </button>
          </div>
        </article>
      )}

      <TimersPanel refreshKey={timersRefreshKey} onOpenMission={onOpenWorkflow} />

      {modalOpen && (
        <div
          className='mc-ts-modal-backdrop'
          role='presentation'
          onClick={event => {
            if (event.target === event.currentTarget) setModalOpen(false)
          }}
        >
          <div className='mc-ts-modal' role='dialog' aria-modal='true' aria-labelledby='mc-ts-sched-modal-title'>
            <div className='mc-ts-modal-head'>
              <div>
                <span className='mc-v2-eyebrow'>Operating rhythm</span>
                <h2 id='mc-ts-sched-modal-title'>
                  {editingTemplate ? 'Edit schedule' : 'Create recurring schedule'}
                </h2>
              </div>
              <button
                type='button'
                className='mc-v2-icon-btn'
                onClick={() => setModalOpen(false)}
                aria-label='Close dialog'
              >
                <X size={16} aria-hidden='true' />
              </button>
            </div>

            <form className='mc-ts-form' onSubmit={event => void handleModalSubmit(event)}>
              <div className='mc-ts-form-row'>
                <label className='mc-ts-field'>
                  <span>Workflow</span>
                  <select
                    value={template}
                    disabled={Boolean(editingTemplate)}
                    onChange={event => setTemplate(event.target.value as SupportedWorkflow)}
                  >
                    {SUPPORTED_WORKFLOWS.map(wf => (
                      <option key={wf} value={wf}>
                        {humanizeWorkflow(wf)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className='mc-ts-field'>
                  <span>Cadence</span>
                  <select value={days} onChange={event => setDays(Number(event.target.value))}>
                    <option value={1}>Daily (every 1 day)</option>
                    <option value={7}>Weekly (every 7 days)</option>
                    <option value={30}>Monthly (every 30 days)</option>
                    {![1, 7, 30].includes(days) && <option value={days}>Every {days} days</option>}
                  </select>
                </label>
              </div>

              <label className='mc-ts-field'>
                <span>Next run (local time)</span>
                <input
                  type='datetime-local'
                  required
                  value={nextLocal}
                  onChange={event => setNextLocal(event.target.value)}
                />
              </label>

              <McToggleSwitch
                checked={enabledOnSave}
                label='Enable schedule immediately'
                onChange={setEnabledOnSave}
              />

              <div className='mc-ts-modal-foot'>
                <button type='button' className='mc-v2-btn' onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <button type='submit' className='mc-v2-btn is-primary' disabled={busy}>
                  {busy ? 'Saving...' : 'Save schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
