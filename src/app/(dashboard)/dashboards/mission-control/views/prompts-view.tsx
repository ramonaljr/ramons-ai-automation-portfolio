'use client'

import { useMemo, useState } from 'react'

import { ArrowRight, CheckCircle2, Search, ShieldAlert } from 'lucide-react'

import { approvedTools, evaluateCheckGate, type AgentRosterEntry } from '@/lib/mission-control/agents'
import { formatStamp } from '@/lib/mission-control/time'

import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'
import './setup-views.css'

type StatusFilter = 'all' | 'active' | 'paused' | 'setup' | 'retired'

function statusTone(status: AgentRosterEntry['status']): 'good' | 'wait' | 'bad' | undefined {
  if (status === 'active') return 'good'
  if (status === 'paused' || status === 'onboarding' || status === 'draft') return 'wait'
  if (status === 'retired') return 'bad'

  return undefined
}

export function PromptsView({ onNavigate, onOpenWorkflow }: McViewProps) {
  const { roster, rosterAvailable, missionsData } = useMissionControl()
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase()

    return roster.filter(agent => {
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'setup'
          ? agent.status === 'draft' || agent.status === 'onboarding'
          : agent.status === statusFilter)

      const matchesQuery =
        !q ||
        agent.displayName.toLowerCase().includes(q) ||
        agent.department.toLowerCase().includes(q) ||
        agent.hermesProfile.toLowerCase().includes(q) ||
        agent.toolPolicy.toLowerCase().includes(q)

      return matchesStatus && matchesQuery
    })
  }, [query, roster, statusFilter])

  const selectedAgent = useMemo(
    () => filteredRoster.find(agent => agent.id === selectedId) ?? filteredRoster[0] ?? null,
    [filteredRoster, selectedId]
  )

  const latestMissionForAgent = useMemo(() => {
    if (!selectedAgent || !missionsData?.missions) return null

    return (
      missionsData.missions.find(mission =>
        mission.assignments.some(
          step => step.assignee === selectedAgent.slug || step.department === selectedAgent.department
        )
      ) ?? null
    )
  }, [missionsData, selectedAgent])

  const checkGate = selectedAgent ? evaluateCheckGate(selectedAgent) : null
  const activeCount = roster.filter(agent => agent.status === 'active').length
  const allowedSet = new Set(selectedAgent?.toolAllowlist ?? [])

  return (
    <section className='mc-v2-page' aria-label='Prompts and policies workspace'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Set up</span>
          <h1>Prompts</h1>
          <p>
            Hermes agent role and tool policy inspector. {roster.length} agents ({activeCount} active),{' '}
            {approvedTools.length} approved tools.
          </p>
        </div>
        <button type='button' className='mc-v2-btn' onClick={() => onNavigate('agents')}>
          Manage agents <ArrowRight size={14} aria-hidden='true' />
        </button>
      </header>

      {!rosterAvailable && roster.length === 0 ? (
        <div className='mc-v2-card'>
          <div className='mc-v2-empty'>
            <strong>Agent roster unavailable</strong>
            <p>Sign in with the owner account or verify the agent registry migration to inspect policies.</p>
          </div>
        </div>
      ) : (
        <div className='mc-setup-split'>
          <div className='mc-v2-card mc-setup-pane'>
            <div className='mc-v2-card-head'>
              <h2>Agents</h2>
              <span className='mc-v2-pill'>{filteredRoster.length}</span>
            </div>

            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                aria-hidden='true'
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--mc-muted)' }}
              />
              <input
                className='mc-setup-input'
                type='search'
                style={{ paddingLeft: 32 }}
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder='Search role, profile, policy'
                aria-label='Search agents'
              />
            </div>

            <div className='mc-setup-chips' role='group' aria-label='Filter agents by status'>
              {(
                [
                  ['all', 'All'],
                  ['active', 'Active'],
                  ['paused', 'Paused'],
                  ['setup', 'Draft'],
                  ['retired', 'Retired']
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type='button'
                  className='mc-setup-chip'
                  aria-pressed={statusFilter === id}
                  onClick={() => setStatusFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredRoster.length === 0 ? (
              <p className='mc-v2-note'>No agents match this filter.</p>
            ) : (
              <div className='mc-setup-list'>
                {filteredRoster.map(agent => {
                  const active = selectedAgent?.id === agent.id
                  const checkOk = Boolean(agent.checkResult?.passed && !agent.checkResult.stale)

                  return (
                    <button
                      key={agent.id}
                      type='button'
                      className={`mc-setup-row${active ? ' is-active' : ''}`}
                      onClick={() => setSelectedId(agent.id)}
                    >
                      <div className='mc-setup-row-top'>
                        <span className='mc-setup-row-title'>{agent.displayName}</span>
                        <span className='mc-v2-pill' data-tone={statusTone(agent.status)}>
                          {agent.status}
                        </span>
                      </div>
                      <div className='mc-setup-row-meta'>
                        <span>{agent.department}</span>
                        <span className='mc-setup-mono'>{agent.modelTier}</span>
                        <span
                          className='mc-setup-dot'
                          data-tone={checkOk ? 'good' : agent.checkResult ? 'wait' : undefined}
                          title={checkOk ? 'Health check passed' : 'Check pending or stale'}
                        />
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className='mc-v2-card mc-setup-pane mc-setup-sticky'>
            {!selectedAgent ? (
              <div className='mc-v2-empty'>
                <strong>Select an agent</strong>
                <p>Choose any Hermes profile on the left to inspect its policy, budgets, and tool allowlist.</p>
              </div>
            ) : (
              <>
                <div className='mc-v2-card-head'>
                  <div style={{ display: 'grid', gap: 6 }}>
                    <div className='mc-setup-chips'>
                      <span className='mc-v2-pill' data-tone={statusTone(selectedAgent.status)}>
                        {selectedAgent.status}
                      </span>
                      <span className='mc-v2-pill'>{selectedAgent.kind}</span>
                      <span className='mc-setup-code'>{selectedAgent.hermesProfile}</span>
                    </div>
                    <h2>{selectedAgent.displayName}</h2>
                    <p className='mc-v2-note'>{selectedAgent.department}</p>
                  </div>

                  <div className='mc-setup-toolbar'>
                    <button
                      type='button'
                      className='mc-v2-btn is-sm is-primary'
                      onClick={() =>
                        latestMissionForAgent ? onOpenWorkflow(latestMissionForAgent.id) : onNavigate('workflows')
                      }
                    >
                      Workflows <ArrowRight size={13} aria-hidden='true' />
                    </button>
                  </div>
                </div>

                <dl className='mc-setup-dl'>
                  <div>
                    <dt>Tool policy</dt>
                    <dd>
                      <span className='mc-setup-code'>{selectedAgent.toolPolicy}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Model tier</dt>
                    <dd>{selectedAgent.modelTier}</dd>
                  </div>
                  <div>
                    <dt>Max concurrent</dt>
                    <dd>{selectedAgent.maxConcurrent}</dd>
                  </div>
                  <div>
                    <dt>API fallback</dt>
                    <dd>{selectedAgent.allowApiFallback ? 'Allowed' : 'Disabled'}</dd>
                  </div>
                  <div>
                    <dt>Daily token budget</dt>
                    <dd>
                      {selectedAgent.dailyTokenBudget !== null
                        ? selectedAgent.dailyTokenBudget.toLocaleString('en-US')
                        : 'No cap set'}
                    </dd>
                  </div>
                  <div>
                    <dt>Daily cost budget</dt>
                    <dd>
                      {selectedAgent.dailyCostBudgetUsd !== null
                        ? `$${selectedAgent.dailyCostBudgetUsd.toFixed(2)}`
                        : 'No cap set'}
                    </dd>
                  </div>
                  <div>
                    <dt>Config version</dt>
                    <dd className='mc-setup-mono'>v{selectedAgent.configVersion}</dd>
                  </div>
                  <div>
                    <dt>Instruction version</dt>
                    <dd className='mc-setup-mono'>
                      {selectedAgent.instructionVersion !== null ? `v${selectedAgent.instructionVersion}` : 'Unset'}
                    </dd>
                  </div>
                </dl>

                <hr className='mc-setup-divider' />

                <div style={{ display: 'grid', gap: 10 }}>
                  <div className='mc-v2-card-head'>
                    <h3>Health check status</h3>
                    <span
                      className='mc-v2-pill'
                      data-tone={
                        selectedAgent.checkResult?.passed && !selectedAgent.checkResult.stale
                          ? 'good'
                          : selectedAgent.checkResult
                            ? 'wait'
                            : undefined
                      }
                    >
                      {selectedAgent.checkResult?.passed && !selectedAgent.checkResult.stale
                        ? 'Passed'
                        : selectedAgent.checkResult?.stale
                          ? 'Stale'
                          : selectedAgent.checkResult
                            ? 'Needs attention'
                            : 'Not reported'}
                    </span>
                  </div>

                  {checkGate && <p className='mc-v2-note'>{checkGate.reason}</p>}

                  {selectedAgent.checkResult ? (
                    <>
                      <div className='mc-setup-check-grid'>
                        {(
                          [
                            ['Reachable', selectedAgent.checkResult.reachable],
                            ['Toolsets OK', selectedAgent.checkResult.toolsetsOk],
                            ['Policy OK', selectedAgent.checkResult.toolPolicyOk],
                            ['Allowlist match', selectedAgent.checkResult.allowlistMatches]
                          ] as const
                        ).map(([label, ok]) => (
                          <div key={label} className='mc-setup-check-item'>
                            <span>{label}</span>
                            {ok ? (
                              <CheckCircle2 size={15} style={{ color: 'var(--mc-ok)' }} aria-hidden='true' />
                            ) : (
                              <ShieldAlert size={15} style={{ color: 'var(--mc-warn)' }} aria-hidden='true' />
                            )}
                          </div>
                        ))}
                      </div>
                      <p className='mc-v2-note'>
                        Model reported: {selectedAgent.checkResult.model || 'Unknown'}. Checked:{' '}
                        {selectedAgent.checkResult.reportedAt
                          ? formatStamp(selectedAgent.checkResult.reportedAt)
                          : 'Unknown'}
                        .
                      </p>
                    </>
                  ) : (
                    <p className='mc-v2-note'>No Hermes --check report has been received for this profile yet.</p>
                  )}
                </div>

                <hr className='mc-setup-divider' />

                <div style={{ display: 'grid', gap: 10 }}>
                  <div className='mc-v2-card-head'>
                    <h3>Approved tool allowlist</h3>
                    <span className='mc-v2-pill'>
                      {selectedAgent.toolAllowlist.length}/{approvedTools.length} enabled
                    </span>
                  </div>
                  <div className='mc-setup-tool-grid'>
                    {approvedTools.map(tool => {
                      const enabled = allowedSet.has(tool.id)

                      return (
                        <div key={tool.id} className={`mc-setup-tool-item${enabled ? ' is-enabled' : ''}`}>
                          <span style={{ display: 'grid', gap: 1 }}>
                            <strong>{tool.label}</strong>
                            <small style={{ color: 'var(--mc-muted)', fontSize: '0.72rem' }}>{tool.access}</small>
                          </span>
                          <span className='mc-v2-pill' data-tone={enabled ? 'good' : undefined}>
                            {enabled ? 'On' : 'Off'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
