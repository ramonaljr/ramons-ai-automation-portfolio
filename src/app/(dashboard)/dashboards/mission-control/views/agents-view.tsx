'use client'

import { useMemo, useState } from 'react'

import { ArrowRight, ChevronDown, ChevronUp, Cpu, FilterX, Terminal } from 'lucide-react'

import { computeAgentOsSummary, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'

import { TaskDonut } from '../components/task-donut'
import { useMissionControl } from '../mission-control-context'

export function AgentsView({
  overview,
  onNavigate
}: {
  overview: MissionControlOverview | null
  onNavigate: (v: View) => void
}) {
  const { missionsData, runtime } = useMissionControl()
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [logsOpen, setLogsOpen] = useState(true)

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview }),
    [missionsData, runtime, overview]
  )

  const weekTotal = useMemo(
    () => summary.collectives.reduce((sum, c) => sum + c.daily7.reduce((s, v) => s + v, 0), 0),
    [summary.collectives]
  )

  const topAgent = useMemo(() => {
    if (summary.collectives.length === 0) return null

    return [...summary.collectives].sort((a, b) => b.totalRuns - a.totalRuns)[0]
  }, [summary.collectives])

  const avgSuccessRate = useMemo(() => {
    const active = summary.collectives.filter(c => c.totalRuns > 0)

    if (active.length === 0) return 100

    return Math.round(active.reduce((sum, c) => sum + c.successPct, 0) / active.length)
  }, [summary.collectives])

  const filteredLogs = useMemo(() => {
    if (!selectedAgentId) return summary.recentActivity

    return summary.recentActivity.filter(item => item.agentId === selectedAgentId)
  }, [summary.recentActivity, selectedAgentId])

  const selectedAgent = summary.collectives.find(c => c.id === selectedAgentId) ?? null

  return (
    <div className='aos-agents'>
      {/* Header with Active / Idle / Dormant counter strip */}
      <header className='aos-agents-head'>
        <div>
          <span className='aos-eyebrow'>THE COLLECTIVE</span>
          <h1 className='aos-page-title'>Autonomous Departments</h1>
          <p className='aos-page-sub'>
            Click any department agent to filter mission audit logs below.
          </p>
        </div>

        <div className='aos-status-strip' aria-label='Collective status summary'>
          <div className='aos-strip-pill' data-status='active'>
            <span className='aos-dot' aria-hidden='true' />
            <strong>{summary.activeAgents}</strong>
            <span>Active</span>
          </div>
          <div className='aos-strip-pill' data-status='idle'>
            <span className='aos-dot' aria-hidden='true' />
            <strong>{summary.idleAgents}</strong>
            <span>Idle</span>
          </div>
          <div className='aos-strip-pill' data-status='dormant'>
            <span className='aos-dot' aria-hidden='true' />
            <strong>{summary.dormantAgents}</strong>
            <span>Dormant</span>
          </div>
        </div>
      </header>

      {/* Collective Card Grid */}
      <section className='aos-collective-grid' aria-label='Agent Collective'>
        {summary.collectives.map(agent => {
          const isSelected = selectedAgentId === agent.id
          const maxDaily = Math.max(1, ...agent.daily7)

          const initials = agent.name
            .split(/[\s&]+/)
            .filter(Boolean)
            .slice(0, 2)
            .map(part => part[0]?.toUpperCase() ?? '')
            .join('')

          return (
            <button
              key={agent.id}
              type='button'
              className='aos-agent-card'
              data-selected={isSelected ? 'true' : undefined}
              data-status={agent.status}
              onClick={() => setSelectedAgentId(prev => (prev === agent.id ? null : agent.id))}
              aria-pressed={isSelected}
            >
              <div className='aos-agent-card-top'>
                <span className='aos-agent-avatar'>{initials || 'AG'}</span>
                <div className='aos-agent-identity'>
                  <strong>{agent.name}</strong>
                  <span>{agent.role || agent.department}</span>
                </div>
                <span className='aos-agent-status-dot' data-status={agent.status} title={agent.status} />
              </div>

              {/* 7-day scaled activity bubble strip */}
              <div className='aos-bubble-strip' aria-label='7-day activity'>
                {agent.daily7.map((count, idx) => {
                  const ratio = count > 0 ? Math.max(0.35, count / maxDaily) : 0.22
                  const sizePx = Math.round(6 + ratio * 10)

                  return (
                    <span
                      key={idx}
                      className='aos-bubble-slot'
                      title={`${summary.throughput.dayLabels[idx] ?? `Day ${idx + 1}`}: ${count} events`}
                    >
                      <span
                        className='aos-bubble'
                        data-active={count > 0 ? 'true' : undefined}
                        style={{
                          width: `${sizePx}px`,
                          height: `${sizePx}px`,
                          opacity: count > 0 ? 0.45 + ratio * 0.55 : 0.22
                        }}
                      />
                    </span>
                  )
                })}
              </div>

              <dl className='aos-agent-metrics'>
                <div>
                  <dt>Runs</dt>
                  <dd>{agent.totalRuns}</dd>
                </div>
                <div>
                  <dt>Success</dt>
                  <dd>{agent.successPct}%</dd>
                </div>
                <div>
                  <dt>Model</dt>
                  <dd className='aos-model-tag'>{agent.modelServed || 'Hermes'}</dd>
                </div>
              </dl>

              <div className='aos-agent-latest'>
                <p>{agent.latestAction || 'Standing by for mission assignment'}</p>
                {agent.latestAt && <time dateTime={agent.latestAt}>{relativeTimeShort(agent.latestAt)}</time>}
              </div>
            </button>
          )
        })}
      </section>

      {/* Agent Statistics 2x2 Grid + TaskDonut */}
      <section className='aos-stats-split' aria-label='Agent Statistics'>
        <div className='aos-stats-2x2'>
          <article className='aos-mini-stat'>
            <span>Tasks Today</span>
            <strong>{summary.todayCount}</strong>
            <small>Events in last 24h</small>
          </article>
          <article className='aos-mini-stat'>
            <span>Tasks This Week</span>
            <strong>{weekTotal}</strong>
            <small>7-day collective volume</small>
          </article>
          <article className='aos-mini-stat'>
            <span>Most Active</span>
            <strong>{topAgent ? topAgent.name : '—'}</strong>
            <small>{topAgent ? `${topAgent.totalRuns} total runs` : 'No runs yet'}</small>
          </article>
          <article className='aos-mini-stat'>
            <span>Success Rate</span>
            <strong>{avgSuccessRate}%</strong>
            <small>Collective average</small>
          </article>
        </div>

        <article className='aos-card aos-donut-card'>
          <header className='aos-card-head'>
            <div>
              <span className='aos-eyebrow'>WORKLOAD SHARE</span>
              <h2>Task Distribution</h2>
            </div>
            <button type='button' className='aos-link-btn' onClick={() => onNavigate('console')}>
              <Cpu size={13} aria-hidden='true' /> Deploy <ArrowRight size={13} aria-hidden='true' />
            </button>
          </header>
          <TaskDonut segments={summary.distribution} totalCount={summary.totalRuns} />
        </article>
      </section>

      {/* Collapsible Agent Logs Panel */}
      <section className='aos-card aos-logs-panel'>
        <header className='aos-logs-head'>
          <button
            type='button'
            className='aos-logs-toggle'
            onClick={() => setLogsOpen(prev => !prev)}
            aria-expanded={logsOpen}
          >
            <Terminal size={15} aria-hidden='true' />
            <span>Agent Mission Logs</span>
            <span className='aos-count-badge'>{filteredLogs.length}</span>
            {logsOpen ? <ChevronUp size={15} aria-hidden='true' /> : <ChevronDown size={15} aria-hidden='true' />}
          </button>

          {selectedAgent && (
            <button type='button' className='aos-filter-clear' onClick={() => setSelectedAgentId(null)}>
              <FilterX size={13} aria-hidden='true' />
              <span>Filter: {selectedAgent.name}</span>
            </button>
          )}
        </header>

        {logsOpen && (
          <div className='aos-logs-body'>
            {filteredLogs.length === 0 ? (
              <div className='aos-empty-state'>
                {selectedAgent
                  ? `No recent audit events for ${selectedAgent.name}.`
                  : 'No mission audit events recorded yet.'}
              </div>
            ) : (
              filteredLogs.map(log => (
                <div key={log.id} className='aos-log-row'>
                  <span className='aos-log-agent'>{log.agentLabel}</span>
                  <span className='aos-log-summary'>{log.summary}</span>
                  <span className='aos-status-pill' data-status={log.status}>
                    {log.status}
                  </span>
                  <time className='aos-feed-time' dateTime={log.at}>
                    {relativeTimeShort(log.at)}
                  </time>
                </div>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  )
}
