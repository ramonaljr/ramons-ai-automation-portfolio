'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import {
  CheckSquare,
  Database,
  FileSignature,
  HardDrive,
  Mail,
  MessageSquare,
  Plug,
  Receipt,
  Table2
} from 'lucide-react'

import { agentTitle } from '@/lib/mission-control/agent-identity'
import type { AgentOsSummary } from '@/lib/mission-control/agentos-metrics'
import { summarizeConsultPairs, type Consult } from '@/lib/mission-control/consults'
import { connectorLight } from '@/lib/mission-control/connector-light'

import type { ConnectorStatus } from '../mission-control-context'
import { AgentAvatar } from './agent-avatar'

type CollectiveSummary = AgentOsSummary['collectives'][number]

const DEPT_CONNECTORS: Record<string, string[]> = {
  nash: ['slack_brief', 'clickup_kickoff'],
  miku: ['slack_brief', 'drive_artifact'],
  'sales-revenue-ops': ['crm_update', 'email_draft', 'contract_send'],
  'delivery-client-ops': ['clickup_kickoff', 'drive_artifact', 'slack_brief'],
  'finance-back-office': ['invoice_draft', 'sheet_row', 'contract_send'],
  marketing: ['email_draft', 'drive_artifact'],
  'client-success': ['email_draft', 'slack_brief', 'crm_update'],
  'engineering-data': ['sheet_row', 'drive_artifact'],
  qa: ['clickup_kickoff', 'slack_brief'],
  operations: ['slack_brief', 'sheet_row']
}

// Layout preference for the map only. Which agents appear comes from the registry roster; an agent
// the roster adds that is not listed here follows these in roster order. Nash (Chief of Staff) and
// Miku (Orchestrator) sit in the command column: Nash refines the request, Miku routes the work.
const AGENT_ORDER = [
  'qa',
  'operations',
  'delivery-client-ops',
  'engineering-data',
  'marketing',
  'client-success',
  'sales-revenue-ops',
  'finance-back-office'
]

const TOOL_ORDER = [
  'slack_brief',
  'clickup_kickoff',
  'drive_artifact',
  'sheet_row',
  'email_draft',
  'crm_update',
  'contract_send',
  'invoice_draft'
]

type NodeKind = 'lead' | 'agent' | 'tool'

function ToolIcon({ actionType, size = 15 }: { actionType: string; size?: number }) {
  switch (actionType) {
    case 'slack_brief':
      return <MessageSquare size={size} aria-hidden='true' />
    case 'clickup_kickoff':
      return <CheckSquare size={size} aria-hidden='true' />
    case 'drive_artifact':
      return <HardDrive size={size} aria-hidden='true' />
    case 'sheet_row':
      return <Table2 size={size} aria-hidden='true' />
    case 'email_draft':
      return <Mail size={size} aria-hidden='true' />
    case 'crm_update':
      return <Database size={size} aria-hidden='true' />
    case 'contract_send':
      return <FileSignature size={size} aria-hidden='true' />
    case 'invoice_draft':
      return <Receipt size={size} aria-hidden='true' />
    default:
      return <Plug size={size} aria-hidden='true' />
  }
}

