'use client'

import { useState } from 'react'

import { Archive, Pause, Play, Plus, Settings2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import {
  buildRosterTable,
  type AgentAction,
  type AgentRosterEntry,
  type RosterTableRow
} from '@/lib/mission-control/agents'
import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'

import { AgentOnboardingWizard } from './agent-onboarding-wizard'
import { sendAgentTransition } from './use-agent-roster'

const actionLabel: Record<AgentAction, string> = { pause: 'Pause', resume: 'Resume', retire: 'Retire' }

// The registry as a table, with owner lifecycle actions. Retire asks for a second click, because a
// retired agent can never come back and its queued work is returned as blocked.
export function AgentRosterTable({ agents, onChanged }: { agents: AgentRosterEntry[]; onChanged: () => void }) {
  const rows = buildRosterTable(agents)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The onboarding wizard opens here: for a new agent (agentId null) or to continue a draft.
  const [wizard, setWizard] = useState<{ agentId: string | null; key: number } | null>(null)

  async function run(row: RosterTableRow, action: AgentAction) {
    setBusyId(row.id)
    setError(null)

    try {
      await sendAgentTransition({ agentId: row.id, action, expectedStatus: row.status })
      setConfirmingId(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The change could not be saved.')
    } finally {
      setBusyId(null)
      onChanged()
    }
  }

  return (
    <>
      <section className='aos-card aos-roster' aria-label='Agent roster'>
        <header className='aos-card-head'>
          <div>
            <span className='aos-eyebrow'>REGISTRY</span>
            <h2>Roster</h2>
          </div>
          <div className='aos-roster-actions'>
            <Button
              type='button'
              size='xs'
              variant='outline'
              onClick={() => setWizard(current => ({ agentId: null, key: (current?.key ?? 0) + 1 }))}
            >
              <Plus aria-hidden='true' />
              Add agent
            </Button>
            <span className='aos-count-badge'>{rows.length}</span>
          </div>
        </header>

        {error && (
          <p className='aos-roster-error' role='alert'>
            {error}
          </p>
        )}

        {rows.length === 0 ? (
          <div className='aos-empty-center'>
            <EmptyState
              variant='first-use'
              size='sm'
              title='No agents in the registry'
              description='Apply the agent registry migration to see the roster here.'
            />
          </div>
        ) : (
          <div className='aos-roster-scroll'>
            <table className='aos-roster-table'>
              <thead>
                <tr>
                  <th scope='col'>Name</th>
                  <th scope='col'>Kind</th>
                  <th scope='col'>Department</th>
                  <th scope='col'>Profile</th>
                  <th scope='col'>Status</th>
                  <th scope='col'>Last event</th>
                  <th scope='col'>
                    <span className='sr-only'>Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const busy = busyId === row.id
                  const confirming = confirmingId === row.id

                  return (
                    <tr key={row.id} data-status={row.status}>
                      <th scope='row'>{row.name}</th>
                      <td>{row.kind}</td>
                      <td>{row.department}</td>
                      <td className='aos-roster-mono'>{row.profile}</td>
                      <td>
                        <span className='aos-status-pill' data-status={row.status === 'paused' ? 'warn' : row.status}>
                          {row.status === 'active' ? 'enabled' : row.status}
                        </span>
                      </td>
                      <td>
                        <span>{row.lastEvent}</span>
                        {row.lastEventAt && (
                          <time className='aos-feed-time' dateTime={row.lastEventAt}>
                            {' '}
                            {relativeTimeShort(row.lastEventAt)}
                          </time>
                        )}
                      </td>
                      <td>
                        <div className='aos-roster-actions'>
                          {confirming ? (
                            <>
                              <Button
                                type='button'
                                size='xs'
                                variant='destructive'
                                disabled={busy}
                                onClick={() => void run(row, 'retire')}
                              >
                                Confirm retire
                              </Button>
                              <Button
                                type='button'
                                size='xs'
                                variant='ghost'
                                disabled={busy}
                                onClick={() => setConfirmingId(null)}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              {(row.status === 'draft' || row.status === 'onboarding') && (
                                <Button
                                  type='button'
                                  size='xs'
                                  variant='outline'
                                  disabled={busy}
                                  onClick={() =>
                                    setWizard(current => ({ agentId: row.id, key: (current?.key ?? 0) + 1 }))
                                  }
                                >
                                  <Settings2 aria-hidden='true' />
                                  Set up
                                </Button>
                              )}
                              {row.actions.map(action => (
                                <Button
                                  key={action}
                                  type='button'
                                  size='xs'
                                  variant={action === 'retire' ? 'ghost' : 'outline'}
                                  disabled={busy}
                                  onClick={() =>
                                    action === 'retire' ? setConfirmingId(row.id) : void run(row, action)
                                  }
                                >
                                  {action === 'pause' ? (
                                    <Pause aria-hidden='true' />
                                  ) : action === 'resume' ? (
                                    <Play aria-hidden='true' />
                                  ) : (
                                    <Archive aria-hidden='true' />
                                  )}
                                  {actionLabel[action]}
                                </Button>
                              ))}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {wizard && (
        <AgentOnboardingWizard
          key={wizard.key}
          agents={agents}
          resumeAgentId={wizard.agentId}
          onChanged={onChanged}
          onClose={() => setWizard(null)}
        />
      )}
    </>
  )
}
