'use client'

import { useMemo, useState } from 'react'

import { ArrowRight, ChevronDown, ChevronUp, Cpu, FilterX, Terminal } from 'lucide-react'

import { DonutChart } from '@/components/ui/donut-chart'
import { EmptyState } from '@/components/ui/empty-state'
import { FilterChips } from '@/components/ui/filter-chips'
import { Progress } from '@/components/ui/progress'
import { computeAgentOsSummary, relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { isOpenMission } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'
import type { View } from '@/lib/mission-control/views'

import { AgentAvatar } from '../components/agent-avatar'
import { AgentMapGraph } from '../components/agent-map-graph'
import { AgentRosterTable } from '../components/agent-roster-table'
import { BotCity } from '../components/bot-city'
import { useConsults } from '../components/use-consults'
import { CapabilitiesSection } from '../components/capabilities-section'
import { GovernanceSection } from '../components/governance-section'
import { TokenCapitalSection } from '../components/token-capital-section'
import { WorkerAgentsSection } from '../components/worker-agents-section'
import { EvalScorecard } from '../components/eval-scorecard'
import { useMissionControl } from '../mission-control-context'
import '../agentos-uistacks.css'

// Roster first: it is the page you manage from. The office and the map are optional views.
type AgentsTab = 'roster' | 'health' | 'budgets' | 'capabilities' | 'map'

const AGENT_TABS: { id: AgentsTab; label: string }[] = [
  { id: 'roster', label: 'Roster' },
  { id: 'health', label: 'Health' },
  { id: 'budgets', label: 'Budgets' },
  { id: 'capabilities', label: 'Capabilities' },
  { id: 'map', label: 'Map' }
]

export function AgentsView({
  overview,
  onNavigate
}: {
  overview: MissionControlOverview | null
  onNavigate: (v: View) => void
}) {
  const { missionsData, runtime, actionsInbox, roster, rosterAvailable, reloadRoster, selectMission } = useMissionControl()
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<string[]>([])
  const [logsOpen, setLogsOpen] = useState(true)
  const [tab, setTab] = useState<AgentsTab>('roster')

  // Consults between agents follow the mission data: reload whenever any mission changes.
  const latestMissionUpdate = (missionsData?.missions ?? []).reduce((latest, m) => (m.updatedAt > latest ? m.updatedAt : latest), '')
  const { consults } = useConsults(null, latestMissionUpdate)

  const summary = useMemo(
    () => computeAgentOsSummary({ missionsData, runtime, overview, roster }),
    [missionsData, runtime, overview, roster]
  )

  const enrichedCollectives = useMemo(() => {
    const missions = missionsData?.missions ?? []

    return summary.collectives.map(agent => {
      const agentAssignments = missions.flatMap(m =>
        m.assignments.filter(a => a.assignee === agent.id).map(a => ({ ...a, missionId: m.id, open: isOpenMission(m) }))
      )

      // Only open missions can make an agent working or blocked right now.
      const liveAssignments = agentAssignments.filter(a => a.open)
      const activeStep = liveAssignments.find(a => a.status === 'in_progress')
      const blockedStep = liveAssignments.find(a => a.status === 'blocked' || a.status === 'returned')
      const runtimeProfile = runtime?.profiles.find(p => p.profile === agent.id)
      const hasError = Boolean(runtimeProfile?.latest?.errorCode)

      const boardStatus = hasError
        ? 'error'
        : blockedStep
          ? 'blocked'
          : agent.status === 'active' || Boolean(activeStep)
            ? 'working'
            : agent.status

      const acceptedSteps = agentAssignments.filter(a => a.status === 'accepted').length

      return {
        ...agent,
        boardStatus,
        currentStepTitle: activeStep?.title ?? blockedStep?.title ?? agent.latestAction,
        activeMissionId: activeStep?.missionId ?? blockedStep?.missionId ?? agentAssignments[0]?.missionId ?? null,
        acceptedSteps,
        totalSteps: agentAssignments.length
      }
    })
  }, [missionsData, runtime, summary.collectives])

  const filterOptions = useMemo(() => {
    const countOf = (st: string) => enrichedCollectives.filter(c => c.boardStatus === st).length

    return [
      { value: 'working', label: 'Working', count: countOf('working') },
      { value: 'idle', label: 'Idle', count: countOf('idle') },
      { value: 'blocked', label: 'Blocked', count: countOf('blocked') },
      { value: 'error', label: 'Error', count: countOf('error') },
      { value: 'dormant', label: 'Dormant', count: countOf('dormant') }
    ]
  }, [enrichedCollectives])

  // The header strip counts the same board status the filter chips use, so the two never disagree.
  const statusCounts = useMemo(() => {
    const countOf = (...states: string[]) => enrichedCollectives.filter(c => states.includes(c.boardStatus)).length

    return {
      working: countOf('working'),
      idle: countOf('idle'),
      attention: countOf('blocked', 'error'),
      dormant: countOf('dormant')
    }
  }, [enrichedCollectives])

  const filteredCollectives = useMemo(() => {
    if (statusFilter.length === 0) return enrichedCollectives

    return enrichedCollectives.filter(agent => statusFilter.includes(agent.boardStatus))
  }, [enrichedCollectives, statusFilter])

  const connectors = useMemo(() => actionsInbox?.connectors ?? [], [actionsInbox])

  const donutSlices = useMemo(() => {
    if (summary.distribution.length <= 6) {
      return summary.distribution.map(item => ({ label: item.label, value: item.count }))
    }

    const top = summary.distribution.slice(0, 5).map(item => ({ label: item.label, value: item.count }))
    const restCount = summary.distribution.slice(5).reduce((sum, item) => sum + item.count, 0)

    return restCount > 0 ? [...top, { label: 'Other', value: restCount }] : top
  }, [summary.distribution])

  const weekTotal = useMemo(
    () => summary.collectives.reduce((sum, c) => sum + c.daily7.reduce((s, v) => s + v, 0), 0),
    [summary.collectives]
  )

  const topAgent = useMemo(() => {
    if (summary.collectives.length === 0) return null

    return [...summary.collectives].sort((a, b) => b.totalRuns - a.totalRuns)[0]
  }, [summary.collectives])

  const avgSuccessRate = useMemo(() => {
    const finished = summary.collectives.filter(c => c.resolvedRuns > 0)

    if (finished.length === 0) return null

    return Math.round(finished.reduce((sum, c) => sum + c.successPct, 0) / finished.length)
  }, [summary.collectives])

  const filteredLogs = useMemo(() => {
    if (!selectedAgentId) return summary.recentActivity

    return summary.recentActivity.filter(item => item.agentId === selectedAgentId)
  }, [summary.recentActivity, selectedAgentId])

  const workers = roster.filter(agent => agent.kind === 'worker')
  const leadId = (workers.find(agent => agent.slug === 'nash') ?? workers[0])?.slug

  const selectedAgent = summary.collectives.find(c => c.id === selectedAgentId) ?? null

  function openMission(missionId: string) {
    selectMission(missionId)
    onNavigate('tasks')
    window.setTimeout(() => window.dispatchEvent(new Event('mc-open-missions-tab')), 40)
  }

  return (
    <div className='aos-agents'>
      {/* Header with Active / Idle / Dormant counter strip */}
      <header className='aos-agents-head'>
        <div>
          <h1 className='aos-page-title'>Autonomous Departments</h1>
          <p className='aos-page-sub'>
            Filter by status or click any department agent to inspect mission audit logs below.
          </p>
        </div>

        <div className='aos-status-strip' aria-label='Collective status summary'>
          <div className='aos-strip-pill' data-status='active'>
            <span className='aos-dot' aria-hidden='true' />
            <strong>{statusCounts.working}</strong>
            <span>Working</span>
          </div>
          <div className='aos-strip-pill' data-status='idle'>
            <span className='aos-dot' aria-hidden='true' />
            <strong>{statusCounts.idle}</strong>
            <span>Idle</span>
          </div>
          {statusCounts.attention > 0 ? (
            <div className='aos-strip-pill' data-status='blocked'>
              <span className='aos-dot' aria-hidden='true' />
              <strong>{statusCounts.attention}</strong>
              <span>Blocked</span>
            </div>
          ) : null}
          <div className='aos-strip-pill' data-status='dormant'>
            <span className='aos-dot' aria-hidden='true' />
            <strong>{statusCounts.dormant}</strong>
            <span>Dormant</span>
          </div>
        </div>
      </header>

      <div className='mc-subtabs' role='tablist' aria-label='Agents sections'>
        {AGENT_TABS.map(item => (
          <button
            key={item.id}
            type='button'
            role='tab'
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.id === 'health' && statusCounts.attention > 0 && (
              <span className='mc-subtab-badge'>{statusCounts.attention}</span>
            )}
          </button>
        ))}
      </div>

      {tab === 'roster' && (
        <>
        {/* FilterChips Bar */}
        <div className='aos-filter-bar'>
          <FilterChips
            options={filterOptions}
            value={statusFilter}
            onValueChange={setStatusFilter}
            multiple={false}
            all='All'
            allCount={summary.collectives.length}
            clearLabel={false}
            size='sm'
            aria-label='Filter collective by status'
          />
          <span className='aos-filter-meta'>
            Showing {filteredCollectives.length} of {summary.collectives.length} departments
          </span>
        </div>

        {/* Collective Card Grid */}
        {filteredCollectives.length === 0 ? (
          <section className='aos-card aos-empty-center'>
            <EmptyState
              variant='no-results'
              size='sm'
              meta={`0 of ${summary.collectives.length} match`}
              title='No agents match this status'
              description='Switch back to All or pick another status chip to inspect collective agents.'
              primaryAction={{ label: 'Show all agents', onClick: () => setStatusFilter([]) }}
            />
          </section>
        ) : (
          <section className='aos-collective-grid' aria-label='Agent Collective'>
            {filteredCollectives.map(agent => {
              const isSelected = selectedAgentId === agent.id
              const maxDaily = Math.max(1, ...agent.daily7)

              const progressTone =
                agent.resolvedRuns === 0
                  ? 'default'
                  : agent.successPct >= 80
                    ? 'success'
                    : agent.successPct >= 50
                      ? 'accent'
                      : 'danger'

              return (
                <button
                  key={agent.id}
                  type='button'
                  className='aos-agent-card'
                  data-selected={isSelected ? 'true' : undefined}
                  data-status={agent.boardStatus}
                  onClick={() => setSelectedAgentId(prev => (prev === agent.id ? null : agent.id))}
                  aria-pressed={isSelected}
                >
                  <div className='aos-agent-card-top'>
                    <AgentAvatar id={agent.id} name={agent.name} size={40} className='aos-agent-avatar-frame' />
                    <div className='aos-agent-identity'>
                      <strong>{agent.name}</strong>
                      <span>{agent.role || agent.department}</span>
                    </div>
                    <span className='aos-agent-status-pill' data-status={agent.boardStatus} title={agent.boardStatus}>
                      <span className='aos-agent-status-dot' data-status={agent.boardStatus} aria-hidden='true' />
                      <span>{agent.boardStatus}</span>
                    </span>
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

                  <Progress
                    className='aos-agent-progress'
                    size='sm'
                    value={agent.totalSteps > 0 ? agent.acceptedSteps : agent.resolvedRuns > 0 ? agent.successPct : 0}
                    max={agent.totalSteps > 0 ? agent.totalSteps : 100}
                    tone={progressTone}
                    label={agent.currentStepTitle || 'Run success'}
                    valueText={
                      agent.totalSteps > 0
                        ? `${agent.acceptedSteps} of ${agent.totalSteps}`
                        : agent.resolvedRuns > 0
                          ? `${agent.successPct}% · ${agent.totalRuns} runs`
                          : 'Standby'
                    }
                  />

                  <dl className='aos-agent-metrics'>
                    <div>
                      <dt>Runs</dt>
                      <dd>{agent.totalRuns}</dd>
                    </div>
                    <div>
                      <dt>Success</dt>
                      <dd>{agent.resolvedRuns > 0 ? `${agent.successPct}%` : '—'}</dd>
                    </div>
                    <div>
                      <dt>Model</dt>
                      <dd className='aos-model-tag'>{agent.modelServed || 'Standby'}</dd>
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
        )}

        {/* Roster: the registry with pause, resume and retire */}
        {rosterAvailable && <AgentRosterTable agents={roster} onChanged={reloadRoster} />}

        {/* Worker agents: Nash and Miku, inbox counts and always-on triggers */}
        <WorkerAgentsSection refreshKey={latestMissionUpdate} />

        </>
      )}

      {tab === 'health' && (
        <>
        <EvalScorecard
          missions={missionsData?.missions ?? []}
          collectives={summary.collectives}
          onOpenMission={openMission}
        />

        {/* Agent Statistics 2x2 Grid + UI Stacks DonutChart */}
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
              <strong>{avgSuccessRate === null ? '—' : `${avgSuccessRate}%`}</strong>
              <small>{avgSuccessRate === null ? 'No finished runs yet' : 'Collective average'}</small>
            </article>
          </div>

          <article className='aos-card aos-donut-card'>
            <header className='aos-card-head'>
              <div>
                <span className='aos-eyebrow'>Workload share</span>
                <h2>Task Distribution</h2>
              </div>
              <button type='button' className='aos-link-btn' onClick={() => onNavigate('console')}>
                <Cpu size={13} aria-hidden='true' /> Deploy <ArrowRight size={13} aria-hidden='true' />
              </button>
            </header>

            {donutSlices.length === 0 ? (
              <div className='aos-empty-center'>
                <EmptyState
                  size='sm'
                  variant='first-use'
                  title='No workload recorded yet'
                  description='Launch a mission or deploy a swarm to see workload share by department.'
                  primaryAction={{ label: 'Deploy from Hermes', onClick: () => onNavigate('console') }}
                />
              </div>
            ) : (
              <DonutChart
                className='aos-donut-embedded'
                slices={donutSlices}
                totalLabel='Runs'
                format={v => Math.round(v).toLocaleString('en-US')}
              />
            )}
          </article>
        </section>

        {/* Governance: policy matrix, violations, reviews, kill switches, auto-pause threshold */}
        <GovernanceSection refreshKey={latestMissionUpdate} />

        </>
      )}

      {tab === 'budgets' && <TokenCapitalSection refreshKey={latestMissionUpdate} />}

      {tab === 'capabilities' && <CapabilitiesSection refreshKey={latestMissionUpdate} />}

      {tab === 'map' && (
        <>
        {/* Bot City: a 3D office where every agent stands where its real state puts it */}
        {rosterAvailable && <BotCity roster={roster} onOpenMission={openMission} />}

        {/* Interactive SVG Agent & Tool Map + Eval Scorecard */}
        <AgentMapGraph
          collectives={summary.collectives}
          leadId={leadId}
          connectors={connectors}
          consults={consults}
          selectedAgentId={selectedAgentId}
          onSelectAgent={setSelectedAgentId}
        />

        </>
      )}

      {/* The audit log follows the agent picked on the Roster or the Map. */}
      {(tab === 'roster' || tab === 'map') && (
        <>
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
                <div className='aos-empty-center'>
                  <EmptyState
                    variant={selectedAgent ? 'no-results' : 'first-use'}
                    size='sm'
                    meta={selectedAgent ? `0 of ${summary.recentActivity.length} events` : undefined}
                    title={selectedAgent ? `No audit events for ${selectedAgent.name}` : 'No mission audit events yet'}
                    description={
                      selectedAgent
                        ? 'This department has no recorded mission audit events in the current window.'
                        : 'Audit events appear here as collective agents execute assignments.'
                    }
                    primaryAction={
                      selectedAgent
                        ? { label: 'Clear agent filter', onClick: () => setSelectedAgentId(null) }
                        : undefined
                    }
                  />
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
        </>
      )}
    </div>
  )
}
