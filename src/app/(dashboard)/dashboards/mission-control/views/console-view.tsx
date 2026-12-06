'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'

import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Layers,
  Play,
  Rocket,
  Sparkles,
  Terminal,
  Trash2
} from 'lucide-react'

import { missionAssignees, type MissionPriority, type MissionTemplate } from '@/lib/mission-control/missions'
import type { View } from '@/lib/mission-control/views'

import { useMissionControl } from '../mission-control-context'

type ConsoleTab = 'console' | 'deploy'

type TranscriptEntry = {
  id: string
  kind: 'system' | 'user' | 'launch' | 'error'
  target: string
  text: string
  missionId?: string
  template?: MissionTemplate
  timestamp: string
}

const SLASH_COMMANDS: { cmd: string; template: MissionTemplate; label: string; sample: string }[] = [
  { cmd: '/brief', template: 'founder_brief', label: 'Founder brief', sample: 'Daily executive brief' },
  { cmd: '/kickoff', template: 'client_kickoff', label: 'Client kickoff', sample: 'Kickoff for Acme Corp' },
  { cmd: '/lead', template: 'lead_review', label: 'Lead review', sample: 'Qualify inbound enterprise lead' },
  { cmd: '/billing', template: 'milestone_billing', label: 'Milestone billing', sample: 'Review Q4 milestone billing' },
  { cmd: '/campaign', template: 'content_campaign', label: 'Content campaign', sample: 'LinkedIn case study campaign' },
  { cmd: '/audit', template: 'ops_audit', label: 'Ops audit', sample: 'Weekly SOP & SLA audit' },
  { cmd: '/recovery', template: 'automation_recovery', label: 'Automation recovery', sample: 'Investigate failed workflow run' }
]

const SWARM_TEMPLATES: {
  id: MissionTemplate
  title: string
  subtitle: string
  topology: string
  defaultTeam: string[]
  defaultCapabilities: string[]
  defaultObjective: string
  defaultDone: string
  priority: MissionPriority
}[] = [
  {
    id: 'client_kickoff',
    title: 'Client Kickoff',
    subtitle: 'Align Delivery, Client Success, and Ops for a new engagement.',
    topology: 'hierarchical',
    defaultTeam: ['nash', 'delivery-client-ops', 'client-success'],
    defaultCapabilities: ['Knowledge Library', 'ClickUp Sync', 'Slack Brief'],
    defaultObjective: 'Launch structured client onboarding, workspace setup, and kickoff brief.',
    defaultDone: 'Kickoff deck, task board, and welcome brief approved by owner.',
    priority: 'high'
  },
  {
    id: 'founder_brief',
    title: 'Founder Brief',
    subtitle: 'Executive synthesis across revenue, delivery risks, and approvals.',
    topology: 'star',
    defaultTeam: ['nash', 'miku', 'sales-revenue-ops', 'finance-back-office'],
    defaultCapabilities: ['Telemetry Read', 'Knowledge Library', 'Email Draft'],
    defaultObjective: 'Compile today’s executive summary with key blockers, cashflow, and pipeline.',
    defaultDone: 'Concise founder brief published to Content Library.',
    priority: 'normal'
  },
  {
    id: 'lead_review',
    title: 'Lead Review',
    subtitle: 'Qualify inbound prospects, enrich context, and draft follow-ups.',
    topology: 'pipeline',
    defaultTeam: ['sales-revenue-ops', 'marketing', 'nash'],
    defaultCapabilities: ['CRM Update', 'Email Draft', 'Knowledge Library'],
    defaultObjective: 'Score inbound lead fit, map pain points, and prepare discovery agenda.',
    defaultDone: 'Qualified lead brief and personalized outreach draft ready for review.',
    priority: 'high'
  },
  {
    id: 'content_campaign',
    title: 'Content Campaign',
    subtitle: 'Research, draft, QA, and stage multi-channel marketing assets.',
    topology: 'pipeline',
    defaultTeam: ['marketing', 'qa', 'miku'],
    defaultCapabilities: ['Knowledge Library', 'Drive Artifact', 'Slack Brief'],
    defaultObjective: 'Produce multi-format campaign assets anchored on recent client wins.',
    defaultDone: 'Copy, visual brief, and QA sign-off saved in Agent Output Library.',
    priority: 'normal'
  },
  {
    id: 'ops_audit',
    title: 'Ops Audit',
    subtitle: 'Inspect SOP compliance, automation health, and SLA bottlenecks.',
    topology: 'mesh',
    defaultTeam: ['operations', 'engineering-data', 'qa'],
    defaultCapabilities: ['Telemetry Read', 'Audit Trail', 'Knowledge Library'],
    defaultObjective: 'Audit active automations, error rates, and SOP adherence across departments.',
    defaultDone: 'Audit report with prioritized remediation tasks logged.',
    priority: 'normal'
  }
]

