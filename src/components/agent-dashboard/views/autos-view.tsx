'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

import { Clock, LoaderCircle, Play, Plus } from 'lucide-react'
import { useReducedMotion } from 'motion/react'

import { sumValues, useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import {
  BadgePill,
  EmptyNotice,
  KpiCard,
  Modal,
  PageHeader,
  PillTabs,
  Ring,
  RunIcon,
  SearchField,
  Sparkline,
  ToggleSwitch
} from '../ui'

type AutosTab = 'rules' | 'schedules'

export function AutosView() {
  const dataset = useDataset()

  const {
    pausedAutos,
    automationLastRun,
    toggleAutomation,
    recordAutomationRun,
    pausedSchedules,
    scheduleLastRun,
    toggleSchedule,
    runScheduleNow,
    showToast
  } = useDashboard()

  const [tab, setTab] = useState<AutosTab>('rules')
  const [query, setQuery] = useState('')
  const [runningNames, setRunningNames] = useState<Set<string>>(() => new Set())
  const [newAutoOpen, setNewAutoOpen] = useState(false)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])
  const reduced = useReducedMotion()

  useEffect(() => {
    const activeTimers = timers.current

    return () => {
      for (const timer of activeTimers) clearTimeout(timer)
    }
  }, [])

  const activeCount = useMemo(
    () => dataset.automations.filter(auto => !pausedAutos.has(auto.name)).length,
    [dataset.automations, pausedAutos]
  )

  const weeklyAutoTotal = useMemo(
    () => sumValues(dataset.automations.map(auto => auto.weeklyWork)),
    [dataset.automations]
  )

  const averageScore = useMemo(
    () => Math.round(sumValues(dataset.automations.map(auto => auto.score)) / Math.max(dataset.automations.length, 1)),
    [dataset.automations]
  )

  const latestRun = useMemo(() => {
    const justNow = dataset.automations.find(auto => automationLastRun[auto.name] === 'Just now')

    if (justNow) return { label: justNow.name, time: 'Just now' }

    const defaultName = dataset.copy.autos.defaultLatestName

    return {
      label: defaultName,
      time:
        automationLastRun[defaultName]?.replace(' ago', '') ??
        dataset.copy.autos.defaultLatestFallbackTime
    }
  }, [automationLastRun, dataset.automations, dataset.copy.autos.defaultLatestFallbackTime, dataset.copy.autos.defaultLatestName])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()

    if (!q) return dataset.automations

    return dataset.automations.filter(auto => {
      const meta = dataset.automationMeta[auto.name]

      return `${auto.name} ${auto.deptName} ${meta?.trigger ?? ''} ${meta?.does ?? ''}`
        .toLowerCase()
        .includes(q)
    })
  }, [dataset.automationMeta, dataset.automations, query])

  const handleSampleRun = (name: string) => {
    if (runningNames.has(name)) return

    setRunningNames(prev => {
      const next = new Set(prev)

      next.add(name)

      return next
    })

    const delay = reduced ? 0 : 900

    const timer = setTimeout(() => {
      setRunningNames(prev => {
        const next = new Set(prev)

        next.delete(name)

        return next
      })
      recordAutomationRun(name)
    }, delay)

    timers.current.push(timer)
  }

  return (
    <div className="bfs-view">
      <PageHeader
        title="Automations"
        description={dataset.copy.autos.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={() => setNewAutoOpen(true)}>
              <Plus aria-hidden="true" />
              New automation
            </button>
          </div>
        }
      />

      <div className="bfs-kpis bfs-kpis-4">
        <KpiCard
          title="Automations"
          value={
            <>
              {activeCount}
              <small>/{dataset.automations.length}</small>
            </>
          }
          detail={dataset.copy.autos.totalDetail}
        />
        <KpiCard
          title="Hand-offs this week"
          value={weeklyAutoTotal}
          detail={`${dataset.weekTotal} with AI agents`}
          visual={<Sparkline values={dataset.perDay} bars />}
        />
        <KpiCard
          title="Right first time"
          value={`${averageScore}%`}
          detail={`Average of all ${dataset.automations.length} built`}
          visual={
            <Ring
              value={averageScore}
              label="right first time"
              color={dataset.canvasTheme.olive}
              size={56}
              showPercent
            />
          }
        />
        <KpiCard title="Last run" value={latestRun.time} detail={latestRun.label} />
      </div>

      <div className="bfs-tools flex-wrap">
        <PillTabs
          options={[
            { id: 'rules' as const, label: `Event-Driven Rules (${dataset.automations.length})` },
            { id: 'schedules' as const, label: `Always-On Schedules (${dataset.brain.schedules.length})` }
          ]}
          value={tab}
          onChange={setTab}
          layoutId={`bfs-autos-tab-${dataset.id}`}
          ariaLabel="Automation mode"
        />
        {tab === 'rules' && (
          <SearchField value={query} onChange={setQuery} placeholder="Search automations" />
        )}
      </div>

      {tab === 'rules' ? (
        <section className="bfs-card overflow-hidden">
          {filtered.length === 0 ? (
            <EmptyNotice text="Nothing matches that." />
          ) : (
            <div className="bfs-tbl" style={{ '--c': '1.5fr 1.9fr .7fr .9fr auto' } as CSSProperties}>
              <div className="bfs-tr bfs-th">
                <span>When this happens</span>
                <span>It does this</span>
                <span>Status</span>
                <span>Last run</span>
                <span>On or off</span>
              </div>
              {filtered.map(auto => {
                const meta = dataset.automationMeta[auto.name]
                const paused = pausedAutos.has(auto.name)
                const running = runningNames.has(auto.name)
                const lastRunText = automationLastRun[auto.name] ?? meta?.lastRun ?? 'Today'

                return (
                  <div key={auto.id} className="bfs-tr">
                    <div className="bfs-who">
                      <span className="bfs-ic bfs-ic-soft">
                        <RunIcon name={auto.icon} />
                      </span>
                      <span className="bfs-mid">
                        <b>{auto.name}</b>
                        <span>{meta?.trigger ?? auto.does}</span>
                      </span>
                    </div>
                    <span className="bfs-x">{meta?.does ?? auto.does}</span>
                    <BadgePill tone={paused ? 'n' : 'g'}>{paused ? 'Paused' : 'Active'}</BadgePill>
                    <span className="bfs-x bfs-tn">{lastRunText}</span>
                    <span className="bfs-ctl">
                      <ToggleSwitch
                        label={`Toggle ${auto.name}`}
                        checked={!paused}
                        onToggle={() => toggleAutomation(auto.name)}
                      />
                      <button
                        type="button"
                        className={`bfs-sm ${running ? 'bfs-spin opacity-70' : ''}`}
                        disabled={running}
                        onClick={() => handleSampleRun(auto.name)}
                      >
                        {running ? (
                          <>
                            <LoaderCircle aria-hidden="true" />
                            Running
                          </>
                        ) : (
                          <>
                            <Play aria-hidden="true" />
                            Run
                          </>
                        )}
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="bfs-card overflow-hidden">
          <div className="bfs-tbl bfs-tbl-stack" style={{ '--c': '1.4fr 1.8fr .7fr .95fr auto' } as CSSProperties}>
            <div className="bfs-tr bfs-th">
              <span>Schedule</span>
              <span>What it runs</span>
              <span>Status</span>
              <span>Next / Last</span>
              <span>On or off</span>
            </div>
            {dataset.brain.schedules.map(schedule => {
              const paused = pausedSchedules.has(schedule.id)
              const lastRunText = scheduleLastRun[schedule.id] ?? schedule.lastRun

              return (
                <div key={schedule.id} className="bfs-tr">
                  <div className="bfs-who">
                    <span className="bfs-ic bfs-ic-soft">
                      <Clock aria-hidden="true" />
                    </span>
                    <span className="bfs-mid">
                      <b>{schedule.name}</b>
                      <span>
                        {schedule.cadence} · <code>{schedule.cron}</code>
                      </span>
                    </span>
                  </div>
                  <span className="bfs-x bfs-x-keep">{schedule.does}</span>
                  <BadgePill tone={paused ? 'n' : 'g'}>{paused ? 'Paused' : 'Active'}</BadgePill>
                  <span className="bfs-x bfs-x-keep bfs-tn">
                    {schedule.nextRun}
                    <br />
                    <small className="text-[var(--bfs-text-muted)]">Last: {lastRunText}</small>
                  </span>
                  <span className="bfs-ctl">
                    <ToggleSwitch
                      label={`Toggle ${schedule.name}`}
                      checked={!paused}
                      onToggle={() => toggleSchedule(schedule.id)}
                    />
                    <button
                      type="button"
                      className="bfs-sm"
                      onClick={() => runScheduleNow(schedule.id)}
                    >
                      <Play aria-hidden="true" />
                      Run now
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <Modal
        open={newAutoOpen}
        onClose={() => setNewAutoOpen(false)}
        title="Add a deterministic automation (sample preview)"
        description={dataset.sampleNotice}
        footer={
          <button
            type="button"
            className="bfs-btn"
            onClick={() => {
              setNewAutoOpen(false)
              showToast('New deterministic rules are deployed in n8n after review.')
            }}
          >
            Got it
          </button>
        }
      >
        <div className="space-y-3 text-sm text-[var(--bfs-text)]">
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-3.5">
            <b className="text-[var(--bfs-ink)]">1. Trigger</b>
            <p className="mt-1">Choose an event (new request, draft ready, form received) or an always-on cron schedule.</p>
          </div>
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-3.5">
            <b className="text-[var(--bfs-ink)]">2. Fixed rule check</b>
            <p className="mt-1">Run deterministic math, policy, date, or deduplication checks in n8n with zero model guessing.</p>
          </div>
          <div className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-surface)] p-3.5">
            <b className="text-[var(--bfs-ink)]">3. Approval gate</b>
            <p className="mt-1">Pause for {dataset.ownerLabel} sign-off before anything external is sent or filed.</p>
          </div>
        </div>
      </Modal>
    </div>
  )
}
