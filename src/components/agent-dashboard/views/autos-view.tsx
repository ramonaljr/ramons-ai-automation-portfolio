'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'

import { LoaderCircle, Play, Plus } from 'lucide-react'
import { useReducedMotion } from 'motion/react'

import { sumValues, useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import {
  BadgePill,
  EmptyNotice,
  KpiCard,
  PageHeader,
  Ring,
  RunIcon,
  SearchField,
  Sparkline,
  ToggleSwitch
} from '../ui'

export function AutosView() {
  const dataset = useDataset()

  const { pausedAutos, automationLastRun, toggleAutomation, recordAutomationRun, showToast } =
    useDashboard()

  const [query, setQuery] = useState('')
  const [runningNames, setRunningNames] = useState<Set<string>>(() => new Set())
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
            <button type="button" className="bfs-btn" onClick={() => showToast(dataset.sampleNotice)}>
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

      <div className="bfs-tools">
        <SearchField value={query} onChange={setQuery} placeholder="Search automations" />
      </div>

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
    </div>
  )
}
