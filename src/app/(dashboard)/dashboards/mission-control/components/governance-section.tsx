'use client'

import { useState } from 'react'

import { Check, Power } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { toolLabel } from '@/lib/mission-control/capabilities'
import {
  buildPolicyMatrix,
  groupViolations,
  reviewLabel,
  violationLabels,
  type Governance
} from '@/lib/mission-control/governance'

import { sendGovernanceCommand, useGovernance } from './use-governance'

const feedLimit = 20

function when(value: string): string {
  const date = new Date(value)

  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })
}

// Governance: the policy matrix (which agent may use which tool), the violation feed, reviews that are
// due, the kill switches and the auto-pause threshold. The database enforces all of it; this section
// shows the state and sends the owner's commands. Overdue agents are listed, never retired.
export function GovernanceSection({ refreshKey }: { refreshKey: string }) {
  const { governance, reload } = useGovernance(refreshKey)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [threshold, setThreshold] = useState<string | null>(null)
  const [department, setDepartment] = useState('')
  const [now] = useState(() => Date.now())

  if (!governance?.available) return null

  async function run(id: string, path: string, command: unknown) {
    setBusy(id)
    setError(null)

    try {
      await sendGovernanceCommand(path, command)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The change could not be saved.')
    } finally {
      setBusy(null)
      reload()
    }
  }

  return (
    <GovernanceBody
      governance={governance}
      busy={busy}
      error={error}
      now={now}
      run={run}
      threshold={threshold}
      setThreshold={setThreshold}
      department={department}
      setDepartment={setDepartment}
    />
  )
}

type BodyProps = {
  governance: Governance
  busy: string | null
  error: string | null
  now: number
  run: (id: string, path: string, command: unknown) => Promise<void>
  threshold: string | null
  setThreshold: (value: string | null) => void
  department: string
  setDepartment: (value: string) => void
}

