'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'

import { CalendarClock, Pause, Pencil, Play, Plus, RefreshCw, X, Zap } from 'lucide-react'

import { formatCountdown, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { MissionTemplate } from '@/lib/mission-control/missions'
import type { View } from '@/lib/mission-control/views'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { AlwaysOnSettingsPanel } from '../components/always-on-settings'
import { AutomationFlowCards } from '../components/automation-flow-cards'
import { CronTimeline, type CronScheduleItem } from '../components/cron-timeline'
import { IntakeKeysPanel } from '../components/intake-keys-panel'
import { TimersPanel } from '../components/timers-panel'
import { useMissionControl } from '../mission-control-context'
import { RoutingSettings } from '../routing-settings'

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
  return template.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase())
}

function toLocalDateTimeInput(iso?: string): string {
  const date = iso && Number.isFinite(Date.parse(iso)) ? new Date(iso) : new Date(Date.now() + 86_400_000)
  const pad = (n: number) => String(n).padStart(2, '0')

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function ScheduleView({ onNavigate }: { onNavigate?: (v: View) => void }) {
  const { missionsData, submitMissionCommand, selectMission, busy: missionBusy } = useMissionControl()
  const [settings, setSettings] = useState<OperationsSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [runningTemplate, setRunningTemplate] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [nowMs, setNowMs] = useState(0)

  // Modal state for + New Schedule / Edit Schedule
  const [modalOpen, setModalOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<string | null>(null)
  const [template, setTemplate] = useState<SupportedWorkflow>('founder_brief')
  const [days, setDays] = useState<number>(1)
  const [nextLocal, setNextLocal] = useState<string>('')
  const [enabledOnSave, setEnabledOnSave] = useState(true)

  const requestOperations = useCallback(async (body?: object): Promise<OperationsSettings> => {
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

    const data = await response.json().catch(() => ({}))

    if (!response.ok) {
      throw new Error(data.error || 'Operating schedule service is unavailable.')
    }

    return data as OperationsSettings
  }, [])

  const loadSchedules = useCallback(async () => {
    try {
      const data = await requestOperations()

      setSettings(data)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load schedules.')
    } finally {
      setLoading(false)
    }
  }, [requestOperations])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads on mount; state changes once the request answers
    void loadSchedules()
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [loadSchedules])

  const openMissionInTasks = useCallback(
    (missionId: string) => {
      selectMission(missionId)
      if (onNavigate) onNavigate('tasks')
      else window.dispatchEvent(new CustomEvent('mc-navigate', { detail: 'tasks' }))
      window.setTimeout(() => window.dispatchEvent(new Event('mc-open-missions-tab')), 40)
    },
    [onNavigate, selectMission]
  )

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

      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save schedule.')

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

    setNotice(`Triggered ${humanizeWorkflow(schedule.template)} mission now.`)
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

  async function handleModalSubmit(event: React.FormEvent) {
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

  const dailySchedules = useMemo(() => schedules.filter(s => s.cadence_days <= 1), [schedules])
  const periodicSchedules = useMemo(() => schedules.filter(s => s.cadence_days > 1), [schedules])

  const historyByTemplate = useMemo(() => {
    const missions = missionsData?.missions ?? []
    const todayUtc = new Date(nowMs)
    const dayKeys: string[] = []

    for (let offset = 13; offset >= 0; offset--) {
      const d = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate() - offset))

      dayKeys.push(d.toISOString().slice(0, 10))
    }

    return (tpl: string) => {
      const matching = missions.filter(m => m.template === tpl)

      return dayKeys.map(dayKey => {
        const dayMissions = matching.filter(m => m.createdAt.slice(0, 10) === dayKey)

        if (dayMissions.length === 0) return { dayKey, tone: 'idle' as const, height: 8, count: 0 }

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
          height: Math.min(20, 10 + dayMissions.length * 4),
          count: dayMissions.length
        }
      })
    }
  }, [missionsData, nowMs])

  function renderScheduleCard(schedule: CronScheduleItem) {
    const isDaily = schedule.cadence_days <= 1
    const tone = !schedule.enabled ? 'paused' : isDaily ? 'daily' : 'periodic'
    const isTriggering = runningTemplate === schedule.template
    const bars14 = historyByTemplate(schedule.template)

    return (
      <article
        key={schedule.template}
        className='mc-sched-card'
        data-tone={tone}
      >
        <div className='mc-sched-card-main'>
          <div className='mc-sched-card-top'>
            <div className='mc-sched-card-title-row'>
              <h3 className='mc-sched-card-title'>{humanizeWorkflow(schedule.template)}</h3>
              <span className={`mc-sched-status ${schedule.enabled ? 'is-active' : 'is-paused'}`}>
                {schedule.enabled ? 'Active' : 'Paused'}
              </span>
              <span className='mc-sched-cadence'>
                {isDaily ? 'Daily' : schedule.cadence_days === 30 ? 'Monthly' : `Every ${schedule.cadence_days}d`}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className='mc-sched-bars-14' aria-label='14-day run history'>
                {bars14.map(bar => (
                  <span
                    key={bar.dayKey}
                    className='mc-sched-bar-day'
                    data-tone={bar.tone}
                    style={{ height: `${bar.height}px` }}
                    title={`${bar.dayKey}: ${bar.count} run${bar.count === 1 ? '' : 's'}`}
                  />
                ))}
              </div>
              <span className='mc-sched-countdown'>
                {schedule.enabled ? formatCountdown(schedule.next_at, nowMs) : 'Paused'}
              </span>
            </div>
          </div>

          <div className='mc-sched-meta'>
            <span>
              Next: <time dateTime={schedule.next_at}>{formatStamp(schedule.next_at)}</time>
            </span>
            {schedule.last_at && (
              <span>Last run: {relativeTimeShort(schedule.last_at, nowMs)}</span>
            )}
            {schedule.last_mission && (
              <button
                type='button'
                className='mc-sched-mission-link'
                onClick={() => openMissionInTasks(schedule.last_mission as string)}
              >
                Last mission
              </button>
            )}
          </div>
        </div>

        <div className='mc-sched-actions'>
          <button
            type='button'
            className='mc-ops-ghost-btn mc-ops-btn-sm'
            disabled={busy || missionBusy || isTriggering}
            onClick={() => void handleRunNow(schedule)}
            title='Launch this workflow immediately'
          >
            <Zap size={14} aria-hidden='true' />
            {isTriggering ? 'Running…' : 'Run now'}
          </button>

          <button
            type='button'
            className='mc-ops-ghost-btn mc-ops-btn-sm'
            disabled={busy}
            onClick={() => openEditModal(schedule)}
            title='Edit cadence or next run'
          >
            <Pencil size={14} aria-hidden='true' />
            Edit
          </button>

          <button
            type='button'
            className={`mc-ops-btn-sm ${schedule.enabled ? 'mc-ops-ghost-btn' : 'mc-ops-primary-btn'}`}
            disabled={busy}
            onClick={() =>
              void saveSchedule(
                {
                  action: 'schedule',
                  template: schedule.template,
                  days: schedule.cadence_days,
                  nextAt: schedule.next_at,
                  enabled: !schedule.enabled
                },
                `${humanizeWorkflow(schedule.template)} ${schedule.enabled ? 'paused' : 'resumed'}.`
              )
            }
          >
            {schedule.enabled ? (
              <>
                <Pause size={14} aria-hidden='true' />
                Pause
              </>
            ) : (
              <>
                <Play size={14} aria-hidden='true' />
                Enable
              </>
            )}
          </button>
        </div>
      </article>
    )
  }

  return (
    <section className='mc-ops-view' aria-label='Cron Calendar and Schedule'>
      <header className='mc-page-head'>
        <div>
          <h1>Schedule</h1>
          <p>
            {stats.total === 0
              ? 'Nothing runs on a schedule yet'
              : [
                  `${stats.activeCount} running`,
                  stats.pausedCount ? `${stats.pausedCount} paused` : null,
                  stats.nextRunIso ? `next ${formatCountdown(stats.nextRunIso, nowMs)}` : null
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </p>
        </div>

        <div className='mc-page-actions'>
          <button
            type='button'
            className='mc-btn-ghost'
            disabled={loading || busy}
            onClick={() => void loadSchedules()}
          >
            <RefreshCw size={15} aria-hidden='true' />
            Refresh
          </button>
          <button type='button' className='mc-btn-secondary' onClick={openNewModal}>
            <Plus size={16} aria-hidden='true' />
            New schedule
          </button>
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

      {schedules.length > 0 && <CronTimeline schedules={schedules} nowMs={nowMs} />}

      {loading && schedules.length === 0 ? (
        <div className='mc-ops-card mc-ops-empty'>
          <CalendarClock size={22} aria-hidden='true' />
          <p>Loading schedules…</p>
        </div>
      ) : schedules.length === 0 ? (
        <div className='mc-ops-card mc-ops-empty'>
          <CalendarClock size={22} aria-hidden='true' />
          <h3>No schedules yet</h3>
          <p>Set a daily or weekly mission and it starts on its own.</p>
          <button type='button' className='mc-ops-primary-btn' onClick={openNewModal}>
            <Plus size={16} aria-hidden='true' />
            New Schedule
          </button>
        </div>
      ) : (
        <div className='mc-sched-groups'>
          <section className='mc-sched-group' aria-label='Daily schedules'>
            <div className='mc-sched-group-head'>
              <h2>Every day</h2>
              <span className='mc-sched-group-count'>{dailySchedules.length}</span>
            </div>
            {dailySchedules.length === 0 ? (
              <p className='mc-ops-muted-note'>No daily jobs configured.</p>
            ) : (
              <div className='mc-sched-list'>{dailySchedules.map(renderScheduleCard)}</div>
            )}
          </section>

          <section className='mc-sched-group' aria-label='Periodic and weekly schedules'>
            <div className='mc-sched-group-head'>
              <h2>Weekly, monthly and other</h2>
              <span className='mc-sched-group-count'>{periodicSchedules.length}</span>
            </div>
            {periodicSchedules.length === 0 ? (
              <p className='mc-ops-muted-note'>No periodic jobs configured.</p>
            ) : (
              <div className='mc-sched-list'>{periodicSchedules.map(renderScheduleCard)}</div>
            )}
          </section>
        </div>
      )}

      <TimersPanel
        refreshKey={missionsData?.missions.map(m => `${m.id}:${m.version}`).join(',') ?? ''}
        onOpenMission={openMissionInTasks}
      />

      <details className='mc-fold aos-card'>
        <summary>Always-on settings and your rules</summary>
        <AlwaysOnSettingsPanel />
      </details>

      <details className='mc-fold aos-card'>
        <summary>Who plans the work</summary>
        <RoutingSettings />
      </details>

      <details className='mc-fold aos-card'>
        <summary>Keys for apps that send events in</summary>
        <IntakeKeysPanel />
      </details>

      <details className='mc-fold aos-card'>
        <summary>Connected n8n apps</summary>
        <AutomationFlowCards
          layout='grid'
          onViewRuns={
            onNavigate
              ? () => {
                  onNavigate('tasks')
                  window.setTimeout(() => window.dispatchEvent(new Event('mc-open-approvals-tab')), 40)
                }
              : undefined
          }
        />
      </details>

      {settings?.configuredList && (
        <section className='mc-ops-card mc-sched-proposals' aria-label='Automatic kickoff proposals'>
          <div>
            <h3>Automatic kickoff proposals</h3>
            <p className='mc-ops-muted-note'>
              Stage a proposal from the accepted Delivery checklist for owner approval.
            </p>
          </div>
          <button
            type='button'
            className='mc-ops-ghost-btn'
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
        </section>
      )}

      {modalOpen && (
        <div
          className='mc-ops-modal-backdrop'
          role='presentation'
          onClick={event => {
            if (event.target === event.currentTarget) setModalOpen(false)
          }}
        >
          <div
            className='mc-ops-modal'
            role='dialog'
            aria-modal='true'
            aria-labelledby='mc-sched-modal-title'
          >
            <div className='mc-ops-modal-head'>
              <div>
                <span className='mc-ops-eyebrow'>Operating Rhythm</span>
                <h2 id='mc-sched-modal-title'>
                  {editingTemplate ? 'Edit schedule' : 'Create recurring schedule'}
                </h2>
              </div>
              <button
                type='button'
                className='mc-ops-icon-btn'
                onClick={() => setModalOpen(false)}
                aria-label='Close dialog'
              >
                <X size={16} aria-hidden='true' />
              </button>
            </div>

            <form className='mc-ops-form' onSubmit={handleModalSubmit}>
              <div className='mc-ops-form-row'>
                <label className='mc-ops-field'>
                  <span>Workflow</span>
                  <select
                    value={template}
                    disabled={Boolean(editingTemplate)}
                    onChange={e => setTemplate(e.target.value as SupportedWorkflow)}
                  >
                    {SUPPORTED_WORKFLOWS.map(wf => (
                      <option key={wf} value={wf}>
                        {humanizeWorkflow(wf)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className='mc-ops-field'>
                  <span>Cadence</span>
                  <select value={days} onChange={e => setDays(Number(e.target.value))}>
                    <option value={1}>Daily (every 1 day)</option>
                    <option value={7}>Weekly (every 7 days)</option>
                    <option value={30}>Monthly (every 30 days)</option>
                    {![1, 7, 30].includes(days) && <option value={days}>Every {days} days</option>}
                  </select>
                </label>
              </div>

              <label className='mc-ops-field'>
                <span>Next run (local time)</span>
                <input
                  type='datetime-local'
                  required
                  value={nextLocal}
                  onChange={e => setNextLocal(e.target.value)}
                />
              </label>

              <label className='mc-ops-check'>
                <input
                  type='checkbox'
                  checked={enabledOnSave}
                  onChange={e => setEnabledOnSave(e.target.checked)}
                />
                <span>Enable schedule immediately</span>
              </label>

              <div className='mc-ops-modal-foot'>
                <button
                  type='button'
                  className='mc-ops-ghost-btn'
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type='submit' className='mc-ops-primary-btn' disabled={busy}>
                  {busy ? 'Saving…' : 'Save Schedule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