const TOPOLOGIES = [
  { id: 'hierarchical', name: 'Hierarchical', desc: 'Nash coordinates department leads and reviews outputs.' },
  { id: 'pipeline', name: 'Sequential Pipeline', desc: 'Staged handoffs from research to execution to QA.' },
  { id: 'star', name: 'Hub & Spoke', desc: 'Parallel department sweeps aggregated into one brief.' },
  { id: 'mesh', name: 'Collaborative Mesh', desc: 'Cross-functional agents share findings dynamically.' }
]

const CAPABILITIES = [
  'Knowledge Library',
  'Telemetry Read',
  'Audit Trail',
  'ClickUp Sync',
  'Slack Brief',
  'Email Draft',
  'CRM Update',
  'Drive Artifact'
]

const WIZARD_STEPS = [
  { step: 1, label: 'Objective' },
  { step: 2, label: 'Topology' },
  { step: 3, label: 'Team' },
  { step: 4, label: 'Capabilities' },
  { step: 5, label: 'Review & Deploy' }
]

function nowLabel() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function ConsoleView({ onNavigate }: { onNavigate: (v: View) => void }) {
  const { missionsData, busy, submitMissionCommand, selectMission } = useMissionControl()
  const [tab, setTab] = useState<ConsoleTab>('console')

  // AI Console state
  const [target, setTarget] = useState<string>('all')
  const [commandInput, setCommandInput] = useState('')

  const [transcript, setTranscript] = useState<TranscriptEntry[]>([
    {
      id: 'init-1',
      kind: 'system',
      target: 'ruOS',
      text: 'AgentOS Console ready. Issue /brief, /kickoff, /lead, /billing, /campaign, /audit, /recovery, @agent mentions, or any plain-English objective.',
      timestamp: nowLabel()
    }
  ])

  const transcriptEndRef = useRef<HTMLDivElement>(null)

  // Deploy Swarm 5-step wizard state
  const [wizardStep, setWizardStep] = useState(1)
  const [selectedTemplate, setSelectedTemplate] = useState<MissionTemplate>('client_kickoff')
  const [swarmTitle, setSwarmTitle] = useState('Client Kickoff')
  const [swarmObjective, setSwarmObjective] = useState(SWARM_TEMPLATES[0].defaultObjective)
  const [swarmDone, setSwarmDone] = useState(SWARM_TEMPLATES[0].defaultDone)
  const [swarmPriority, setSwarmPriority] = useState<MissionPriority>('high')
  const [topology, setTopology] = useState('hierarchical')
  const [team, setTeam] = useState<string[]>(SWARM_TEMPLATES[0].defaultTeam)
  const [capabilities, setCapabilities] = useState<string[]>(SWARM_TEMPLATES[0].defaultCapabilities)
  const [deployError, setDeployError] = useState('')
  const [deployedMissionId, setDeployedMissionId] = useState<string | null>(null)

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [transcript])

  function resolveTargetLabel(id: string) {
    if (id === 'all') return 'All Agents'

    return missionAssignees.find(a => a.id === id)?.department ?? id
  }

  async function handleConsoleSubmit(e: FormEvent) {
    e.preventDefault()
    const raw = commandInput.trim()

    if (!raw || busy) return

    let effectiveTarget = target
    let cleaned = raw

    // Detect @agent mention at start or anywhere
    const mentionMatch = /@([a-z0-9-]+)/i.exec(raw)

    if (mentionMatch) {
      const mentioned = mentionMatch[1].toLowerCase()

      const found = missionAssignees.find(
        a => a.id.toLowerCase() === mentioned || a.department.toLowerCase().startsWith(mentioned)
      )

      if (found) {
        effectiveTarget = found.id
        cleaned = raw.replace(mentionMatch[0], '').trim() || raw
      }
    }

    const lower = cleaned.toLowerCase()
    const matchedCmd = SLASH_COMMANDS.find(s => lower === s.cmd || lower.startsWith(`${s.cmd} `))
    const template: MissionTemplate = matchedCmd ? matchedCmd.template : 'custom_mission'
    const rest = matchedCmd ? cleaned.slice(matchedCmd.cmd.length).trim() : cleaned
    const title = (rest || matchedCmd?.label || 'Console Directive').slice(0, 180)
    const objective = rest || `Execute ${matchedCmd?.label ?? 'directive'} via AI Console.`
    const targetName = resolveTargetLabel(effectiveTarget)

    const userEntry: TranscriptEntry = {
      id: `u-${Date.now()}`,
      kind: 'user',
      target: targetName,
      text: raw,
      timestamp: nowLabel()
    }

    setTranscript(prev => [...prev, userEntry])
    setCommandInput('')

    const result = await submitMissionCommand({
      action: 'create',
      requestId: crypto.randomUUID(),
      template,
      title,
      objective,
      sourceContext: `AI Console · Target: ${targetName}`
    })

    if (!result.ok) {
      setTranscript(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          kind: 'error',
          target: 'ruOS',
          text: result.error || 'Command failed to dispatch.',
          timestamp: nowLabel()
        }
      ])

      return
    }

    const newest = result.data?.missions[0]

    if (newest) selectMission(newest.id)

    setTranscript(prev => [
      ...prev,
      {
        id: `launch-${Date.now()}`,
        kind: 'launch',
        target: targetName,
        text: `Mission launched [${template}] "${newest?.title ?? title}"`,
        missionId: newest?.id,
        template,
        timestamp: nowLabel()
      }
    ])
  }

  function applyQuickTemplate(tpl: (typeof SWARM_TEMPLATES)[number]) {
    setSelectedTemplate(tpl.id)
    setSwarmTitle(tpl.title)
    setSwarmObjective(tpl.defaultObjective)
    setSwarmDone(tpl.defaultDone)
    setSwarmPriority(tpl.priority)
    setTopology(tpl.topology)
    setTeam(tpl.defaultTeam)
    setCapabilities(tpl.defaultCapabilities)
    setDeployError('')
    setDeployedMissionId(null)
    setWizardStep(1)
  }

  function toggleTeamMember(id: string) {
    setTeam(prev => (prev.includes(id) ? prev.filter(m => m !== id) : [...prev, id]))
  }

  function toggleCapability(cap: string) {
    setCapabilities(prev => (prev.includes(cap) ? prev.filter(c => c !== cap) : [...prev, cap]))
  }

  async function handleDeploySwarm() {
    if (busy || !swarmObjective.trim()) return
    setDeployError('')

    const teamNames = team.map(id => missionAssignees.find(a => a.id === id)?.department ?? id).join(', ')

    const sourceContext = [
      `Deploy Swarm Wizard`,
      `Topology: ${topology}`,
      `Team: ${teamNames || 'Default'}`,
      `Capabilities: ${capabilities.join(', ') || 'Standard'}`
    ].join(' · ')

    const result = await submitMissionCommand({
      action: 'create',
      requestId: crypto.randomUUID(),
      template: selectedTemplate,
      title: swarmTitle.trim() || 'Swarm Mission',
      priority: swarmPriority,
      objective: swarmObjective.trim(),
      definitionOfDone: swarmDone.trim() || undefined,
      sourceContext
    })

    if (!result.ok) {
      setDeployError(result.error || 'Failed to deploy swarm.')

      return
    }

    const newest = result.data?.missions[0]

    if (newest) {
      selectMission(newest.id)
      setDeployedMissionId(newest.id)
    }
  }

  const activeMissionsCount =
    missionsData?.missions.filter(m => !['completed', 'canceled'].includes(m.status)).length ?? 0

  return (
    <div className='mc-studio-view'>
      <header className='mc-studio-head'>
        <div>
          <span className='mc-studio-eyebrow'>ruOS · COMMAND &amp; ORCHESTRATION</span>
          <h2>AI Console &amp; Deploy Swarm.</h2>
        </div>

        <div className='mc-console-toggle' role='tablist' aria-label='Console mode'>
          <button
            type='button'
            role='tab'
            aria-selected={tab === 'console'}
            className={tab === 'console' ? 'is-active' : undefined}
            onClick={() => setTab('console')}
          >
            <Terminal size={15} aria-hidden='true' />
            AI Console
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={tab === 'deploy'}
            className={tab === 'deploy' ? 'is-active' : undefined}
            onClick={() => setTab('deploy')}
          >
            <Rocket size={15} aria-hidden='true' />
            Deploy Swarm
          </button>
        </div>
      </header>

      {tab === 'console' && (
        <section className='mc-terminal-shell' aria-label='AI Console terminal'>
          <div className='mc-terminal-bar'>
            <div className='mc-terminal-dots' aria-hidden='true'>
              <span />
              <span />
              <span />
            </div>
            <span className='mc-terminal-title'>
              ruos://mission-control · {activeMissionsCount} active missions
            </span>
            <div className='mc-terminal-controls'>
              <label className='mc-terminal-target'>
                <span>Target</span>
                <select value={target} onChange={e => setTarget(e.target.value)} aria-label='Target agent'>
                  <option value='all'>All Agents</option>
                  {missionAssignees.map(a => (
                    <option key={a.id} value={a.id}>
                      @{a.id} · {a.department}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type='button'
                className='mc-terminal-clear'
                onClick={() =>
                  setTranscript([
                    {
                      id: `clr-${Date.now()}`,
                      kind: 'system',
                      target: 'ruOS',
                      text: 'Transcript cleared. Ready for next command.',
                      timestamp: nowLabel()
                    }
                  ])
                }
              >
                <Trash2 size={13} aria-hidden='true' /> Clear
              </button>
            </div>
          </div>

          <div className='mc-terminal-chips' aria-label='Slash command shortcuts'>
            {SLASH_COMMANDS.map(s => (
              <button
                key={s.cmd}
                type='button'
                className='mc-terminal-chip'
                onClick={() => setCommandInput(`${s.cmd} ${s.sample}`)}
              >
                <code>{s.cmd}</code>
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <div className='mc-terminal-log' role='log' aria-live='polite'>
            {transcript.map(entry => (
              <div key={entry.id} className={`mc-terminal-line is-${entry.kind}`}>
                <span className='mc-terminal-time'>[{entry.timestamp}]</span>
                <span className='mc-terminal-actor'>
                  {entry.kind === 'user' ? `you -> ${entry.target}` : entry.target}
                </span>
                <span className='mc-terminal-msg'>{entry.text}</span>
                {entry.missionId && (
                  <button
                    type='button'
                    className='mc-terminal-jump'
                    onClick={() => {
                      selectMission(entry.missionId!)
                      onNavigate('tasks')
                    }}
                  >
                    Open in Tasks <ArrowRight size={12} aria-hidden='true' />
                  </button>
                )}
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>

          <form className='mc-terminal-input-row' onSubmit={e => void handleConsoleSubmit(e)}>
            <span className='mc-terminal-prompt' aria-hidden='true'>
              $
            </span>
            <input
              type='text'
              value={commandInput}
              onChange={e => setCommandInput(e.target.value)}
              placeholder='Enter /brief, /kickoff Acme, @marketing campaign, or any objective…'
              aria-label='AI Console command input'
              maxLength={1200}
            />
            <button type='submit' className='mc-terminal-send' disabled={busy || !commandInput.trim()}>
              <Play size={14} aria-hidden='true' />
              {busy ? 'Running…' : 'Execute'}
            </button>
          </form>
        </section>
      )}

      {tab === 'deploy' && (
        <div className='mc-deploy-layout'>
          <section className='mc-deploy-templates' aria-label='Quick-Start Templates'>
            <div className='mc-deploy-section-head'>
              <span>QUICK-START TEMPLATES</span>
              <p className='mc-note'>Select a blueprint to prefill the 5-step swarm deployment wizard.</p>
            </div>
            <div className='mc-template-grid'>
              {SWARM_TEMPLATES.map(tpl => {
                const active = selectedTemplate === tpl.id

                return (
                  <button
                    key={tpl.id}
                    type='button'
                    className={active ? 'mc-template-card is-active' : 'mc-template-card'}
                    onClick={() => applyQuickTemplate(tpl)}
                  >
                    <div className='mc-template-card-top'>
                      <Sparkles size={15} aria-hidden='true' />
                      <span>{tpl.topology}</span>
                    </div>
                    <strong>{tpl.title}</strong>
                    <p>{tpl.subtitle}</p>
                  </button>
                )
              })}
            </div>
          </section>

          <section className='mc-wizard-panel' aria-label='5-Step Swarm Wizard'>
            <nav className='mc-wizard-stepper' aria-label='Wizard steps'>
              {WIZARD_STEPS.map(s => {
                const state = wizardStep === s.step ? 'active' : wizardStep > s.step ? 'done' : 'pending'

                return (
                  <button
                    key={s.step}
                    type='button'
                    className={`mc-wizard-step is-${state}`}
                    onClick={() => setWizardStep(s.step)}
                  >
                    <span className='mc-wizard-num'>
                      {state === 'done' ? <Check size={12} aria-hidden='true' /> : s.step}
                    </span>
                    <span>{s.label}</span>
                  </button>
                )
              })}
            </nav>

            <div className='mc-wizard-body'>
              {wizardStep === 1 && (
                <div className='mc-wizard-pane'>
                  <h3>1. Mission Objective</h3>
                  <div className='mc-wizard-fields'>
                    <label>
                      Mission Title
                      <input
                        value={swarmTitle}
                        onChange={e => setSwarmTitle(e.target.value)}
                        maxLength={200}
                        placeholder='e.g. Acme Corp Onboarding Swarm'
                      />
                    </label>
                    <label>
                      Priority
                      <select
                        value={swarmPriority}
                        onChange={e => setSwarmPriority(e.target.value as MissionPriority)}
                      >
                        <option value='low'>Low</option>
                        <option value='normal'>Normal</option>
                        <option value='high'>High</option>
                        <option value='urgent'>Urgent</option>
                      </select>
                    </label>
                    <label className='mc-wizard-span'>
                      Objective
                      <textarea
                        rows={4}
                        value={swarmObjective}
                        onChange={e => setSwarmObjective(e.target.value)}
                        maxLength={3000}
                        placeholder='Describe what this swarm should accomplish…'
                      />
                    </label>
                    <label className='mc-wizard-span'>
                      Definition of Done
                      <input
                        value={swarmDone}
                        onChange={e => setSwarmDone(e.target.value)}
                        maxLength={3000}
                        placeholder='What does completed look like?'
                      />
                    </label>
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className='mc-wizard-pane'>
                  <h3>2. Swarm Topology</h3>
                  <p className='mc-note'>Choose how agents coordinate and hand off intermediate artifacts.</p>
                  <div className='mc-topology-grid'>
                    {TOPOLOGIES.map(t => (
                      <button
                        key={t.id}
                        type='button'
                        className={topology === t.id ? 'mc-topology-card is-active' : 'mc-topology-card'}
                        onClick={() => setTopology(t.id)}
                      >
                        <Layers size={16} aria-hidden='true' />
                        <strong>{t.name}</strong>
                        <span>{t.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className='mc-wizard-pane'>
                  <h3>3. Assign Department Team</h3>
                  <p className='mc-note'>Select the agents participating in this swarm ({team.length} selected).</p>
                  <div className='mc-team-grid'>
                    {missionAssignees.map(agent => {
                      const active = team.includes(agent.id)

                      return (
                        <button
                          key={agent.id}
                          type='button'
                          className={active ? 'mc-team-card is-active' : 'mc-team-card'}
                          onClick={() => toggleTeamMember(agent.id)}
                        >
                          <Bot size={15} aria-hidden='true' />
                          <div>
                            <strong>{agent.department}</strong>
                            <span>@{agent.id}</span>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {wizardStep === 4 && (
                <div className='mc-wizard-pane'>
                  <h3>4. Capabilities &amp; Connectors</h3>
                  <p className='mc-note'>Grant tools and output channels for this swarm run.</p>
                  <div className='mc-cap-grid'>
                    {CAPABILITIES.map(cap => {
                      const active = capabilities.includes(cap)

                      return (
                        <button
                          key={cap}
                          type='button'
                          className={active ? 'mc-cap-pill is-active' : 'mc-cap-pill'}
                          onClick={() => toggleCapability(cap)}
                        >
                          <Cpu size={14} aria-hidden='true' />
                          <span>{cap}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {wizardStep === 5 && (
                <div className='mc-wizard-pane'>
                  <h3>5. Review &amp; Deploy</h3>
                  <dl className='mc-review-list'>
                    <div>
                      <dt>Template</dt>
                      <dd>{selectedTemplate}</dd>
                    </div>
                    <div>
                      <dt>Title &amp; Priority</dt>
                      <dd>
                        {swarmTitle} · <b>{swarmPriority.toUpperCase()}</b>
                      </dd>
                    </div>
                    <div>
                      <dt>Topology</dt>
                      <dd>{TOPOLOGIES.find(t => t.id === topology)?.name ?? topology}</dd>
                    </div>
                    <div>
                      <dt>Team ({team.length})</dt>
                      <dd>{team.map(id => missionAssignees.find(a => a.id === id)?.department ?? id).join(', ') || 'Default'}</dd>
                    </div>
                    <div>
                      <dt>Capabilities</dt>
                      <dd>{capabilities.join(', ') || 'Standard'}</dd>
                    </div>
                    <div>
                      <dt>Objective</dt>
                      <dd>{swarmObjective}</dd>
                    </div>
                  </dl>

                  {deployError && (
                    <p className='mc-live-alert' role='alert'>
                      {deployError}
                    </p>
                  )}

                  {deployedMissionId && (
                    <div className='mc-deploy-success' role='status'>
                      <CheckCircle2 size={16} aria-hidden='true' />
                      <span>Swarm deployed and queued in Mission Control.</span>
                      <button type='button' className='mc-btn-secondary' onClick={() => onNavigate('tasks')}>
                        View in Tasks
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <footer className='mc-wizard-foot'>
              <button
                type='button'
                className='mc-btn-ghost'
                disabled={wizardStep === 1}
                onClick={() => setWizardStep(s => Math.max(1, s - 1))}
              >
                <ChevronLeft size={15} aria-hidden='true' /> Back
              </button>

              {wizardStep < 5 ? (
                <button
                  type='button'
                  className='mc-btn-primary'
                  onClick={() => setWizardStep(s => Math.min(5, s + 1))}
                >
                  Next <ChevronRight size={15} aria-hidden='true' />
                </button>
              ) : (
                <button
                  type='button'
                  className='mc-btn-primary'
                  disabled={busy || !swarmObjective.trim()}
                  onClick={() => void handleDeploySwarm()}
                >
                  <Rocket size={15} aria-hidden='true' />
                  {busy ? 'Deploying…' : 'Deploy Swarm'}
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
    </div>
  )
}
