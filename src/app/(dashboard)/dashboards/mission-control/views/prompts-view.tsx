'use client'

import { useEffect, useMemo, useState } from 'react'

import { ArrowRight, CheckCircle2, Copy, Play, ShieldAlert } from 'lucide-react'

import { approvedTools, evaluateCheckGate, type AgentRosterEntry } from '@/lib/mission-control/agents'
import { formatStamp } from '@/lib/mission-control/time'
import { getSupabase } from '@/lib/supabase'

import { MarkdownView } from '../components/markdown-view'
import { emitMcToast, McPillTabs, McSearchField } from '../components/tokari-ui'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'
import './setup-views.css'

type PromptsTab = 'briefs' | 'templates'
type StatusFilter = 'all' | 'active' | 'paused' | 'setup' | 'retired'

type RoleDefinition = {
  slug: string
  filename: string
  content: string
}

type AgencyTemplate = {
  id: string
  title: string
  category: string
  summary: string
  prompt: string
}

const AGENCY_TEMPLATES: AgencyTemplate[] = [
  {
    id: 'discovery-call-prep',
    title: 'Discovery Call Prep',
    category: 'Sales',
    summary: 'Research a prospect, map likely workflow bottlenecks, and draft sharp discovery questions.',
    prompt: `Prepare a concise Discovery Call Prep brief for [PROSPECT COMPANY] ([WEBSITE]).

Include:
1. Snapshot of their business model, offer, and likely growth constraints.
2. Top 3 manual workflows that are strong candidates for AI/n8n automation.
3. 7 diagnostic discovery questions (volume, error rate, tools used, owner pain, urgency, budget owner).
4. Recommended 30-minute call agenda and potential quick-win offer.`
  },
  {
    id: 'automation-roi-audit',
    title: 'Automation ROI Audit',
    category: 'Delivery',
    summary: 'Quantify time saved, error reduction, and payback period for a client workflow stack.',
    prompt: `Draft an Automation ROI Audit for [CLIENT NAME] covering the following workflow(s): [WORKFLOW LIST].

For each workflow estimate:
1. Current monthly hours spent (manual steps × frequency × team rate).
2. Failure/rework risk and downstream revenue impact.
3. Proposed automation architecture (trigger, n8n/API orchestration, human-in-the-loop gate, monitoring).
4. Conservative monthly savings, build effort tier, and payback period in weeks.`
  },
  {
    id: 'sow-proposal-draft',
    title: 'SOW & Proposal Draft',
    category: 'Sales',
    summary: 'Structure a clear Statement of Work with scope boundaries, milestones, and acceptance criteria.',
    prompt: `Draft a client-ready SOW & Proposal for [CLIENT NAME] for [PROJECT GOAL].

Structure:
1. Executive Summary & Business Outcome.
2. In-Scope Deliverables (bulleted, measurable).
3. Explicit Out-of-Scope Boundaries & Client Responsibilities.
4. Milestones & Timeline (Week 1 to Handover).
5. Acceptance Criteria, Warranty/Support window, and Investment Summary.`
  },
  {
    id: 'client-weekly-status',
    title: 'Client Weekly Status',
    category: 'Client Success',
    summary: 'Turn mission updates into an executive-ready Friday status note.',
    prompt: `Write a concise Weekly Status Update for [CLIENT NAME] based on this week's progress: [NOTES / COMPLETED ITEMS].

Format:
- TL;DR (1 sentence health: Green / Amber / Red)
- Completed this week (outcomes, not raw tasks)
- Next week priorities
- Blockers / Decisions needed from the client (with target dates)
- Upcoming milestone check`
  },
  {
    id: 'n8n-incident-rca',
    title: 'n8n Incident Root-Cause',
    category: 'Engineering',
    summary: 'Diagnose a failed workflow execution and produce a prevention checklist.',
    prompt: `Perform a Root-Cause Analysis (RCA) for this n8n incident:
- Workflow: [WORKFLOW NAME]
- Error / Execution ID: [ERROR DETAILS]
- Impact: [AFFECTED RECORDS / CLIENTS]

Output:
1. Timeline of failure and blast radius.
2. Root cause vs contributing factors.
3. Immediate mitigation and safe replay plan (idempotency check).
4. Permanent fix (validation, retries, alerting, or rate-limit guardrails).`
  },
  {
    id: 'upwork-tailored-pitch',
    title: 'Upwork Tailored Pitch',
    category: 'Growth',
    summary: 'Write a crisp, high-signal proposal hook anchored to the client job post.',
    prompt: `Write a tailored, concise Upwork pitch (under 180 words) for this job post:
[PASTE JOB POST]

Requirements:
- Open with a specific insight about their exact problem (no generic filler).
- Share a brief relevant architecture or outcome approach (n8n, APIs, AI guardrails).
- Close with one concrete next question to invite a reply.`
  }
]

