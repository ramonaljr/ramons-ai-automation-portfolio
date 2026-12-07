'use client'

import { useMemo, useState } from 'react'

import { Bot, Cpu, Plug } from 'lucide-react'

import type { AgentOsSummary } from '@/lib/mission-control/agentos-metrics'

type CollectiveSummary = AgentOsSummary['collectives'][number]

import type { ConnectorStatus } from '../mission-control-context'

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

type NodeKind = 'lead' | 'agent' | 'tool'

export function AgentMapGraph({
  collectives,
  connectors,
  selectedAgentId,
  onSelectAgent
}: {
  collectives: CollectiveSummary[]
  connectors: ConnectorStatus[]
  selectedAgentId: string | null
  onSelectAgent: (id: string | null) => void
}) {
  const [selectedTool, setSelectedTool] = useState<string | null>(null)

  const lead = useMemo(
    () => collectives.find(c => c.id === 'nash') ?? collectives[0] ?? null,
    [collectives]
  )

  const middleAgents = useMemo(() => {
    const rest = collectives.filter(c => c.id !== lead?.id)
    const active = rest.filter(c => c.status !== 'dormant')

    return (active.length > 0 ? active : rest).slice(0, 5)
  }, [collectives, lead?.id])

  const toolNodes = useMemo(() => connectors.slice(0, 5), [connectors])

  const layout = useMemo(() => {
    const nodeW = 190
    const nodeH = 48
    const rowGap = 12
    const padX = 18
    const padY = 20
    const colGap = 76
    const maxRows = Math.max(1, middleAgents.length, toolNodes.length)
    const stageH = padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap
    const stageW = padX * 2 + nodeW * 3 + colGap * 2

    const leadPos = lead
      ? { x: padX, y: (stageH - nodeH) / 2 }
      : null

    const agentColH = middleAgents.length * nodeH + Math.max(0, middleAgents.length - 1) * rowGap
    const agentStartY = (stageH - agentColH) / 2
    const agentX = padX + nodeW + colGap

    const agentPos = new Map(
      middleAgents.map((a, idx) => [a.id, { x: agentX, y: agentStartY + idx * (nodeH + rowGap) }])
    )

    const toolColH = toolNodes.length * nodeH + Math.max(0, toolNodes.length - 1) * rowGap
    const toolStartY = (stageH - toolColH) / 2
    const toolX = padX + (nodeW + colGap) * 2

    const toolPos = new Map(
      toolNodes.map((t, idx) => [t.actionType, { x: toolX, y: toolStartY + idx * (nodeH + rowGap) }])
    )

    const edges: { id: string; from: string; to: string; d: string }[] = []

    if (lead && leadPos) {
      for (const a of middleAgents) {
        const pos = agentPos.get(a.id)

        if (!pos) continue
        const x1 = leadPos.x + nodeW
        const y1 = leadPos.y + nodeH / 2
        const x2 = pos.x
        const y2 = pos.y + nodeH / 2
        const dx = (x2 - x1) * 0.5

        edges.push({
          id: `${lead.id}->${a.id}`,
          from: lead.id,
          to: a.id,
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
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
          d: `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`
        })
      }
    }

    return { nodeW, nodeH, stageW, stageH, leadPos, agentPos, toolPos, edges }
  }, [lead, middleAgents, toolNodes])

  const activeNodeKey = selectedTool ?? selectedAgentId

  const highlightedNodes = useMemo(() => {
    if (!activeNodeKey) return new Set<string>()
    const set = new Set<string>([activeNodeKey])

    for (const edge of layout.edges) {
      if (edge.from === activeNodeKey) set.add(edge.to)
      if (edge.to === activeNodeKey) set.add(edge.from)
    }

    if (lead && activeNodeKey !== lead.id && set.size > 1) {
      set.add(lead.id)
    }

    return set
  }, [activeNodeKey, layout.edges, lead])

  const inspectedNode = useMemo(() => {
    if (selectedTool) {
      const tool = toolNodes.find(t => t.actionType === selectedTool)

      if (tool) {
        const callers = middleAgents.filter(a => (DEPT_CONNECTORS[a.id] ?? []).includes(tool.actionType))

        return {
          kind: 'tool' as NodeKind,
          title: tool.app || tool.label,
          subtitle: tool.label,
          status: tool.enabled ? 'Enabled' : 'Disabled',
          detail: tool.webhook,
          connections: callers.map(c => ({ label: `Called by ${c.name}`, meta: `${c.totalRuns} runs` }))
        }
      }
    }

    const agent = collectives.find(c => c.id === (selectedAgentId ?? lead?.id))

    if (!agent) return null
    const linked = toolNodes.filter(t => (DEPT_CONNECTORS[agent.id] ?? []).includes(t.actionType))

    return {
      kind: (agent.id === lead?.id ? 'lead' : 'agent') as NodeKind,
      title: agent.name,
      subtitle: `${agent.department} · ${agent.modelServed || 'Hermes'}`,
      status: agent.status,
      detail: agent.latestAction || 'Ready for mission dispatch',
      connections: [
        ...(agent.id !== lead?.id && lead ? [{ label: `Called by ${lead.name}`, meta: `${lead.totalRuns} runs` }] : []),
        ...linked.map(t => ({ label: `Calls ${t.app}`, meta: t.enabled ? 'Enabled' : 'Off' }))
      ]
    }
  }, [collectives, lead, middleAgents, selectedAgentId, selectedTool, toolNodes])

  const totalCalls = collectives.reduce((sum, c) => sum + c.totalRuns, 0)

  return (
    <section className='mc-map-panel' aria-label='Interactive Agent and Tool Map'>
      <div className='mc-map-header'>
        <div>
          <span className='aos-eyebrow'>AGENT MAP</span>
          <h2>
            {collectives.length} agents · {toolNodes.filter(t => t.enabled).length}/{toolNodes.length} tools active
          </h2>
        </div>
        <span className='mc-pill mc-pill-subtle'>{totalCalls} total runs</span>
      </div>

      <div className='mc-map-canvas-wrap'>
        <div className='mc-map-svg-stage' style={{ width: layout.stageW, height: layout.stageH }}>
          <svg
            className='mc-map-svg-edges'
            width={layout.stageW}
            height={layout.stageH}
            viewBox={`0 0 ${layout.stageW} ${layout.stageH}`}
            aria-hidden='true'
          >
            {layout.edges.map(edge => {
              const highlighted = Boolean(activeNodeKey && highlightedNodes.has(edge.from) && highlightedNodes.has(edge.to))

              return (
                <path
                  key={edge.id}
                  d={edge.d}
                  className='mc-map-edge'
                  data-highlighted={highlighted ? 'true' : undefined}
                  data-dimmed={activeNodeKey && !highlighted ? 'true' : undefined}
                />
              )
            })}
          </svg>

          {lead && layout.leadPos && (
            <button
              type='button'
              className='mc-map-node'
              style={{ left: layout.leadPos.x, top: layout.leadPos.y, width: layout.nodeW, height: layout.nodeH }}
              data-highlighted={activeNodeKey ? highlightedNodes.has(lead.id) : undefined}
              data-dimmed={activeNodeKey && !highlightedNodes.has(lead.id) ? 'true' : undefined}
              onClick={() => {
                setSelectedTool(null)
                onSelectAgent(selectedAgentId === lead.id ? null : lead.id)
              }}
            >
              <span className='mc-map-node-copy'>
                <strong>{lead.name}</strong>
                <span>Orchestrator</span>
              </span>
              <Cpu size={15} aria-hidden='true' />
            </button>
          )}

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
                data-highlighted={highlighted ? 'true' : undefined}
                data-dimmed={activeNodeKey && !highlighted ? 'true' : undefined}
                onClick={() => {
                  setSelectedTool(null)
                  onSelectAgent(selectedAgentId === agent.id ? null : agent.id)
                }}
              >
                <span className='mc-map-node-copy'>
                  <strong>{agent.name}</strong>
                  <span>{agent.status} · {agent.totalRuns} runs</span>
                </span>
                <Bot size={15} aria-hidden='true' />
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
                onClick={() => {
                  onSelectAgent(null)
                  setSelectedTool(prev => (prev === tool.actionType ? null : tool.actionType))
                }}
              >
                <span className='mc-map-node-copy'>
                  <strong>{tool.app}</strong>
                  <span>{tool.enabled ? 'Connected' : 'Disabled'}</span>
                </span>
                <Plug size={14} aria-hidden='true' />
              </button>
            )
          })}
        </div>
      </div>

      {inspectedNode && (
        <div className='mc-map-inspector'>
          <div style={{ display: 'grid', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <strong>{inspectedNode.title}</strong>
              <span className='mc-pill mc-pill-subtle'>{inspectedNode.status}</span>
            </div>
            <span style={{ fontSize: '0.8rem', color: 'var(--mc-secondary)' }}>{inspectedNode.subtitle}</span>
            <span style={{ fontSize: '0.82rem', color: 'var(--mc-ink)' }}>{inspectedNode.detail}</span>
          </div>
          <div className='mc-map-conn-list'>
            <span className='aos-eyebrow'>CONNECTIONS</span>
            {inspectedNode.connections.map((conn, idx) => (
              <div key={idx} className='mc-map-conn-row'>
                <span>{conn.label}</span>
                <strong>{conn.meta}</strong>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