function GovernanceBody({
  governance,
  busy,
  error,
  now,
  run,
  threshold,
  setThreshold,
  department,
  setDepartment
}: BodyProps) {
  const matrix = buildPolicyMatrix(governance)
  const groups = groupViolations(governance.violations)

  const engaged = (scope: string, value: string) =>
    governance.killSwitches.some(k => k.scope === scope && k.value === value)

  const thresholdValue = threshold ?? String(governance.autoPauseThreshold)
  const chosenDepartment = department || governance.departments[0] || ''

  return (
    <section className='aos-card aos-gov' aria-label='Governance'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>POLICY · LAST 7 DAYS</span>
          <h2>Governance</h2>
        </div>
        <span className='aos-count-badge' title='Violations in the last seven days'>
          {governance.violations.length} {governance.violations.length === 1 ? 'violation' : 'violations'}
        </span>
      </header>

      <p className='aos-workers-note'>
        A refused tool call, a failed check, a metered run without the API fallback or a budget hold is a violation. An
        active agent with {governance.autoPauseThreshold} or more in 24 hours is paused and waits for you to resume it.
      </p>

      {error && (
        <p className='aos-roster-error' role='alert'>
          {error}
        </p>
      )}

      <div className='aos-gov-row'>
        <label className='aos-gov-field'>
          <span className='aos-cap-meta'>Auto-pause after</span>
          <Input
            type='number'
            min={1}
            max={50}
            inputMode='numeric'
            value={thresholdValue}
            onChange={event => setThreshold(event.target.value)}
            className='aos-gov-threshold'
          />
          <span className='aos-cap-meta'>violations in 24 hours</span>
        </label>
        <Button
          type='button'
          size='xs'
          variant='outline'
          disabled={busy === 'threshold' || Number(thresholdValue) === governance.autoPauseThreshold}
          onClick={() =>
            void run('threshold', '/api/mission-control/governance', {
              action: 'set_threshold',
              threshold: Number(thresholdValue)
            }).then(() => setThreshold(null))
          }
        >
          Save threshold
        </Button>
      </div>

      <h3 className='aos-cap-heading'>Kill switches</h3>
      <div className='aos-gov-row'>
        {governance.kinds.map(kind => {
          const on = engaged('kind', kind)

          return (
            <Button
              key={kind}
              type='button'
              size='xs'
              variant={on ? 'default' : 'outline'}
              disabled={busy === `kind:${kind}`}
              aria-pressed={on}
              onClick={() =>
                void run(`kind:${kind}`, '/api/mission-control/governance/kill-switch', {
                  action: 'kill_switch',
                  scope: 'kind',
                  value: kind,
                  paused: !on
                })
              }
            >
              <Power aria-hidden='true' />
              {on ? `Resume ${kind}s` : `Pause all ${kind}s`}
            </Button>
          )
        })}
      </div>
      {governance.departments.length > 0 && (
        <div className='aos-gov-row'>
          <select
            className='aos-cap-select'
            aria-label='Department'
            value={chosenDepartment}
            onChange={event => setDepartment(event.target.value)}
          >
            {governance.departments.map(item => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <Button
            type='button'
            size='xs'
            variant={engaged('department', chosenDepartment) ? 'default' : 'outline'}
            disabled={busy === `department:${chosenDepartment}`}
            aria-pressed={engaged('department', chosenDepartment)}
            onClick={() =>
              void run(`department:${chosenDepartment}`, '/api/mission-control/governance/kill-switch', {
                action: 'kill_switch',
                scope: 'department',
                value: chosenDepartment,
                paused: !engaged('department', chosenDepartment)
              })
            }
          >
            <Power aria-hidden='true' />
            {engaged('department', chosenDepartment) ? 'Resume department' : 'Pause department'}
          </Button>
        </div>
      )}
      {governance.killSwitches.length > 0 && (
        <p className='aos-gov-engaged' role='status'>
          Engaged: {governance.killSwitches.map(k => `${k.scope} ${k.value}`).join(', ')}. Resuming only restarts agents
          the switch paused.
        </p>
      )}

      <h3 className='aos-cap-heading'>Reviews due</h3>
      {governance.pendingReviews.length === 0 ? (
        <p className='aos-cap-meta'>No agent is due a review in the next seven days.</p>
      ) : (
        governance.pendingReviews.map(review => {
          const label = reviewLabel(review, now)

          return (
            <div key={review.id} className='aos-cap-row'>
              <div className='aos-cap-row-body'>
                <strong>{review.displayName}</strong>
                <span className='aos-cap-meta'>{review.department}</span>
                <span className='aos-status-pill' data-status={label.overdue ? 'warn' : 'idle'}>
                  {label.text}
                </span>
              </div>
              <Button
                type='button'
                size='xs'
                variant='outline'
                disabled={busy === `review:${review.id}`}
                onClick={() =>
                  void run(`review:${review.id}`, '/api/mission-control/agents/review', { agentId: review.id })
                }
              >
                <Check aria-hidden='true' />
                Reviewed
              </Button>
            </div>
          )
        })
      )}

      <h3 className='aos-cap-heading'>Policy matrix</h3>
      <div className='aos-roster-scroll'>
        <table className='aos-roster-table aos-gov-matrix'>
          <thead>
            <tr>
              <th scope='col'>Agent</th>
              {governance.tools.map(tool => (
                <th key={tool} scope='col' className='aos-gov-tool'>
                  <span>{toolLabel(tool)}</span>
                </th>
              ))}
              <th scope='col'>24h</th>
            </tr>
          </thead>
          <tbody>
            {matrix.map(row => (
              <tr key={row.id} data-status={row.status}>
                <th scope='row'>
                  {row.name}
                  <span className='aos-cap-meta'> {row.policyLabel}</span>
                </th>
                {row.cells.map(item => (
                  <td key={item.tool} className='aos-gov-cell' data-cell={item.cell}>
                    <span aria-hidden='true'>{item.cell === 'allowed' ? '●' : '·'}</span>
                    <span className='sr-only'>{item.cell === 'allowed' ? 'Allowed' : 'Not allowed'}</span>
                  </td>
                ))}
                <td>{row.violations24h}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className='aos-cap-heading'>Violations</h3>
      {governance.violations.length === 0 ? (
        <p className='aos-cap-meta'>No violations in the last seven days.</p>
      ) : (
        <>
          <p className='aos-cap-meta'>
            {groups
              .slice(0, 4)
              .map(group => `${group.agentName}: ${group.count}`)
              .join(' · ')}
          </p>
          <ul className='aos-gov-feed'>
            {governance.violations.slice(0, feedLimit).map((item, index) => (
              <li key={`${item.agentId}-${item.at}-${index}`} className='aos-cap-row'>
                <div className='aos-cap-row-body'>
                  <span className='aos-status-pill' data-status='warn'>
                    {violationLabels[item.kind]}
                  </span>
                  <strong>{item.agentName}</strong>
                  <span className='aos-cap-meta'>{item.detail}</span>
                </div>
                <span className='aos-cap-meta'>{when(item.at)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