function statusTone(status: AgentRosterEntry['status']): 'good' | 'wait' | 'bad' | undefined {
  if (status === 'active') return 'good'
  if (status === 'paused' || status === 'onboarding' || status === 'draft') return 'wait'
  if (status === 'retired') return 'bad'

  return undefined
}

export function PromptsView({ onNavigate, onOpenWorkflow }: McViewProps) {
  const { roster, rosterAvailable, missionsData } = useMissionControl()
  const [tab, setTab] = useState<PromptsTab>('briefs')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [roles, setRoles] = useState<RoleDefinition[]>([])
  const [rolesError, setRolesError] = useState('')
  const [rolesLoading, setRolesLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()

    async function loadRoles() {
      try {
        const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

        if (!token) {
          setRolesError('Sign in to load Hermes role briefs.')

          return
        }

        const response = await fetch('/api/mission-control/roles', {
          cache: 'no-store',
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` }
        })

        const data = await response.json().catch(() => ({}))

        if (!response.ok) throw new Error((data as { error?: string }).error || 'Could not load role briefs.')

        if (!controller.signal.aborted) {
          setRoles(Array.isArray((data as { roles?: RoleDefinition[] }).roles) ? (data as { roles: RoleDefinition[] }).roles : [])
          setRolesError('')
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setRolesError(cause instanceof Error ? cause.message : 'Role briefs are unavailable.')
        }
      } finally {
        if (!controller.signal.aborted) setRolesLoading(false)
      }
    }

    void loadRoles()

    return () => controller.abort()
  }, [])

  const roleBySlug = useMemo(() => new Map(roles.map(role => [role.slug.toLowerCase(), role])), [roles])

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

  const selectedRole = useMemo(() => {
    if (!selectedAgent) return null

    const candidates = [
      selectedAgent.slug.toLowerCase(),
      selectedAgent.hermesProfile.toLowerCase(),
      selectedAgent.kind === 'worker' || selectedAgent.kind === 'task' ? 'worker' : ''
    ].filter(Boolean)

    for (const candidate of candidates) {
      const found = roleBySlug.get(candidate)

      if (found) return found
    }

    return null
  }, [roleBySlug, selectedAgent])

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

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text)
      emitMcToast(`Copied ${label}.`, 'ok')
    } catch {
      emitMcToast('Clipboard unavailable in this browser context.', 'warn')
    }
  }

  function runInAskHermes(prompt: string) {
    try {
      sessionStorage.setItem('mc-conv-tab', 'ask')
      sessionStorage.setItem('mc-pending-ask', JSON.stringify({ prompt, mode: 'direct_answer' }))
    } catch {
      /* ignore storage restrictions */
    }

    onNavigate('conversations')
    window.dispatchEvent(new CustomEvent('mc-open-ask-hermes', { detail: { prompt, mode: 'direct_answer' } }))
  }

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
            Real Hermes role briefs (SOUL.md), tool policies, and agency prompt templates. {roster.length} agents (
            {activeCount} active), {approvedTools.length} approved tools.
          </p>
        </div>
        <button type='button' className='mc-v2-btn' onClick={() => onNavigate('agents')}>
          Manage agents <ArrowRight size={14} aria-hidden='true' />
        </button>
      </header>

      <McPillTabs<PromptsTab>
        layoutId='mc-prompts-tab'
        ariaLabel='Prompts library sections'
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'briefs', label: 'Agent briefs', count: roles.length || roster.length },
          { id: 'templates', label: 'Agency templates', count: AGENCY_TEMPLATES.length }
        ]}
      />

      {tab === 'briefs' &&
        (!rosterAvailable && roster.length === 0 ? (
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

              <McSearchField
                value={query}
                onChange={setQuery}
                placeholder='Search role, profile, policy…'
              />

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
                  <p>Choose any Hermes profile on the left to inspect its SOUL.md brief, policy, budgets, and tool allowlist.</p>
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
                      {selectedRole && (
                        <>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm'
                            onClick={() => void copyText(selectedRole.content, `${selectedAgent.displayName} brief`)}
                          >
                            <Copy size={13} aria-hidden='true' /> Copy brief
                          </button>
                          <button
                            type='button'
                            className='mc-v2-btn is-sm is-primary'
                            onClick={() =>
                              runInAskHermes(
                                `Acting as ${selectedAgent.displayName} (${selectedAgent.department}), acknowledge this brief and wait for my task:\n\n${selectedRole.content.slice(0, 1800)}`
                              )
                            }
                          >
                            <Play size={13} aria-hidden='true' /> Run with Hermes
                          </button>
                        </>
                      )}
                      <button
                        type='button'
                        className='mc-v2-btn is-sm'
                        onClick={() =>
                          latestMissionForAgent ? onOpenWorkflow(latestMissionForAgent.id) : onNavigate('workflows')
                        }
                      >
                        Workflows <ArrowRight size={13} aria-hidden='true' />
                      </button>
                    </div>
                  </div>

                  {/* Actual SOUL.md role brief */}
                  <div style={{ display: 'grid', gap: 8 }}>
                    <div className='mc-v2-card-head'>
                      <h3>SOUL.md system brief</h3>
                      {selectedRole && <span className='mc-setup-code'>{selectedRole.filename}</span>}
                    </div>
                    {rolesLoading ? (
                      <p className='mc-v2-note'>Loading role brief from repository…</p>
                    ) : rolesError ? (
                      <p className='mc-setup-alert' role='alert'>
                        {rolesError}
                      </p>
                    ) : selectedRole ? (
                      <div className='mc-setup-md-frame is-capped'>
                        <MarkdownView content={selectedRole.content} />
                      </div>
                    ) : (
                      <p className='mc-v2-note'>
                        No role markdown file matched slug <code>{selectedAgent.slug}</code> or profile{' '}
                        <code>{selectedAgent.hermesProfile}</code>.
                      </p>
                    )}
                  </div>

                  <hr className='mc-setup-divider' />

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
        ))}

      {tab === 'templates' && (
        <div className='mc-v2-grid-2'>
          {AGENCY_TEMPLATES.map(tpl => (
            <article key={tpl.id} className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <span className='mc-v2-pill'>{tpl.category}</span>
                  <h2 style={{ marginTop: 6 }}>{tpl.title}</h2>
                </div>
              </div>
              <p className='mc-v2-note'>{tpl.summary}</p>
              <pre className='mc-setup-prompt-pre'>{tpl.prompt}</pre>
              <div className='mc-setup-toolbar'>
                <button
                  type='button'
                  className='mc-v2-btn is-sm'
                  onClick={() => void copyText(tpl.prompt, tpl.title)}
                >
                  <Copy size={13} aria-hidden='true' /> Copy template
                </button>
                <button
                  type='button'
                  className='mc-v2-btn is-sm is-primary'
                  onClick={() => runInAskHermes(tpl.prompt)}
                >
                  <Play size={13} aria-hidden='true' /> Run in Ask Hermes
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
