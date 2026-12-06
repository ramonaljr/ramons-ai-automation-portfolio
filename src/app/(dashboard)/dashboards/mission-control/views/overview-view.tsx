'use client'

import { useMemo } from 'react'

import { Activity, ArrowRight, Cpu, Layers, Radio, ShieldCheck, Sparkles, Zap } from 'lucide-react'

import { computeAgentOsSummary, formatCompactNumber, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'

import { AgentRadar } from '../components/agent-radar'
import { useMissionControl } from '../mission-control-context'
import { SplineTrendChart } from '../telemetry-charts'

export function OverviewView({
  overview,
  connection,
  onNavigate
}: {
  overview: MissionControlOverview | null
  connection: string
  onNavigate: (v: View) => void
}) {
  const { missionsData, runtime, runtimeUnavailable } = useMissionControl()

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview }),
    [missionsData, runtime, overview]
  )

  const missions = missionsData?.missions ?? []

  const activeDirective =
    missions.find(m => m.status === 'in_progress') ??
    missions.find(m => !['completed', 'canceled'].includes(m.status)) ??
    null

  const maxConcurrent = Math.max(1, runtime?.maxConcurrent ?? runtime?.settings?.maxConcurrent ?? 2)
  const concurrencyPct = Math.min(100, Math.round((summary.activeRunsCount / maxConcurrent) * 100))
  const totalCollectives = Math.max(1, summary.collectives.length)

  const readinessPct = Math.min(
    100,
    Math.round(((summary.activeAgents + summary.idleAgents) / totalCollectives) * 100)
  )

  const openMissionsCount = missions.filter(m => !['completed', 'canceled'].includes(m.status)).length
  const activeMissionsPct = missions.length > 0 ? Math.min(100, Math.round((openMissionsCount / missions.length) * 100)) : 0

  const healthBars = [
    {
      label: 'Concurrency',
      valueLabel: `${summary.activeRunsCount}/${maxConcurrent} slots`,
      pct: concurrencyPct,
      tone: 'ok' as const
    },
    {
      label: 'Readiness',
      valueLabel: `${readinessPct}% collective`,
      pct: readinessPct,
      tone: 'accent' as const
    },
    {
      label: 'Active Missions',
      valueLabel: `${openMissionsCount} open`,
      pct: activeMissionsPct,
      tone: 'warn' as const
    }
  ]

  const inlineCounters = [
    { label: 'Queue', value: summary.queueCount },
    { label: 'Active Runs', value: summary.activeRunsCount },
    { label: 'Errors', value: summary.errorCount, warn: summary.errorCount > 0 },
    { label: 'Today', value: summary.todayCount },
    { label: 'Heartbeat', value: summary.uptimeLabel }
  ]

  const kpis = [
    {
      id: 'integrity',
      label: 'Integrity',
      value: `${summary.integrityPct}%`,
      sub: 'Accepted vs blocked',
      tone: 'ok',
      icon: ShieldCheck
    },
    {
      id: 'runs',
      label: 'Agent Runs',
      value: formatCompactNumber(summary.totalRuns),
      sub: 'Total collective runs',
      tone: 'accent',
      icon: Cpu
    },
    {
      id: 'events',
      label: 'Audit Events',
      value: formatCompactNumber(summary.totalEvents),
      sub: 'Mission trail entries',
      tone: 'info',
      icon: Activity
    },
    {
      id: 'tokens',
      label: 'Tokens In',
      value: formatCompactNumber(summary.tokensIn),
      sub: 'Prompt volume served',
      tone: 'warn',
      icon: Sparkles
    },
    {
      id: 'cache',
      label: 'Cache Hits',
      value: formatCompactNumber(summary.cacheHits),
      sub: 'Context tokens reused',
      tone: 'purple',
      icon: Zap
    }
  ]

  return (
    <div className='aos-overview'>
      {/* Top Telemetry Hero */}
      <section className='aos-hero' aria-label='Hermes Orchestrator Telemetry'>
        <div className='aos-hero-radar'>
          <AgentRadar
            collectives={summary.collectives}
            activeCount={summary.activeAgents}
            totalCount={summary.collectives.length}
          />
        </div>

        <div className='aos-hero-main'>
          <div className='aos-hero-top'>
            <div>
              <span className='aos-eyebrow'>AGENTOS COCKPIT</span>
              <h1 className='aos-hero-title'>Hermes Orchestrator</h1>
            </div>
            <div className='aos-hero-status-pill' data-state={runtimeUnavailable ? 'degraded' : 'live'}>
              <Radio size={13} aria-hidden='true' />
              <span>{runtimeUnavailable ? 'Runtime Degraded' : connection}</span>
            </div>
          </div>

          <button
            type='button'
            className='aos-directive-banner'
            onClick={() => onNavigate('tasks')}
            title='Open Execution Task Board'
          >
            <div className='aos-directive-copy'>
              <span className='aos-directive-tag'>CURRENT DIRECTIVE</span>
              <strong>
                {activeDirective ? activeDirective.title : 'No active directive — Launch or review tasks'}
              </strong>
              {activeDirective?.objective && <p>{activeDirective.objective}</p>}
            </div>
            <span className='aos-directive-cta'>
              Tasks <ArrowRight size={15} aria-hidden='true' />
            </span>
          </button>

          <div className='aos-health-bars'>
            {healthBars.map(bar => (
              <div key={bar.label} className='aos-health-bar'>
                <div className='aos-health-bar-head'>
                  <span>{bar.label}</span>
                  <strong>{bar.valueLabel}</strong>
                </div>
                <div
                  className='aos-health-track'
                  role='progressbar'
                  aria-valuenow={bar.pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={bar.label}
                >
                  <div className='aos-health-fill' data-tone={bar.tone} style={{ width: `${bar.pct}%` }} />
                </div>
              </div>
            ))}
          </div>

          <dl className='aos-inline-counters'>
            {inlineCounters.map(item => (
              <div key={item.label} className='aos-inline-counter' data-warn={item.warn ? 'true' : undefined}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 5 Luminous Semantic Top-Border KPI Cards */}
      <section className='aos-kpi-grid' aria-label='System KPIs'>
        {kpis.map(kpi => {
          const Icon = kpi.icon

          return (
            <article key={kpi.id} className='aos-kpi-card' data-tone={kpi.tone}>
              <div className='aos-kpi-head'>
                <span>{kpi.label}</span>
                <Icon size={15} aria-hidden='true' />
              </div>
              <strong className='aos-kpi-value'>{kpi.value}</strong>
              <small className='aos-kpi-sub'>{kpi.sub}</small>
            </article>
          )
        })}
      </section>

      {/* Bottom 2-Column Split: Throughput & Live Activity */}
      <section className='aos-split-grid'>
        <article className='aos-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>THROUGHPUT</span>
              <h2>7-Day Execution Curve</h2>
            </div>
            <div className='aos-peak-pill'>
              <Layers size={13} aria-hidden='true' />
              <span>
                Peak: <b>{summary.throughput.mostActiveDay}</b> ({summary.throughput.mostActiveCount})
              </span>
            </div>
          </header>
          <div className='aos-chart-box'>
            <SplineTrendChart series={summary.throughput.counts} labels={summary.throughput.dayLabels} />
          </div>
        </article>

        <article className='aos-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>ACTIVITY</span>
              <h2>Live Execution Feed</h2>
            </div>
            <button type='button' className='aos-link-btn' onClick={() => onNavigate('tasks')}>
              Open Board <ArrowRight size={13} aria-hidden='true' />
            </button>
          </header>

          <div className='aos-feed-list' role='log' aria-label='Recent agent activity'>
            {summary.recentActivity.length === 0 ? (
              <div className='aos-empty-state'>No recent execution events recorded.</div>
            ) : (
              summary.recentActivity.map(item => (
                <div key={item.id} className='aos-feed-item'>
                  <span className='aos-agent-badge'>{item.agentLabel.slice(0, 2).toUpperCase()}</span>
                  <div className='aos-feed-body'>
                    <div className='aos-feed-top'>
                      <strong>{item.agentLabel}</strong>
                      <span className='aos-status-pill' data-status={item.status}>
                        {item.status}
                      </span>
                    </div>
                    <p>{item.summary}</p>
                  </div>
                  <time className='aos-feed-time' dateTime={item.at}>
                    {relativeTimeShort(item.at)}
                  </time>
                </div>
              ))
            )}
          </div>
        </article>
      </section>
    </div>
  )
}
