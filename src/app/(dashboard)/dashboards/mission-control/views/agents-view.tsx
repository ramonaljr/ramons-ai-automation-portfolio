'use client'

import { useEffect, useMemo, useState } from 'react'

import { ArrowRight, LayoutGrid, Table2 } from 'lucide-react'

import { agentHeadcount, computeAgentOsSummary, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { visibleRoster } from '@/lib/mission-control/agents'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'

import { AgentAvatar } from '../components/agent-avatar'
import { AgentRosterTable } from '../components/agent-roster-table'
import { CapabilitiesSection } from '../components/capabilities-section'
import { EvalScorecard } from '../components/eval-scorecard'
import { GovernancePanel } from '../components/governance-panel'
import { McPillTabs, McSearchField } from '../components/tokari-ui'
import { WorkerAgentsSection } from '../components/worker-agents-section'
import { useMissionControl } from '../mission-control-context'
import '../agentos-uistacks.css'
import './setup-views.css'

type AgentsTab = 'roster' | 'health' | 'governance' | 'capabilities' | 'workers'

const AGENTS_TABS: readonly AgentsTab[] = ['roster', 'health', 'governance', 'capabilities', 'workers']

function isAgentsTab(value: string): value is AgentsTab {
  return (AGENTS_TABS as readonly string[]).includes(value)
}

export function AgentsView({
  overview,
  onNavigate
}: {
  overview: MissionControlOverview | null
  onNavigate: (v: View) => void
}) {
  const { missionsData, runtime, roster, rosterAvailable, reloadRoster, selectMission } = useMissionControl()
  const [tab, setTab] = useState<AgentsTab>('roster')
  const [query, setQuery] = useState('')
  const [deptFilter, setDeptFilter] = useState('all')
  const [rosterView, setRosterView] = useState<'table' | 'cards'>('table')

  useEffect(() => {
    try {
      const requested = sessionStorage.getItem('mc-agents-tab')

      if (requested) {
        sessionStorage.removeItem('mc-agents-tab')
        // eslint-disable-next-line react-hooks/set-state-in-effect -- consume one-shot navigation intent on mount
        if (isAgentsTab(requested)) setTab(requested)
      }
    } catch {
      // Ignore storage errors.
    }

    const onOpenAgentsTab = (event: Event) => {
      const next = String((event as CustomEvent<unknown>).detail ?? '')

      if (!isAgentsTab(next)) return

      try {
        sessionStorage.removeItem('mc-agents-tab')
      } catch {
        // Ignore storage errors.
      }

      setTab(next)
    }

    window.addEventListener('mc-open-agents-tab', onOpenAgentsTab)

    return () => window.removeEventListener('mc-open-agents-tab', onOpenAgentsTab)
  }, [])

  const latestMissionUpdate = useMemo(
    () => (missionsData?.missions ?? []).reduce((latest, m) => (m.updatedAt > latest ? m.updatedAt : latest), ''),
    [missionsData]
  )

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const headcount = agentHeadcount(summary, roster)

  const departments = useMemo(
    () => Array.from(new Set(roster.map(agent => agent.department).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [roster]
  )

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase()

    return roster.filter(agent => {
      const matchesDept = deptFilter === 'all' || agent.department === deptFilter

      const matchesQuery =
        !q ||
        `${agent.displayName} ${agent.slug} ${agent.department} ${agent.hermesProfile} ${agent.status}`
          .toLowerCase()
          .includes(q)

      return matchesDept && matchesQuery
    })
  }, [deptFilter, query, roster])

  const kpis = useMemo(() => {
    // Retired agents are history, so they are named below the total and never counted in it.
    const total = visibleRoster(roster).length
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

  function openAgentSwarm(slug: string, department: string) {
    const matching = (missionsData?.missions ?? []).find(mission =>
      mission.assignments.some(step => step.assignee === slug || step.department === department)
    )

    if (matching) {
      selectMission(matching.id)
    }

    onNavigate('workflows')
  }

  return (
    <section className='mc-v2-page' aria-label='Agents workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Work</span>
          <h1>Agents</h1>
          <p>Live registry, onboarding, health checks, governance, token capital, capabilities, and persistent workers.</p>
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
            {headcount.busy > 0 ? `${headcount.busy} running now` : 'Ready for assignments'}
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

      <McPillTabs<AgentsTab>
        layoutId='mc-agents-tab'
        ariaLabel='Agents sections'
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'roster', label: 'Roster', count: roster.length },
          { id: 'health', label: 'Health', count: healthStats.attentionCount },
          { id: 'governance', label: 'Governance & Capital' },
          { id: 'capabilities', label: 'Capabilities' },
          { id: 'workers', label: 'Workers' }
        ]}
      />

      {tab === 'roster' && (
        <div className='mc-v2-page'>
          {rosterAvailable ? (
            <div className='mc-v2-card'>
              <div className='mc-setup-toolbar' style={{ justifyContent: 'space-between' }}>
                <div style={{ flex: '1 1 240px', maxWidth: 360 }}>
                  <McSearchField
                    value={query}
                    onChange={setQuery}
                    placeholder='Search agents, department, profile…'
                  />
                </div>
                <div className='mc-setup-toolbar'>
                  <button
                    type='button'
                    className={`mc-v2-btn is-sm${rosterView === 'table' ? ' is-primary' : ''}`}
                    aria-pressed={rosterView === 'table'}
                    onClick={() => setRosterView('table')}
                  >
                    <Table2 size={13} aria-hidden='true' /> Table
                  </button>
                  <button
                    type='button'
                    className={`mc-v2-btn is-sm${rosterView === 'cards' ? ' is-primary' : ''}`}
                    aria-pressed={rosterView === 'cards'}
                    onClick={() => setRosterView('cards')}
                  >
                    <LayoutGrid size={13} aria-hidden='true' /> Cards
                  </button>
                </div>
              </div>

              {departments.length > 0 && (
                <div className='mc-setup-chips' role='group' aria-label='Filter by department'>
                  <button
                    type='button'
                    className='mc-setup-chip'
                    aria-pressed={deptFilter === 'all'}
                    onClick={() => setDeptFilter('all')}
                  >
                    All departments
                  </button>
                  {departments.map(dept => (
                    <button
                      key={dept}
                      type='button'
                      className='mc-setup-chip'
                      aria-pressed={deptFilter === dept}
                      onClick={() => setDeptFilter(prev => (prev === dept ? 'all' : dept))}
                    >
                      {dept}
                    </button>
                  ))}
                </div>
              )}

              {rosterView === 'table' ? (
                <AgentRosterTable agents={filteredRoster} onChanged={reloadRoster} />
              ) : filteredRoster.length === 0 ? (
                <p className='mc-v2-note'>No agents match the current filter.</p>
              ) : (
                <div className='mc-v2-grid-3'>
                  {filteredRoster.map(agent => {
                    const checkOk = Boolean(agent.checkResult?.passed && !agent.checkResult.stale)

                    return (
                      <article key={agent.id} className='mc-setup-conn-card'>
                        <div className='mc-v2-card-head'>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                            <AgentAvatar id={agent.slug} size={32} />
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {agent.displayName}
                              </strong>
                              <span style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>{agent.department}</span>
                            </div>
                          </div>
                          <span
                            className='mc-v2-pill'
                            data-tone={
                              agent.status === 'active'
                                ? 'good'
                                : agent.status === 'retired'
                                  ? 'bad'
                                  : 'wait'
                            }
                          >
                            {agent.status}
                          </span>
                        </div>

                        <div className='mc-setup-row-meta' style={{ justifyContent: 'space-between' }}>
                          <span className='mc-setup-code'>{agent.hermesProfile}</span>
                          <span>{checkOk ? 'Check OK' : agent.checkResult?.stale ? 'Stale check' : 'Pending check'}</span>
                        </div>

                        <div className='mc-setup-toolbar' style={{ justifyContent: 'space-between' }}>
                          <span style={{ color: 'var(--mc-muted)', fontSize: '0.75rem' }}>
                            {agent.toolAllowlist.length} tools · {agent.modelTier}
                          </span>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm is-ghost'
                            onClick={() => openAgentSwarm(agent.slug, agent.department)}
                          >
                            Open swarm <ArrowRight size={12} aria-hidden='true' />
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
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

      {tab === 'governance' && <GovernancePanel onChanged={reloadRoster} />}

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
