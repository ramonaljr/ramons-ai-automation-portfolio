'use client'

import { useState } from 'react'

import { agentTitle } from '@/lib/mission-control/agent-identity'
import { triggerSummary } from '@/lib/mission-control/worker-agents'

import { useWorkerAgents } from './use-worker-agents'

// Ramon's persistent worker agents. Read only: the inbox is the agent's open assignments (assigned to
// it, or in a mission a schedule or event routed to it) and the triggers are what wakes it up.
export function WorkerAgentsSection({ refreshKey }: { refreshKey: string }) {
  const [retryCount, setRetryCount] = useState(0)
  const { overview, available } = useWorkerAgents(`${refreshKey}:${retryCount}`)

  if (!available || !overview) {
    return (
      <section className='aos-card aos-workers' aria-label='Worker agents'>
        <header className='aos-card-head'>
          <div>
            <span className='aos-eyebrow'>Always on</span>
            <h2>Worker agents</h2>
          </div>
        </header>
        <div className='mc-setup-alert' role='alert' style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <span>Worker agents are unavailable right now. Check your session or verify the worker-agents migration is applied.</span>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => setRetryCount(count => count + 1)}>
            Retry
          </button>
        </div>
      </section>
    )
  }

  if (overview.agents.length === 0) {
    return (
      <section className='aos-card aos-workers' aria-label='Worker agents'>
        <header className='aos-card-head'>
          <div>
            <span className='aos-eyebrow'>Always on</span>
            <h2>Worker agents</h2>
          </div>
        </header>
        <p className='aos-workers-note'>No persistent worker agents are configured yet.</p>
      </section>
    )
  }

  const memoryLine =
    overview.ownerMemory.active === 0 && overview.ownerMemory.proposed === 0
      ? 'No owner memory yet'
      : `${overview.ownerMemory.active} owner ${overview.ownerMemory.active === 1 ? 'memory' : 'memories'} kept` +
        (overview.ownerMemory.proposed > 0 ? `, ${overview.ownerMemory.proposed} awaiting your acceptance` : '')

  return (
    <section className='aos-card aos-workers' aria-label='Worker agents'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>Always on</span>
          <h2>Worker agents</h2>
        </div>
        <span className='aos-count-badge'>{overview.agents.length}</span>
      </header>

      <p className='aos-workers-note'>
        {memoryLine}. Memories are kept only when you accept the step that proposed them.
      </p>

      <ul className='aos-workers-list'>
        {overview.agents.map(agent => {
          const triggers = triggerSummary(agent)

          return (
            <li key={agent.id} className='aos-worker-row' data-status={agent.status}>
              <strong>{agentTitle(agent.slug, agent.displayName)}</strong>
              <span className='aos-status-pill' data-status={agent.status === 'paused' ? 'warn' : agent.status}>
                {agent.status}
              </span>
              <span className='aos-worker-inbox'>
                <strong>{agent.inboxOpen}</strong> open in inbox
              </span>
              <span className='aos-worker-triggers'>
                {triggers.length === 0 ? 'No always-on triggers' : triggers.join(' · ')}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
