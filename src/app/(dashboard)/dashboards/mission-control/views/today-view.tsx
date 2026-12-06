'use client'

import { useMemo } from 'react'

import { Activity, AlertTriangle, CheckCircle2, Cpu, Layers, ShieldCheck } from 'lucide-react'

import { missionAssignees } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'

import { LiveMissions } from '../live-missions'
import { useMissionControl } from '../mission-control-context'
import {
  DotMatrixChart,
  MicroBarSparkline,
  RadialGauge,
  SplineTrendChart,
  TickProgressBar,
  type ChartTone,
  type DotColumn
} from '../telemetry-charts'

export type TodayViewProps = { overview: MissionControlOverview | null; connection: string }

const deptShortNames: Record<string, string> = {
  nash: 'CoS',
  miku: 'Exec',
  'sales-revenue-ops': 'Sales',
  'delivery-client-ops': 'Deliv',
  'finance-back-office': 'Fin',
  marketing: 'Mktg',
  'client-success': 'CS',
  'engineering-data': 'Eng',
  qa: 'QA',
  operations: 'Ops'
}

export function TodayView({ connection, overview }: TodayViewProps) {
  const { missionsData, runtime, runtimeUnavailable, actionsInbox, pendingActionsCount } = useMissionControl()

  const profiles = runtime?.profiles ?? []
  const maxConcurrent = runtime?.maxConcurrent ?? runtime?.settings?.maxConcurrent ?? 2
  const activeCount = profiles.reduce((sum, item) => sum + item.active.length, 0)
  const readyProfiles = profiles.filter(p => p.lastCheck === 'ready').length
  const totalProfiles = profiles.length || missionAssignees.length

  const missions = missionsData?.missions ?? []
  const allAssignments = missions.flatMap(m => m.assignments.map(a => ({ ...a, mission: m })))
  const totalTasks = allAssignments.length
  const acceptedTasks = allAssignments.filter(a => a.status === 'accepted').length
  const submittedTasks = allAssignments.filter(a => a.status === 'submitted').length
  const blockedTasks = allAssignments.filter(a => a.status === 'blocked' || a.status === 'returned').length
  const inProgressTasks = allAssignments.filter(a => a.status === 'in_progress' || a.status === 'ready').length
  const openMissions = missions.filter(m => !['completed', 'canceled'].includes(m.status)).length

  const completionPct = totalTasks ? Math.round((acceptedTasks / totalTasks) * 1000) / 10 : 0
  const agentExecutionPct =
    activeCount > 0
      ? Math.min(100, Math.round((activeCount / Math.max(1, maxConcurrent)) * 1000) / 10)
      : totalProfiles
        ? Math.round((readyProfiles / totalProfiles) * 1000) / 10
        : 0

  const reviewedCount = acceptedTasks + submittedTasks
  const verificationPct =
    reviewedCount > 0
      ? Math.round(((acceptedTasks + (pendingActionsCount === 0 ? submittedTasks * 0.5 : 0)) / Math.max(1, totalTasks)) * 1000) / 10
      : 0

  // 7-day spline series from real audit events
  const { dayLabels, eventSeries, completedSeries } = useMemo(() => {
    const days: { key: string; label: string; total: number; accepted: number }[] = []
    const now = new Date()

    for (let i = 6; i >= 0; i--) {
      const d = new Date(now)

      d.setDate(now.getDate() - i)
      const key = d.toISOString().slice(0, 10)
      const label = d.toLocaleDateString('en-US', { weekday: 'short' })

      days.push({ key, label, total: 0, accepted: 0 })
    }

    const byKey = new Map(days.map(d => [d.key, d]))

    for (const m of missions) {
      for (const e of m.audit) {
        const dayKey = e.createdAt.slice(0, 10)
        const bucket = byKey.get(dayKey)

        if (bucket) {
          bucket.total += 1
          if (e.action === 'accept' || e.action === 'hermes_submitted') bucket.accepted += 1
        }
      }
    }

    return {
      dayLabels: days.map(d => d.label),
      eventSeries: days.map(d => d.total),
      completedSeries: days.map(d => d.accepted)
    }
  }, [missions])

  // Department dot-matrix columns
  const dotColumns: DotColumn[] = useMemo(() => {
    return missionAssignees.slice(0, 9).map(dept => {
      const deptTasks = allAssignments.filter(a => a.assignee === dept.id)
      const dots: ChartTone[] = deptTasks.map(a => {
        if (a.status === 'accepted') return 'ok'
        if (a.status === 'blocked' || a.status === 'returned') return 'warn'
        if (a.status === 'in_progress' || a.status === 'submitted' || a.status === 'ready') return 'accent'

        return 'muted'
      })

      return {
        label: deptShortNames[dept.id] || dept.id.slice(0, 4),
        fullLabel: dept.department,
        dots
      }
    })
  }, [allAssignments])

  const missionSizes = missions.slice(0, 14).map(m => m.assignments.length)
  const connectors = actionsInbox?.connectors ?? []
  const enabledConnectors = connectors.filter(c => c.enabled).length
  const totalConnectors = connectors.length || 8
  const activeRatioPct = Math.round((activeCount / Math.max(1, maxConcurrent)) * 100)
  const connectorRatioPct = Math.round((enabledConnectors / Math.max(1, totalConnectors)) * 100)

  const dailyTokenBudget = runtime?.dailyTokenBudget ?? runtime?.settings?.dailyTokenBudget
  const dailyCostBudget = runtime?.dailyCostBudgetUsd ?? runtime?.settings?.dailyCostBudgetUsd

  return (
    <div className='mc-bento'>
      {/* Top Row: 3 Radial Gauge Cards */}
      <section className='mc-bento-gauges' aria-label='Key operational gauges'>
        <article className='mc-panel mc-bento-card mc-gauge-card'>
          <header className='mc-bento-head'>
            <span>Mission Completion</span>
            <CheckCircle2 size={16} aria-hidden='true' />
          </header>
          <p className='mc-bento-meta'>
            <span>{acceptedTasks} accepted</span>
            <span>{openMissions} open missions</span>
          </p>
          <RadialGauge value={completionPct} tone='ok' label='Mission Completion' />
        </article>

        <article className='mc-panel mc-bento-card mc-gauge-card'>
          <header className='mc-bento-head'>
            <span>Agent Readiness &amp; Execution</span>
            <Cpu size={16} aria-hidden='true' />
          </header>
          <p className='mc-bento-meta'>
            <span>{activeCount} running</span>
            <span>
              {readyProfiles}/{totalProfiles} profiles ready
            </span>
          </p>
          <RadialGauge
            value={agentExecutionPct}
            tone='accent'
            label='Agent Readiness and Execution'
            sublabel={activeCount > 0 ? `${activeCount}/${maxConcurrent} slots` : 'standby'}
          />
        </article>

        <article className='mc-panel mc-bento-card mc-gauge-card'>
          <header className='mc-bento-head'>
            <span>Verification &amp; Review</span>
            <ShieldCheck size={16} aria-hidden='true' />
          </header>
          <p className='mc-bento-meta'>
            <span>{submittedTasks} awaiting review</span>
            <span>{blockedTasks} blocked</span>
          </p>
          <RadialGauge
            value={verificationPct}
            tone='warn'
            label='Verification and Review'
            sublabel={`${pendingActionsCount ?? 0} approvals`}
          />
        </article>
      </section>

      {/* Middle Row: Hero Tasks Card + 7-Day Spline + Department Dot Matrix */}
      <section className='mc-bento-mid' aria-label='Company throughput and distribution'>
        <article className='mc-panel mc-bento-card mc-hero-metric-card'>
          <header className='mc-bento-head'>
            <span>Total Assignments</span>
            <Layers size={16} aria-hidden='true' />
          </header>
          <div className='mc-hero-stat'>
            <strong>{totalTasks}</strong>
            <span className='mc-pill' data-tone='ok'>
              {acceptedTasks} accepted
            </span>
          </div>
          <MicroBarSparkline values={missionSizes} tone='ok' />
          <div className='mc-hero-gauge-wrap'>
            <RadialGauge value={completionPct} tone='ok' size={196} label='Overall completion' sublabel='overall' />
          </div>
        </article>

        <article className='mc-panel mc-bento-card mc-spline-card'>
          <header className='mc-bento-head'>
            <span>Task Activity (7 Days)</span>
            <Activity size={16} aria-hidden='true' />
          </header>
          <div className='mc-hero-stat'>
            <strong>{eventSeries.reduce((a, b) => a + b, 0)}</strong>
            <span className='mc-bento-sub'>events · {completedSeries.reduce((a, b) => a + b, 0)} submissions</span>
          </div>
          <SplineTrendChart series={eventSeries} secondarySeries={completedSeries} labels={dayLabels} />
        </article>

        <article className='mc-panel mc-bento-card mc-matrix-card'>
          <header className='mc-bento-head'>
            <span>Department Distribution</span>
            <span className='mc-pill' data-tone='neutral'>
              {totalProfiles} depts
            </span>
          </header>
          <div className='mc-hero-stat'>
            <strong>{totalTasks ? Math.round(((acceptedTasks + inProgressTasks) / totalTasks) * 100) : 0}%</strong>
            <span className='mc-bento-sub'>healthy workload</span>
          </div>
          <DotMatrixChart columns={dotColumns} />
          <footer className='mc-matrix-legend'>
            <div>
              <strong>{acceptedTasks}</strong>
              <span>
                <i className='mc-dot' data-tone='ok' /> Done
              </span>
            </div>
            <div>
              <strong>{inProgressTasks}</strong>
              <span>
                <i className='mc-dot' data-tone='accent' /> Active
              </span>
            </div>
            <div>
              <strong>{submittedTasks}</strong>
              <span>
                <i className='mc-dot' data-tone='accent' /> Review
              </span>
            </div>
            <div>
              <strong>{blockedTasks}</strong>
              <span>
                <i className='mc-dot' data-tone='warn' /> Blocked
              </span>
            </div>
          </footer>
        </article>
      </section>

      {/* Bottom Row: Resource Allocation + Needs You Triage Queue */}
      <section className='mc-bento-bottom' aria-label='Resource allocation and owner triage'>
        <div className='mc-bento-col-left'>
          <article className='mc-panel mc-bento-card'>
            <header className='mc-bento-head'>
              <span>Resource &amp; App Allocation</span>
              <span className='mc-status' data-live={overview?.source === 'hermes' && !overview.stale} role='status'>
                <span aria-hidden='true' /> {connection}
              </span>
            </header>
            {runtime?.dispatchPaused && (
              <p className='mc-live-alert'>
                <AlertTriangle size={14} aria-hidden='true' /> Dispatch is paused in Settings.
              </p>
            )}
            <div className='mc-tick-list'>
              <TickProgressBar
                label='Concurrent Worker Slots'
                valueLabel={`${activeCount} / ${maxConcurrent}`}
                pct={activeRatioPct}
                tone='accent'
              />
              <TickProgressBar
                label='Connected n8n Apps'
                valueLabel={`${enabledConnectors} / ${totalConnectors} enabled`}
                pct={connectorRatioPct}
                tone='ok'
              />
              <TickProgressBar
                label='Daily Token Budget'
                valueLabel={dailyTokenBudget ? `${dailyTokenBudget.toLocaleString()} max` : 'Uncapped'}
                pct={dailyTokenBudget ? 45 : 18}
                tone='warn'
              />
              <TickProgressBar
                label='Daily Cost Cap'
                valueLabel={dailyCostBudget ? `$${dailyCostBudget.toFixed(2)} USD` : 'Uncapped'}
                pct={dailyCostBudget ? 40 : 14}
                tone='ok'
              />
            </div>

            <div className='mc-agents-strip'>
              <div className='mc-agents-strip-head'>
                <span>Department Agents</span>
                <small>{runtimeUnavailable ? 'Worker offline' : `${readyProfiles} ready`}</small>
              </div>
              <div className='mc-agents-pill-grid'>
                {(profiles.length ? profiles : missionAssignees.map(a => ({ profile: a.id, lastCheck: null, active: [] }))).map(
                  item => {
                    const dept = missionAssignees.find(a => a.id === item.profile)
                    const busy = item.active.length > 0
                    const tone = busy ? 'accent' : item.lastCheck === 'ready' ? 'ok' : 'warn'

                    return (
                      <span key={item.profile} className='mc-agent-chip' title={dept?.department || item.profile}>
                        <i className='mc-dot' data-tone={tone} aria-hidden='true' />
                        <span>{deptShortNames[item.profile] || item.profile}</span>
                      </span>
                    )
                  }
                )}
              </div>
            </div>
          </article>
        </div>

        <div className='mc-bento-col-right'>
          <LiveMissions view='today' />
        </div>
      </section>
    </div>
  )
}
