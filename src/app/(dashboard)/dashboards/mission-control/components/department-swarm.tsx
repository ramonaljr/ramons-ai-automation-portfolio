'use client'

import { useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'

import {
  ArrowDown,
  ArrowRight,
  Cog,
  CornerDownLeft,
  Inbox,
  Layers,
  MessagesSquare,
  Plug,
  ShieldCheck,
  Sparkles,
  Wrench,
  X
} from 'lucide-react'
import { motion } from 'motion/react'

import { approvedTools, type AgentRosterEntry } from '@/lib/mission-control/agents'
import type { Consult } from '@/lib/mission-control/consults'
import { isOpenMission, type Mission } from '@/lib/mission-control/missions'

import type { ConnectorStatus } from '../mission-control-context'
import { AgentAvatar } from './agent-avatar'

const TOOL_LABEL_BY_ID = new Map<string, { label: string; access: string }>(
  approvedTools.map(tool => [tool.id, { label: tool.label, access: tool.access }])
)

type SelectedNode =
  | { kind: 'trigger' }
  | { kind: 'agent'; id: string; profile: string; name: string }
  | { kind: 'automation'; actionType: string }
  | { kind: 'gate' }
  | { kind: 'output' }
  | null

function agentStatusTone(status: string): 'good' | 'wait' | 'bad' | undefined {
  if (status === 'active') return 'good'
  if (status === 'onboarding' || status === 'draft') return 'wait'
  if (status === 'paused') return 'bad'

  return undefined
}

function FlowLink({ reducedMotion }: { reducedMotion?: boolean }) {
  return (
    <>
      <div className='mc-swarm-link is-desktop' aria-hidden='true'>
        <span className='mc-swarm-link-line' />
        {!reducedMotion && (
          <motion.span
            className='mc-swarm-link-dot'
            animate={{ x: [-10, 10], opacity: [0.25, 1, 0.25] }}
            transition={{ duration: 1.9, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' }}
          />
        )}
        <ArrowRight className='mc-swarm-link-arrow' size={13} />
      </div>
      <div className='mc-swarm-link is-mobile' aria-hidden='true'>
        <ArrowDown size={15} />
      </div>
    </>
  )
}

export function DepartmentSwarm({
  department,
  agents,
  fallbackMeta,
  activeRunCountForProfile,
  connectors,
  consults,
  pendingApprovals,
  missions,
  reducedMotion = false,
  onOpenMission
}: {
  department: string
  agents: AgentRosterEntry[]
  fallbackMeta: ReadonlyArray<{ id: string; name: string; department: string }>
  activeRunCountForProfile: (profile: string) => number
  connectors: ConnectorStatus[]
  consults: Consult[]
  pendingApprovals: number
  missions: Mission[]
  reducedMotion?: boolean
  onOpenMission: (missionId: string) => void
}) {
  const [selected, setSelected] = useState<SelectedNode>(null)

  const openMissions = useMemo(() => missions.filter(isOpenMission), [missions])

  const hasSendBack = useMemo(
    () => missions.some(m => m.assignments.some(a => a.status === 'returned' || a.status === 'blocked')),
    [missions]
  )

  const agentCards = useMemo(() => {
    if (agents.length > 0) {
      return agents.map(agent => ({
        id: agent.id,
        slug: agent.slug,
        name: agent.displayName,
        profile: agent.hermesProfile,
        status: agent.status,
        modelTier: agent.modelTier,
        toolPolicy: agent.toolPolicy,
        maxConcurrent: agent.maxConcurrent,
        toolAllowlist: agent.toolAllowlist,
        running: activeRunCountForProfile(agent.hermesProfile),
        isFallback: false
      }))
    }

    return fallbackMeta.map(meta => ({
      id: meta.id,
      slug: meta.id,
      name: meta.name,
      profile: meta.id,
      status: 'ready',
      modelTier: 'fast',
      toolPolicy: 'roster_sync',
      maxConcurrent: 1,
      toolAllowlist: [] as string[],
      running: activeRunCountForProfile(meta.id),
      isFallback: true
    }))
  }, [activeRunCountForProfile, agents, fallbackMeta])

  const outputApps = useMemo(() => {
    const map = new Map<string, { app: string; total: number; enabled: number; warn: boolean }>()

    for (const c of connectors) {
      const current = map.get(c.app) ?? { app: c.app, total: 0, enabled: 0, warn: false }

      current.total += 1
      if (c.enabled) current.enabled += 1
      if (c.enabled && c.n8nActive === false) current.warn = true
      map.set(c.app, current)
    }

    return Array.from(map.values())
  }, [connectors])

  // Compute hand-off and consult connections for the currently selected agent
  const agentConnections = useMemo(() => {
    const fromProfiles = new Set<string>()
    const toProfiles = new Set<string>()
    const consultProfiles = new Set<string>()

    if (selected?.kind === 'agent') {
      const target = selected.profile.toLowerCase()

      for (const mission of missions) {
        const byId = new Map(mission.assignments.map(a => [a.id, a]))
        const byKey = new Map(mission.assignments.map(a => [a.key, a]))
        const resolveRef = (ref: string) => byId.get(ref) ?? byKey.get(ref)

        for (const step of mission.assignments) {
          if (step.assignee.toLowerCase() === target) {
            for (const dep of step.dependsOn) {
              const parent = resolveRef(dep)

              if (parent && parent.assignee.toLowerCase() !== target) {
                fromProfiles.add(parent.assignee.toLowerCase())
              }
            }

            for (const next of step.handoffTo) {
              const child = resolveRef(next)

              if (child && child.assignee.toLowerCase() !== target) {
                toProfiles.add(child.assignee.toLowerCase())
              }
            }
          }
        }
      }

      for (const c of consults) {
        const ask = c.askingProfile.toLowerCase()
        const tgt = c.targetProfile.toLowerCase()

        if (ask === target && tgt !== target) consultProfiles.add(tgt)
        if (tgt === target && ask !== target) consultProfiles.add(ask)
      }
    }

    return { fromProfiles, toProfiles, consultProfiles }
  }, [consults, missions, selected])

  const selectedKey = selected
    ? selected.kind === 'agent'
      ? `agent:${selected.id}`
      : selected.kind === 'automation'
        ? `automation:${selected.actionType}`
        : selected.kind
    : null

  const highlightState = (nodeKey: string, profile?: string): 'selected' | 'connected' | 'dimmed' | 'idle' => {
    if (!selected) return 'idle'
    if (selectedKey === nodeKey) return 'selected'

    if (selected.kind === 'trigger') {
      return nodeKey.startsWith('agent:') ? 'connected' : 'dimmed'
    }

    if (selected.kind === 'gate') {
      return nodeKey.startsWith('automation:') || nodeKey === 'output' || nodeKey.startsWith('agent:')
        ? 'connected'
        : 'dimmed'
    }

    if (selected.kind === 'output') {
      return nodeKey === 'gate' || nodeKey.startsWith('automation:') ? 'connected' : 'dimmed'
    }

    if (selected.kind === 'automation') {
      return nodeKey === 'gate' || nodeKey === 'output' || nodeKey.startsWith('agent:') ? 'connected' : 'dimmed'
    }

    if (selected.kind === 'agent' && profile) {
      const lower = profile.toLowerCase()

      if (
        agentConnections.fromProfiles.has(lower) ||
        agentConnections.toProfiles.has(lower) ||
        agentConnections.consultProfiles.has(lower)
      ) {
        return 'connected'
      }

      return 'dimmed'
    }

    if (selected.kind === 'agent' && (nodeKey === 'gate' || nodeKey === 'trigger')) {
      return 'connected'
    }

    return 'dimmed'
  }

  const toggleNode = (next: Exclude<SelectedNode, null>, key: string) => {
    setSelected(prev => {
      if (!prev) return next

      const prevKey =
        prev.kind === 'agent'
          ? `agent:${prev.id}`
          : prev.kind === 'automation'
            ? `automation:${prev.actionType}`
            : prev.kind

      return prevKey === key ? null : next
    })
  }

  const handleKey = (event: ReactKeyboardEvent, fn: () => void) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      fn()
    }
  }

  const enabledConnectors = connectors.filter(c => c.enabled).length
  const latestMission = missions[0] ?? null

  const selectedAgent =
    selected?.kind === 'agent' ? agentCards.find(card => card.id === selected.id) ?? null : null

  const selectedConnector =
    selected?.kind === 'automation' ? connectors.find(c => c.actionType === selected.actionType) ?? null : null

  const openConsultCount = consults.filter(c => c.status === 'open').length

  return (
    <div className='mc-v2-card mc-swarm-card' aria-label={`${department} agent swarm diagram`}>
      <div className='mc-v2-card-head'>
        <div>
          <h2>How the {department} swarm hands work off</h2>
          <p className='mc-v2-note'>
            AI agents draft and coordinate. Server-enforced n8n gates verify every write. Nothing executes externally without approval.
          </p>
        </div>

        <div className='mc-swarm-head-badges'>
          <span className='mc-wf-chip' data-tone={pendingApprovals > 0 ? 'wait' : 'good'}>
            <ShieldCheck size={13} aria-hidden='true' />
            Gate: {pendingApprovals > 0 ? `${pendingApprovals} pending` : 'Clear'}
          </span>
          {latestMission && (
            <button
              type='button'
              className='mc-v2-btn is-sm is-primary'
              onClick={() => onOpenMission(latestMission.id)}
            >
              Open n8n canvas
              <ArrowRight size={13} aria-hidden='true' />
            </button>
          )}
        </div>
      </div>

      <div className='mc-swarm-canvas'>
        <div className='mc-swarm-grid'>
          {/* Stage 1: Trigger / Intake */}
          <div
            role='button'
            tabIndex={0}
            aria-pressed={selectedKey === 'trigger'}
            className='mc-swarm-node mc-swarm-stage-card'
            data-highlight={highlightState('trigger')}
            onClick={() => toggleNode({ kind: 'trigger' }, 'trigger')}
            onKeyDown={event => handleKey(event, () => toggleNode({ kind: 'trigger' }, 'trigger'))}
          >
            <span className='mc-wf-chip'>Trigger</span>
            <div className='mc-swarm-stage-body'>
              <span className='mc-swarm-icon is-ink'>
                <Inbox size={15} aria-hidden='true' />
              </span>
              <div className='mc-swarm-stage-copy'>
                <strong>Mission intake</strong>
                <small>
                  {openMissions.length > 0
                    ? `${openMissions.length} open ${openMissions.length === 1 ? 'mission' : 'missions'}`
                    : 'Commands, crons & webhooks'}
                </small>
              </div>
            </div>
          </div>

          <FlowLink reducedMotion={reducedMotion} />

          {/* Stage 2: AI Agent Swarm + Connected n8n Automations/Gates */}
          <div className='mc-swarm-center'>
            <div className='mc-swarm-cluster is-ai'>
              <div className='mc-swarm-cluster-head'>
                <span className='mc-swarm-cluster-title'>
                  <Sparkles size={13} aria-hidden='true' />
                  AI Agent Swarm ({agentCards.length})
                </span>
                <span className='mc-wf-chip' data-tone='accent'>
                  {openConsultCount > 0 ? `${openConsultCount} open consult` : 'Hermes runtime'}
                </span>
              </div>

              {agentCards.length === 0 ? (
                <p className='mc-v2-note'>No agents assigned to {department} yet.</p>
              ) : (
                <div className='mc-swarm-agent-list'>
                  {agentCards.map(agent => {
                    const key = `agent:${agent.id}`
                    const hState = highlightState(key, agent.profile)

                    return (
                      <div
                        key={agent.id}
                        role='button'
                        tabIndex={0}
                        aria-pressed={selectedKey === key}
                        className='mc-swarm-node mc-swarm-agent-node'
                        data-highlight={hState}
                        onClick={() =>
                          toggleNode(
                            { kind: 'agent', id: agent.id, profile: agent.profile, name: agent.name },
                            key
                          )
                        }
                        onKeyDown={event =>
                          handleKey(event, () =>
                            toggleNode(
                              { kind: 'agent', id: agent.id, profile: agent.profile, name: agent.name },
                              key
                            )
                          )
                        }
                      >
                        <div className='mc-wf-agent-head'>
                          <AgentAvatar id={agent.slug} name={agent.name} size={36} />
                          <div className='mc-wf-agent-meta'>
                            <strong>{agent.name}</strong>
                            <small>{agent.profile}</small>
                          </div>
                          <span
                            className='mc-v2-pill'
                            data-tone={agent.running > 0 ? 'accent' : agentStatusTone(agent.status)}
                          >
                            {agent.running > 0 ? `${agent.running} live` : agent.status}
                          </span>
                        </div>

                        <div className='mc-wf-chip-row'>
                          <span className='mc-wf-chip'>{agent.modelTier} tier</span>
                          {!agent.isFallback && <span className='mc-wf-chip'>max {agent.maxConcurrent}x</span>}
                          {agent.toolAllowlist.slice(0, 3).map(toolId => {
                            const meta = TOOL_LABEL_BY_ID.get(toolId)

                            return (
                              <span
                                key={toolId}
                                className='mc-wf-chip'
                                data-tone={meta?.access === 'safe write' ? 'wait' : 'accent'}
                              >
                                <Wrench size={10} aria-hidden='true' />
                                {meta?.label ?? toolId}
                              </span>
                            )
                          })}
                          {agent.toolAllowlist.length > 3 && (
                            <span className='mc-wf-chip'>+{agent.toolAllowlist.length - 3}</span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className='mc-swarm-cluster is-auto'>
              <div className='mc-swarm-cluster-head'>
                <span className='mc-swarm-cluster-title'>
                  <Cog size={13} aria-hidden='true' />
                  Connected n8n Gates ({enabledConnectors}/{connectors.length})
                </span>
                {hasSendBack ? (
                  <span className='mc-wf-chip' data-tone='bad'>
                    <CornerDownLeft size={11} aria-hidden='true' />
                    Send-back / blocked active
                  </span>
                ) : (
                  <span className='mc-wf-chip'>Server-enforced</span>
                )}
              </div>

              {connectors.length === 0 ? (
                <p className='mc-v2-note'>No connector gates reported yet.</p>
              ) : (
                <div className='mc-swarm-auto-list'>
                  {connectors.map(connector => {
                    const isWarn = connector.enabled && connector.n8nActive === false
                    const key = `automation:${connector.actionType}`

                    return (
                      <div
                        key={connector.actionType}
                        role='button'
                        tabIndex={0}
                        aria-pressed={selectedKey === key}
                        className='mc-swarm-node mc-swarm-auto-node'
                        data-highlight={highlightState(key)}
                        onClick={() => toggleNode({ kind: 'automation', actionType: connector.actionType }, key)}
                        onKeyDown={event =>
                          handleKey(event, () =>
                            toggleNode({ kind: 'automation', actionType: connector.actionType }, key)
                          )
                        }
                      >
                        <div className='mc-swarm-auto-copy'>
                          <strong>{connector.label}</strong>
                          <small>{connector.app}</small>
                        </div>
                        <span
                          className='mc-wf-light'
                          data-on={connector.enabled && !isWarn ? 'true' : undefined}
                          data-state={isWarn ? 'warn' : undefined}
                          title={connector.enabled ? (isWarn ? 'n8n workflow inactive' : 'Active') : 'Disabled'}
                          aria-label={connector.enabled ? (isWarn ? 'Warning' : 'Connected') : 'Disabled'}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          <FlowLink reducedMotion={reducedMotion} />

          {/* Stage 3: Owner Approval Gate */}
          <div
            role='button'
            tabIndex={0}
            aria-pressed={selectedKey === 'gate'}
            className='mc-swarm-node mc-swarm-stage-card is-gate'
            data-tone={pendingApprovals > 0 ? 'wait' : 'good'}
            data-highlight={highlightState('gate')}
            onClick={() => toggleNode({ kind: 'gate' }, 'gate')}
            onKeyDown={event => handleKey(event, () => toggleNode({ kind: 'gate' }, 'gate'))}
          >
            <span className='mc-wf-chip' data-tone={pendingApprovals > 0 ? 'wait' : 'good'}>
              <ShieldCheck size={11} aria-hidden='true' />
              {pendingApprovals > 0 ? `${pendingApprovals} waiting` : 'Clear'}
            </span>
            <div className='mc-swarm-stage-body'>
              <span className='mc-swarm-icon' data-tone={pendingApprovals > 0 ? 'wait' : 'good'}>
                <ShieldCheck size={15} aria-hidden='true' />
              </span>
              <div className='mc-swarm-stage-copy'>
                <strong>Owner approval</strong>
                <small>
                  {pendingApprovals > 0
                    ? `${pendingApprovals} staged ${pendingApprovals === 1 ? 'action' : 'actions'} need review`
                    : 'All external writes gated'}
                </small>
              </div>
            </div>
          </div>

          <FlowLink reducedMotion={reducedMotion} />

          {/* Stage 4: Output Apps */}
          <div
            role='button'
            tabIndex={0}
            aria-pressed={selectedKey === 'output'}
            className='mc-swarm-node mc-swarm-stage-card'
            data-highlight={highlightState('output')}
            onClick={() => toggleNode({ kind: 'output' }, 'output')}
            onKeyDown={event => handleKey(event, () => toggleNode({ kind: 'output' }, 'output'))}
          >
            <span className='mc-wf-chip'>
              <Plug size={11} aria-hidden='true' />
              Output apps
            </span>
            <div className='mc-swarm-stage-body'>
              <span className='mc-swarm-icon is-ink'>
                <Layers size={15} aria-hidden='true' />
              </span>
              <div className='mc-swarm-stage-copy'>
                <strong>
                  {outputApps.length > 0
                    ? `${outputApps.filter(a => a.enabled > 0).length}/${outputApps.length} connected`
                    : 'Drafts & artifacts'}
                </strong>
                <small>
                  {outputApps.length > 0
                    ? outputApps
                        .slice(0, 3)
                        .map(a => a.app)
                        .join(', ')
                    : 'Recorded receipts'}
                </small>
              </div>
            </div>
          </div>
        </div>

        {/* Selection Detail Drawer */}
        {selected ? (
          <div className='mc-swarm-detail' role='region' aria-label='Selected swarm node details'>
            <div className='mc-swarm-detail-copy'>
              {selected.kind === 'agent' && selectedAgent && (
                <>
                  <div className='mc-swarm-detail-head'>
                    <AgentAvatar id={selectedAgent.slug} name={selectedAgent.name} size={28} />
                    <strong>{selectedAgent.name}</strong>
                    <span className='mc-wf-chip'>{selectedAgent.profile}</span>
                    <span className='mc-wf-chip'>{selectedAgent.modelTier} tier</span>
                    <span className='mc-wf-chip'>{selectedAgent.toolPolicy.replaceAll('_', ' ')}</span>
                  </div>
                  <p className='mc-v2-note'>
                    <strong>Hand-offs from:</strong>{' '}
                    {agentConnections.fromProfiles.size > 0
                      ? Array.from(agentConnections.fromProfiles).join(', ')
                      : 'Mission intake'}
                    {' · '}
                    <strong>Hands off to:</strong>{' '}
                    {agentConnections.toProfiles.size > 0
                      ? Array.from(agentConnections.toProfiles).join(', ')
                      : 'Owner approval gate'}
                    {agentConnections.consultProfiles.size > 0 && (
                      <>
                        {' · '}
                        <MessagesSquare size={11} style={{ verticalAlign: '-1px', marginRight: 3 }} aria-hidden='true' />
                        <strong>Consults:</strong> {Array.from(agentConnections.consultProfiles).join(', ')}
                      </>
                    )}
                  </p>
                  {selectedAgent.toolAllowlist.length > 0 && (
                    <div className='mc-wf-chip-row'>
                      {selectedAgent.toolAllowlist.map(toolId => {
                        const meta = TOOL_LABEL_BY_ID.get(toolId)

                        return (
                          <span
                            key={toolId}
                            className='mc-wf-chip'
                            data-tone={meta?.access === 'safe write' ? 'wait' : undefined}
                          >
                            {meta?.label ?? toolId} ({meta?.access ?? 'read'})
                          </span>
                        )
                      })}
                    </div>
                  )}
                </>
              )}

              {selected.kind === 'automation' && selectedConnector && (
                <>
                  <div className='mc-swarm-detail-head'>
                    <strong>{selectedConnector.label}</strong>
                    <span className='mc-wf-chip'>{selectedConnector.app}</span>
                    <span
                      className='mc-wf-chip'
                      data-tone={
                        !selectedConnector.enabled
                          ? undefined
                          : selectedConnector.n8nActive === false
                            ? 'wait'
                            : 'good'
                      }
                    >
                      {!selectedConnector.enabled
                        ? 'Disabled'
                        : selectedConnector.n8nActive === false
                          ? 'n8n workflow inactive'
                          : 'Active gate'}
                    </span>
                  </div>
                  <p className='mc-v2-note'>
                    Webhook route: <code>{selectedConnector.webhook}</code>. Every execution requires an owner approval token.
                  </p>
                </>
              )}

              {selected.kind === 'trigger' && (
                <>
                  <strong>Mission intake</strong>
                  <p className='mc-v2-note'>
                    {missions.length} total {missions.length === 1 ? 'mission' : 'missions'} involve {department} (
                    {openMissions.length} open). Triggered manually, by scheduled workflows, or via intake keys.
                  </p>
                </>
              )}

              {selected.kind === 'gate' && (
                <>
                  <strong>Owner approval gate</strong>
                  <p className='mc-v2-note'>
                    {pendingApprovals > 0
                      ? `${pendingApprovals} staged action${pendingApprovals === 1 ? '' : 's'} awaiting your review before firing n8n webhooks.`
                      : `No staged actions pending for ${department}. External writes remain paused until approved.`}
                  </p>
                </>
              )}

              {selected.kind === 'output' && (
                <>
                  <strong>Connected output apps</strong>
                  <div className='mc-wf-chip-row'>
                    {outputApps.length > 0 ? (
                      outputApps.map(item => (
                        <span
                          key={item.app}
                          className='mc-wf-chip'
                          data-tone={item.warn ? 'wait' : item.enabled > 0 ? 'good' : undefined}
                        >
                          {item.app}: {item.enabled}/{item.total} on
                        </span>
                      ))
                    ) : (
                      <span className='mc-v2-note'>No external output connectors configured yet.</span>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className='mc-swarm-detail-actions'>
              {latestMission && (
                <button
                  type='button'
                  className='mc-v2-btn is-sm is-primary'
                  onClick={() => onOpenMission(latestMission.id)}
                >
                  Inspect canvas
                  <ArrowRight size={13} aria-hidden='true' />
                </button>
              )}
              <button
                type='button'
                className='mc-v2-btn is-sm'
                onClick={() => setSelected(null)}
                aria-label='Clear node selection'
              >
                <X size={13} aria-hidden='true' />
                Clear
              </button>
            </div>
          </div>
        ) : (
          <p className='mc-swarm-hint'>Click any agent, gate, or stage node to highlight its connected hand-offs and consults.</p>
        )}
      </div>
    </div>
  )
}
