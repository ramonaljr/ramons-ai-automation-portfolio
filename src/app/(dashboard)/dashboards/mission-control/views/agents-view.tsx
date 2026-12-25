'use client'

import { useMemo, useState } from 'react'

import { ArrowRight } from 'lucide-react'

import { computeAgentOsSummary, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'

import { AgentRosterTable } from '../components/agent-roster-table'
import { CapabilitiesSection } from '../components/capabilities-section'
import { EvalScorecard } from '../components/eval-scorecard'
import { WorkerAgentsSection } from '../components/worker-agents-section'
import { useMissionControl } from '../mission-control-context'
import '../agentos-uistacks.css'
import './setup-views.css'

type AgentsTab = 'roster' | 'health' | 'capabilities' | 'workers'

const AGENT_TABS: { id: AgentsTab; label: string }[] = [
  { id: 'roster', label: 'Roster' },
  { id: 'health', label: 'Health' },
  { id: 'capabilities', label: 'Capabilities' },
  { id: 'workers', label: 'Workers' }
]

export function AgentsView({
  overview,
  onNavigate
}: {
  overview: MissionControlOverview | null
  onNavigate: (v: View) => void
}) {
  const { missionsData, runtime, roster, rosterAvailable, reloadRoster, selectMission } = useMissionControl()
  const [tab, setTab] = useState<AgentsTab>('roster')

  const latestMissionUpdate = useMemo(
    () => (missionsData?.missions ?? []).reduce((latest, m) => (m.updatedAt > latest ? m.updatedAt : latest), ''),
    [missionsData]
  )

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const kpis = useMemo(() => {
    const total = roster.length
    const active = roster.filter(agent => agent.status === 'active').length

    const pausedOrDraft = roster.filter(
      agent => agent.status === 'paused' || agent.status === 'draft' || agent.status === 'onboarding'
    ).length

    const retired = roster.filter(agent => agent.status === 'retired').length
    const healthChecked = roster.filter(agent => Boolean(agent.checkResult?.passed && !agent.checkResult?.stale)).length

    return { total, active, pausedOrDraft, retired, healthChecked }
  }, [roster])

  const healthStats = useMemo(() => {
    const weekTotal = summary.collectives.reduce((sum, c) => sum + c.daily7.reduce((s, v) => s + v, 0), 0)

    const topAgent =
      summary.collectives.length > 0
        ? [...summary.collectives].sort((a, b) => b.totalRuns - a.totalRuns)[0]
        : null

    const finished = summary.collectives.filter(c => c.resolvedRuns > 0)

    const avgSuccessRate =
      finished.length > 0 ? Math.round(finished.reduce((sum, c) => sum + c.successPct, 0) / finished.length) : null

    const attentionCount = summary.collectives.filter(agent => {
      const hasBlockedStep = (missionsData?.missions ?? []).some(mission =>
        mission.lifecycle === 'active' &&
        mission.assignments.some(
          step => step.assignee === agent.id && (step.status === 'blocked' || step.status === 'returned')
        )
      )

      const runtimeProfile = runtime?.profiles.find(p => p.profile === agent.id)

      return hasBlockedStep || Boolean(runtimeProfile?.latest?.errorCode)
    }).length

    return { weekTotal, topAgent, avgSuccessRate, attentionCount }
  }, [missionsData, runtime, summary.collectives])

  function openMission(missionId: string) {
    selectMission(missionId)
    onNavigate('workflows')
  }

  return (
    <section className='mc-v2-page' aria-label='Agents workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Work</span>
          <h1>Agents</h1>
          <p>Live registry, onboarding, health checks, capabilities, and persistent workers.</p>
        </div>
        <button type='button' className='mc-v2-btn' onClick={() => onNavigate('prompts')}>
          Inspect policies <ArrowRight size={14} aria-hidden='true' />
        </button>
      </header>

      <div className='mc-v2-kpi-grid' aria-label='Agent summary metrics'>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Total agents</span>
          <strong className='mc-v2-kpi-value'>{kpis.total}</strong>
          <span className='mc-v2-kpi-meta'>
            {kpis.retired > 0 ? `${kpis.retired} retired in history` : 'Registered in Hermes roster'}
          </span>
        </article>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Active</span>
          <strong className='mc-v2-kpi-value'>{kpis.active}</strong>
          <span className='mc-v2-kpi-meta'>
            {summary.activeAgents > 0 ? `${summary.activeAgents} running now` : 'Ready for assignments'}
          </span>
        </article>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Paused / Draft</span>
          <strong className='mc-v2-kpi-value'>{kpis.pausedOrDraft}</strong>
          <span className='mc-v2-kpi-meta'>Paused, draft, or onboarding</span>
        </article>
        <article className='mc-v2-kpi'>
          <span className='mc-v2-kpi-label'>Health checked</span>
          <strong className='mc-v2-kpi-value'>
            {kpis.healthChecked}/{kpis.total}
          </strong>
          <span className='mc-v2-kpi-meta'>Fresh passing Hermes checks</span>
        </article>
      </div>

      <div className='mc-v2-tabs' role='tablist' aria-label='Agents sections'>
        {AGENT_TABS.map(item => (
          <button
            key={item.id}
            type='button'
            role='tab'
            className='mc-v2-tab'
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.id === 'health' && healthStats.attentionCount > 0 ? ` (${healthStats.attentionCount})` : ''}
          </button>
        ))}
      </div>

      {tab === 'roster' && (
        <div className='mc-v2-page'>
          {rosterAvailable ? (
            <div className='mc-v2-card'>
              <AgentRosterTable agents={roster} onChanged={reloadRoster} />
            </div>
          ) : (
            <div className='mc-v2-card'>
              <div className='mc-v2-empty'>
                <strong>Agent roster unavailable</strong>
                <p>Check your sign-in session or verify that the agent registry migration is applied.</p>
                <button type='button' className='mc-v2-btn is-sm' onClick={() => void reloadRoster()}>
                  Retry roster load
                </button>
              </div>
            </div>
          )}

          <div className='mc-v2-card'>
            <div className='mc-v2-card-head'>
              <h2>Recent agent activity</h2>
              <span className='mc-v2-pill'>{summary.recentActivity.length} events</span>
            </div>
            {summary.recentActivity.length === 0 ? (
              <p className='mc-v2-note'>No mission audit events recorded yet.</p>
            ) : (
              <div className='mc-v2-table-wrap'>
                <table className='mc-v2-table'>
                  <thead>
                    <tr>
                      <th scope='col'>Agent</th>
                      <th scope='col'>Summary</th>
                      <th scope='col'>Status</th>
                      <th scope='col'>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.recentActivity.slice(0, 12).map(log => (
                      <tr key={log.id}>
                        <td>
                          <strong>{log.agentLabel}</strong>
                        </td>
                        <td>{log.summary}</td>
                        <td>
                          <span
                            className='mc-v2-pill'
                            data-tone={
                              log.status === 'accepted' || log.status === 'completed'
                                ? 'good'
                                : log.status === 'blocked' || log.status === 'failed'
                                  ? 'bad'
                                  : 'wait'
                            }
                          >
                            {log.status}
                          </span>
                        </td>
                        <td>
                          <time dateTime={log.at}>{relativeTimeShort(log.at)}</time>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'health' && (
        <div className='mc-v2-page'>
          <div className='mc-v2-kpi-grid'>
            <article className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Tasks today</span>
              <strong className='mc-v2-kpi-value'>{summary.todayCount}</strong>
              <span className='mc-v2-kpi-meta'>Events in last 24 hours</span>
            </article>
            <article className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>This week</span>
              <strong className='mc-v2-kpi-value'>{healthStats.weekTotal}</strong>
              <span className='mc-v2-kpi-meta'>7-day collective volume</span>
            </article>
            <article className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Most active</span>
              <strong className='mc-v2-kpi-value'>{healthStats.topAgent ? healthStats.topAgent.name : 'None'}</strong>
              <span className='mc-v2-kpi-meta'>
                {healthStats.topAgent ? `${healthStats.topAgent.totalRuns} total runs` : 'No runs recorded yet'}
              </span>
            </article>
            <article className='mc-v2-kpi'>
              <span className='mc-v2-kpi-label'>Success rate</span>
              <strong className='mc-v2-kpi-value'>
                {healthStats.avgSuccessRate === null ? 'No data' : `${healthStats.avgSuccessRate}%`}
              </strong>
              <span className='mc-v2-kpi-meta'>
                {healthStats.avgSuccessRate === null ? 'No finished runs yet' : 'Collective average'}
              </span>
            </article>
          </div>

          <div className='mc-v2-card'>
            <EvalScorecard
              missions={missionsData?.missions ?? []}
              collectives={summary.collectives}
              onOpenMission={openMission}
            />
          </div>
        </div>
      )}

      {tab === 'capabilities' && (
        <div className='mc-v2-card'>
          <CapabilitiesSection refreshKey={latestMissionUpdate} />
        </div>
      )}

      {tab === 'workers' && (
        <div className='mc-v2-card'>
          <WorkerAgentsSection refreshKey={latestMissionUpdate} />
          <p className='mc-v2-note'>
            Persistent workers run on schedules and event triggers. Manage schedules and triggers in{' '}
            <button type='button' className='mc-v2-btn is-sm is-ghost' onClick={() => onNavigate('automations')}>
              Automations
            </button>
          </p>
        </div>
      )}
    </section>
  )
}