export function AgentMapGraph({
  collectives,
  leadId = 'nash',
  orchestratorId = 'miku',
  connectors,
  consults = [],
  selectedAgentId,
  onSelectAgent
}: {
  collectives: CollectiveSummary[]
  leadId?: string
  orchestratorId?: string
  connectors: ConnectorStatus[]
  consults?: Consult[]
  selectedAgentId: string | null
  onSelectAgent: (id: string | null) => void
}) {
  const [selectedTool, setSelectedTool] = useState<string | null>(null)
  const [hoveredNodeKey, setHoveredNodeKey] = useState<string | null>(null)
  const [containerWidth, setContainerWidth] = useState<number>(960)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const el = wrapRef.current

    if (!el) return

    const updateWidth = () => {
      const next = Math.round(el.clientWidth)

      if (next > 0) {
        setContainerWidth(prev => (prev === next ? prev : next))
      }
    }

    const rafId = window.requestAnimationFrame(updateWidth)

    if (typeof ResizeObserver === 'undefined') {
      return () => window.cancelAnimationFrame(rafId)
    }

    const observer = new ResizeObserver(() => {
      updateWidth()
    })

    observer.observe(el)

    return () => {
      window.cancelAnimationFrame(rafId)
      observer.disconnect()
    }
  }, [])

  const lead = useMemo(
    () => collectives.find(c => c.id === leadId) ?? collectives[0] ?? null,
    [collectives, leadId]
  )

  const orchestrator = useMemo(
    () => collectives.find(c => c.id === orchestratorId && c.id !== lead?.id) ?? null,
    [collectives, lead?.id, orchestratorId]
  )

  // Who the department agents hang from: Miku when she is on the roster, otherwise Nash.
  const router = orchestrator ?? lead

  const middleAgents = useMemo(() => {
    const rest = collectives.filter(c => c.id !== lead?.id && c.id !== orchestrator?.id)

    return [...rest].sort((a, b) => {
      const ia = AGENT_ORDER.indexOf(a.id)
      const ib = AGENT_ORDER.indexOf(b.id)

      if (ia !== -1 && ib !== -1) return ia - ib
      if (ia !== -1) return -1
      if (ib !== -1) return 1

      return 0
    })
  }, [collectives, lead?.id, orchestrator?.id])

  const consultPairs = useMemo(() => summarizeConsultPairs(consults), [consults])

  const toolNodes = useMemo(() => {
    return [...connectors].sort((a, b) => {
      const ia = TOOL_ORDER.indexOf(a.actionType)
      const ib = TOOL_ORDER.indexOf(b.actionType)

      if (ia !== -1 && ib !== -1) return ia - ib
      if (ia !== -1) return -1
      if (ib !== -1) return 1

      return 0
    })
  }, [connectors])

  const layout = useMemo(() => {
    const stageW = Math.max(780, containerWidth)
    const padX = 24
    const headerBandH = 34
    const padY = 16
    const nodeH = 48
    const rowGap = 8
    const nodeW = Math.min(250, Math.max(190, Math.floor((stageW - padX * 2) * 0.25)))
    const colGap = Math.max(64, Math.floor((stageW - padX * 2 - nodeW * 3) / 2))

    const maxRows = Math.max(1, middleAgents.length, toolNodes.length)
    const contentH = maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap
    const stageH = headerBandH + padY * 2 + contentH
    const bodyTop = headerBandH + padY

    const leadX = padX
    const agentX = padX + nodeW + colGap
    const toolX = stageW - padX - nodeW

    // Command column: Nash above Miku, joined by the hand-off edge, centred on the agent column.
    const chainGap = 40
    const commandH = orchestrator ? nodeH * 2 + chainGap : nodeH
    const commandTop = bodyTop + (contentH - commandH) / 2
    const leadPos = lead ? { x: leadX, y: commandTop } : null
    const orchestratorPos = orchestrator ? { x: leadX, y: commandTop + (lead ? nodeH + chainGap : 0) } : null
    const routerPos = orchestrator ? orchestratorPos : leadPos

    const agentColH = middleAgents.length * nodeH + Math.max(0, middleAgents.length - 1) * rowGap
    const agentStartY = bodyTop + (contentH - agentColH) / 2

    const agentPos = new Map(
      middleAgents.map((a, idx) => [a.id, { x: agentX, y: agentStartY + idx * (nodeH + rowGap) }])
    )

    const toolColH = toolNodes.length * nodeH + Math.max(0, toolNodes.length - 1) * rowGap
    const toolStartY = bodyTop + (contentH - toolColH) / 2

    const toolPos = new Map(
      toolNodes.map((t, idx) => [t.actionType, { x: toolX, y: toolStartY + idx * (nodeH + rowGap) }])
    )

    const edges: {
      id: string
      from: string
      to: string
      d: string
      x1: number
      y1: number
      x2: number
      y2: number
      consult?: { count: number; open: number; labelX: number; labelY: number }
    }[] = []

    if (lead && leadPos && orchestrator && orchestratorPos) {
      const x = leadPos.x + nodeW / 2
      const y1 = leadPos.y + nodeH
      const y2 = orchestratorPos.y

      edges.push({
        id: `${lead.id}->${orchestrator.id}`,
        from: lead.id,
        to: orchestrator.id,
        d: `M ${x} ${y1} L ${x} ${y2}`,
        x1: x,
        y1,
        x2: x,
        y2
      })
    }

    if (router && routerPos) {
      for (const a of middleAgents) {
        const pos = agentPos.get(a.id)

        if (!pos) continue
        const x1 = routerPos.x + nodeW
        const y1 = routerPos.y + nodeH / 2
        const x2 = pos.x
        const y2 = pos.y + nodeH / 2
        const dx = (x2 - x1) * 0.5

        edges.push({
          id: `${router.id}->${a.id}`,
          from: router.id,
          to: a.id,
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
          x1,
          y1,
          x2,
          y2
        })
      }
    }

    for (const a of middleAgents) {
      const aPos = agentPos.get(a.id)

      if (!aPos) continue

      const linkedTypes = DEPT_CONNECTORS[a.id] ?? []

      for (const t of toolNodes) {
        if (!linkedTypes.includes(t.actionType)) continue
        const tPos = toolPos.get(t.actionType)

        if (!tPos) continue
        const x1 = aPos.x + nodeW
        const y1 = aPos.y + nodeH / 2
        const x2 = tPos.x
        const y2 = tPos.y + nodeH / 2
        const dx = (x2 - x1) * 0.5

        edges.push({
          id: `${a.id}->${t.actionType}`,
          from: a.id,
          to: t.actionType,
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
          x1,
          y1,
          x2,
          y2
        })
      }
    }

    // Consult edges: one per asking -> asked pair, drawn as dashed arcs on the lower half of the
    // node sides so they never overlap the routing edges. Between two agents the arc bulges into
    // the gap on the left of the agent column.
    const nodePos = (id: string) =>
      id === lead?.id ? leadPos : id === orchestrator?.id ? orchestratorPos : agentPos.get(id)

    for (const pair of consultPairs) {
      const from = nodePos(pair.from)
      const to = nodePos(pair.to)

      if (!from || !to || pair.from === pair.to) continue
      const fromIsLead = pair.from === lead?.id || pair.from === orchestrator?.id
      const y1 = from.y + nodeH / 2 + 12
      const y2 = to.y + nodeH / 2 + 12

      if (fromIsLead) {
        const x1 = from.x + nodeW
        const x2 = to.x
        const dx = (x2 - x1) * 0.5

        edges.push({
          id: `consult:${pair.from}->${pair.to}`,
          from: pair.from,
          to: pair.to,
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`,
          x1,
          y1,
          x2,
          y2,
          consult: { count: pair.count, open: pair.open, labelX: (x1 + x2) / 2, labelY: (y1 + y2) / 2 - 4 }
        })
      } else {
        const x = to.x
        const rows = Math.abs(y2 - y1) / (nodeH + rowGap)
        const bulge = Math.min(Math.floor(colGap / 2) - 6, 16 + rows * 6)

        edges.push({
          id: `consult:${pair.from}->${pair.to}`,
          from: pair.from,
          to: pair.to,
          d: `M ${x} ${y1} C ${x - bulge} ${y1}, ${x - bulge} ${y2}, ${x} ${y2}`,
          x1: x,
          y1,
          x2: x,
          y2,
          consult: { count: pair.count, open: pair.open, labelX: x - bulge * 0.75 - 8, labelY: (y1 + y2) / 2 + 4 }
        })
      }
    }

    return {
      nodeW,
      nodeH,
      stageW,
      stageH,
      leadX,
      agentX,
      toolX,
      leadPos,
      orchestratorPos,
      agentPos,
      toolPos,
      edges
    }
  }, [consultPairs, containerWidth, lead, middleAgents, orchestrator, router, toolNodes])

  const activeNodeKey = selectedTool ?? selectedAgentId ?? hoveredNodeKey

  const highlightedNodes = useMemo(() => {
    if (!activeNodeKey) return new Set<string>()
    const set = new Set<string>([activeNodeKey])

    for (const edge of layout.edges) {
      if (edge.from === activeNodeKey) set.add(edge.to)
      if (edge.to === activeNodeKey) set.add(edge.from)
    }

    if (lead && activeNodeKey !== lead.id && set.size > 1) {
      set.add(lead.id)
      if (orchestrator) set.add(orchestrator.id)
    }

    return set
  }, [activeNodeKey, layout.edges, lead, orchestrator])

  const inspectedNode = useMemo(() => {
    const nameOf = (id: string) => collectives.find(c => c.id === id)?.name ?? id

    const consultConnections = (id: string) =>
      consultPairs.flatMap(pair => {
        const meta = `${pair.count} consult${pair.count === 1 ? '' : 's'}${pair.open ? ` · ${pair.open} open` : ''}`

        if (pair.from === id) return [{ label: `Consulted ${nameOf(pair.to)}`, meta }]
        if (pair.to === id) return [{ label: `Consulted by ${nameOf(pair.from)}`, meta }]

        return []
      })

    if (selectedTool) {
      const tool = toolNodes.find(t => t.actionType === selectedTool)

      if (tool) {
        const callers = middleAgents.filter(a => (DEPT_CONNECTORS[a.id] ?? []).includes(tool.actionType))

        return {
          kind: 'tool' as NodeKind,
          id: tool.actionType,
          title: tool.app || tool.label,
          subtitle: tool.label,
          status: connectorLight(tool).label,
          detail: tool.webhook,
          connections: callers.map(c => ({ label: `Called by ${c.name}`, meta: `${c.totalRuns} runs` }))
        }
      }
    }

    const agent = collectives.find(c => c.id === (selectedAgentId ?? lead?.id))

    if (!agent) return null

    if (agent.id === lead?.id && orchestrator) {
      return {
        kind: 'lead' as NodeKind,
        id: agent.id,
        title: agentTitle(agent.id, agent.name, agent.department),
        subtitle: `Reviews and sharpens your request · ${agent.modelServed || 'Standby'}`,
        status: agent.status,
        detail: agent.latestAction || 'Ready to review your next request',
        connections: [
          { label: `Hands the refined brief to ${orchestrator.name}`, meta: orchestrator.status },
          ...consultConnections(agent.id)
        ]
      }
    }

    if (agent.id === router?.id) {
      return {
        kind: 'lead' as NodeKind,
        id: agent.id,
        title: agentTitle(agent.id, agent.name, agent.department),
        subtitle: `Plans missions and routes the work · ${agent.modelServed || 'Standby'}`,
        status: agent.status,
        detail: agent.latestAction || 'Ready for mission dispatch',
        connections: [
          ...(orchestrator && lead ? [{ label: `Gets the brief from ${lead.name}`, meta: lead.status }] : []),
          ...middleAgents.map(dept => ({
            label: `Routes to ${dept.name}`,
            meta: `${dept.totalRuns} runs · ${dept.status}`
          })),
          ...consultConnections(agent.id)
        ]
      }
    }

    const linked = toolNodes.filter(t => (DEPT_CONNECTORS[agent.id] ?? []).includes(t.actionType))

    return {
      kind: 'agent' as NodeKind,
      id: agent.id,
      title: agentTitle(agent.id, agent.name, agent.department),
      subtitle: `${agent.department} · ${agent.modelServed || 'Hermes'}`,
      status: agent.status,
      detail: agent.latestAction || 'Standing by for mission assignment',
      connections: [
        ...(router ? [{ label: `Orchestrated by ${router.name}`, meta: router.status }] : []),
        ...linked.map(t => ({ label: `Calls ${t.app}`, meta: connectorLight(t).label })),
        ...consultConnections(agent.id)
      ]
    }
  }, [collectives, consultPairs, lead, middleAgents, orchestrator, router, selectedAgentId, selectedTool, toolNodes])

  const totalCalls = collectives.reduce((sum, c) => sum + c.totalRuns, 0)

  return (
    <section className='mc-map-panel' aria-label='Interactive Agent and Tool Map'>
      <div className='mc-map-header'>
        <div>
          <span className='aos-eyebrow'>Agent map</span>
          <h2>
            {collectives.length} agents · {toolNodes.filter(t => connectorLight(t).state === 'on').length}/{toolNodes.length} tools live
          </h2>
        </div>
        <span className='mc-pill mc-pill-subtle'>
          {totalCalls} total runs
          {consults.length ? ` · ${consults.length} consult${consults.length === 1 ? '' : 's'}` : ''}
        </span>
      </div>

      <div ref={wrapRef} className='mc-map-canvas-wrap'>
        <div className='mc-map-svg-stage' style={{ width: layout.stageW, height: layout.stageH }}>
          <div className='mc-map-col-label' style={{ left: layout.leadX, width: layout.nodeW }}>
            <span>COMMAND</span>
            <b>{(lead ? 1 : 0) + (orchestrator ? 1 : 0)}</b>
          </div>
          <div className='mc-map-col-label' style={{ left: layout.agentX, width: layout.nodeW }}>
            <span>AGENTS</span>
            <b>{middleAgents.length}</b>
          </div>
          <div className='mc-map-col-label' style={{ left: layout.toolX, width: layout.nodeW }}>
            <span>TOOLS</span>
            <b>{toolNodes.length}</b>
          </div>

          <svg
            className='mc-map-svg-edges'
            width={layout.stageW}
            height={layout.stageH}
            viewBox={`0 0 ${layout.stageW} ${layout.stageH}`}
            aria-hidden='true'
          >
            {layout.edges.map(edge => {
              const highlighted = Boolean(
                activeNodeKey && highlightedNodes.has(edge.from) && highlightedNodes.has(edge.to)
              )

              return (
                <g key={edge.id}>
                  <path
                    d={edge.d}
                    className={edge.consult ? 'mc-map-edge mc-map-edge-consult' : 'mc-map-edge'}
                    data-open={edge.consult && edge.consult.open > 0 ? 'true' : undefined}
                    data-highlighted={highlighted ? 'true' : undefined}
                    data-dimmed={activeNodeKey && !highlighted ? 'true' : undefined}
                  />
                  {edge.consult && (
                    <>
                      <circle cx={edge.x2} cy={edge.y2} r={3} className='mc-map-edge-consult-dot' />
                      <text
                        x={edge.consult.labelX}
                        y={edge.consult.labelY}
                        className='mc-map-edge-consult-label'
                        textAnchor='middle'
                      >
                        {edge.consult.count > 1 ? `ask ×${edge.consult.count}` : 'ask'}
                      </text>
                    </>
                  )}
                  {highlighted && (
                    <>
                      <circle cx={edge.x1} cy={edge.y1} r={2.5} className='mc-map-edge-dot' />
                      <circle cx={edge.x2} cy={edge.y2} r={2.5} className='mc-map-edge-dot' />
                    </>
                  )}
                </g>
              )
            })}
          </svg>

          {[
            lead && layout.leadPos ? { agent: lead, pos: layout.leadPos } : null,
            orchestrator && layout.orchestratorPos ? { agent: orchestrator, pos: layout.orchestratorPos } : null
          ].map(node => {
            if (!node) return null
            const { agent, pos } = node
            const title = agentTitle(agent.id, agent.name, agent.department)

            return (
              <button
                key={agent.id}
                type='button'
                className='mc-map-node'
                style={{ left: pos.x, top: pos.y, width: layout.nodeW, height: layout.nodeH }}
                title={title}
                data-highlighted={activeNodeKey ? highlightedNodes.has(agent.id) : undefined}
                data-dimmed={activeNodeKey && !highlightedNodes.has(agent.id) ? 'true' : undefined}
                onMouseEnter={() => setHoveredNodeKey(agent.id)}
                onMouseLeave={() => setHoveredNodeKey(prev => (prev === agent.id ? null : prev))}
                onClick={() => {
                  setSelectedTool(null)
                  onSelectAgent(selectedAgentId === agent.id ? null : agent.id)
                }}
              >
                <AgentAvatar id={agent.id} size={30} />
                <span className='mc-map-node-copy'>
                  <strong>{title}</strong>
                  <span>
                    {agent.status} · {agent.totalRuns} runs
                  </span>
                </span>
                <span className='mc-map-status-dot' data-status={agent.status} aria-hidden='true' />
              </button>
            )
          })}

          {middleAgents.map(agent => {
            const pos = layout.agentPos.get(agent.id)

            if (!pos) return null
            const highlighted = Boolean(activeNodeKey && highlightedNodes.has(agent.id))

            return (
              <button
                key={agent.id}
                type='button'
                className='mc-map-node'
                style={{ left: pos.x, top: pos.y, width: layout.nodeW, height: layout.nodeH }}
                title={agentTitle(agent.id, agent.name, agent.department)}
                data-highlighted={highlighted ? 'true' : undefined}
                data-dimmed={activeNodeKey && !highlighted ? 'true' : undefined}
                onMouseEnter={() => setHoveredNodeKey(agent.id)}
                onMouseLeave={() => setHoveredNodeKey(prev => (prev === agent.id ? null : prev))}
                onClick={() => {
                  setSelectedTool(null)
                  onSelectAgent(selectedAgentId === agent.id ? null : agent.id)
                }}
              >
                <AgentAvatar id={agent.id} size={30} />
                <span className='mc-map-node-copy'>
                  <strong>{agentTitle(agent.id, agent.name, agent.department)}</strong>
                  <span>
                    {agent.status} · {agent.totalRuns} runs
                  </span>
                </span>
                <span className='mc-map-status-dot' data-status={agent.status} aria-hidden='true' />
              </button>
            )
          })}

          {toolNodes.map(tool => {
            const pos = layout.toolPos.get(tool.actionType)

            if (!pos) return null
            const highlighted = Boolean(activeNodeKey && highlightedNodes.has(tool.actionType))

            return (
              <button
                key={tool.actionType}
                type='button'
                className='mc-map-node'
                style={{ left: pos.x, top: pos.y, width: layout.nodeW, height: layout.nodeH }}
                data-highlighted={highlighted ? 'true' : undefined}
                data-dimmed={activeNodeKey && !highlighted ? 'true' : undefined}
                onMouseEnter={() => setHoveredNodeKey(tool.actionType)}
                onMouseLeave={() => setHoveredNodeKey(prev => (prev === tool.actionType ? null : prev))}
                onClick={() => {
                  onSelectAgent(null)
                  setSelectedTool(prev => (prev === tool.actionType ? null : tool.actionType))
                }}
              >
                <span className='mc-map-tool-badge' aria-hidden='true'>
                  <ToolIcon actionType={tool.actionType} size={15} />
                </span>
                <span className='mc-map-node-copy'>
                  <strong>{tool.app}</strong>
                  <span title={connectorLight(tool).hint}>{connectorLight(tool).label}</span>
                </span>
                <span
                  className='mc-map-status-dot'
                  data-status={connectorLight(tool).state === 'on' ? 'enabled' : 'disabled'}
                  aria-hidden='true'
                />
              </button>
            )
          })}
        </div>
      </div>

      {inspectedNode && (
        <div className='mc-map-inspector'>
          <div style={{ display: 'grid', gap: 6, alignContent: 'start' }}>
            <div className='mc-map-inspector-head'>
              {inspectedNode.kind === 'tool' ? (
                <span className='mc-map-tool-badge' aria-hidden='true'>
                  <ToolIcon actionType={inspectedNode.id} size={16} />
                </span>
              ) : (
                <AgentAvatar id={inspectedNode.id} name={inspectedNode.title} size={36} />
              )}
              <div style={{ display: 'grid', gap: 2 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>{inspectedNode.title}</strong>
                  <span className='mc-pill mc-pill-subtle'>{inspectedNode.status}</span>
                </div>
                <span style={{ fontSize: '0.875rem', color: 'var(--mc-secondary)' }}>{inspectedNode.subtitle}</span>
              </div>
            </div>
            <span style={{ fontSize: '0.875rem', color: 'var(--mc-ink)' }}>{inspectedNode.detail}</span>
          </div>
          <div className='mc-map-conn-list'>
            <span className='aos-eyebrow'>Connections ({inspectedNode.connections.length})</span>
            <div className={inspectedNode.connections.length > 4 ? 'mc-map-conn-grid' : 'mc-map-conn-stack'}>
              {inspectedNode.connections.map((conn, idx) => (
                <div key={idx} className='mc-map-conn-row'>
                  <span>{conn.label}</span>
                  <strong>{conn.meta}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
