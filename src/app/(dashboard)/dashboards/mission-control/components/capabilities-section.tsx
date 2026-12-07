'use client'

import { useState } from 'react'

import { Check, Plus, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { slugFromName } from '@/lib/mission-control/agents'
import {
  capabilityDepartments,
  capabilityTools,
  poolUsage,
  startedByLabel,
  toolLabel,
  type Capability,
  type CapabilityCommand
} from '@/lib/mission-control/capabilities'

import { sendCapabilityCommand, useCapabilities } from './use-capabilities'

type Draft = {
  title: string
  department: string
  instructions: string
  tools: string[]
  modelTier: 'fast' | 'reasoning'
}

const emptyDraft: Draft = {
  title: '',
  department: capabilityDepartments[0],
  instructions: '',
  tools: [],
  modelTier: 'reasoning'
}

// Capabilities and task agents. The owner approves a capability once; after that a worker agent can
// ask for a short-lived task agent that runs it, and each ask waits here for Approve or Decline. The
// departments (HR, Workforce, Systems, Security) are labels that group the catalog; they carry no
// permissions. The pool is four generic profiles that are lent to a task for one step.
export function CapabilitiesSection({ refreshKey }: { refreshKey: string }) {
  const { overview, available, reload } = useCapabilities(refreshKey)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)

  if (!available || !overview) return null

  const usage = poolUsage(overview)

  async function run(id: string, command: CapabilityCommand, onDone?: () => void) {
    setBusyId(id)
    setError(null)

    try {
      await sendCapabilityCommand(command)
      onDone?.()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The change could not be saved.')
    } finally {
      setBusyId(null)
      reload()
    }
  }

  function toggleTool(tool: string) {
    setDraft(current =>
      current
        ? {
            ...current,
            tools: current.tools.includes(tool) ? current.tools.filter(item => item !== tool) : [...current.tools, tool]
          }
        : current
    )
  }

  const draftSlug = draft ? slugFromName(draft.title) : ''
  const draftReady = draft !== null && draftSlug.length > 0 && draft.instructions.trim().length >= 20

  return (
    <section className='aos-card aos-capabilities' aria-label='Capabilities and task agents'>
      <header className='aos-card-head'>
        <div>
          <span className='aos-eyebrow'>ON DEMAND</span>
          <h2>Capabilities &amp; task agents</h2>
        </div>
        <div className='aos-roster-actions'>
          <span className='aos-count-badge' title='Task agents running now, out of the pool'>
            {usage.busy}/{usage.total} slots
          </span>
          <Button
            type='button'
            size='xs'
            variant='outline'
            onClick={() => setDraft(current => (current ? null : emptyDraft))}
          >
            <Plus aria-hidden='true' />
            New capability
          </Button>
        </div>
      </header>

      <p className='aos-workers-note'>
        A task agent is a short-lived run of an approved capability on a free pool profile. A worker agent may ask for
        up to {overview.limits.stepRequests} per step; nothing runs until you approve it, unless you switch auto-accept
        on for that capability. A mission may start {overview.limits.missionTotal} in total.
      </p>

      {error && (
        <p className='aos-roster-error' role='alert'>
          {error}
        </p>
      )}

      {draft && (
        <div className='aos-wizard-fields aos-cap-form'>
          <div className='aos-wizard-field'>
            <Label htmlFor='aos-cap-title'>Name</Label>
            <Input
              id='aos-cap-title'
              value={draft.title}
              maxLength={120}
              placeholder='Candidate screening'
              onChange={event => setDraft({ ...draft, title: event.target.value })}
            />
          </div>
          <div className='aos-wizard-field'>
            <Label htmlFor='aos-cap-dept'>Department label</Label>
            <select
              id='aos-cap-dept'
              className='aos-cap-select'
              value={draft.department}
              onChange={event => setDraft({ ...draft, department: event.target.value })}
            >
              {capabilityDepartments.map(department => (
                <option key={department} value={department}>
                  {department}
                </option>
              ))}
            </select>
          </div>
          <div className='aos-wizard-field'>
            <Label htmlFor='aos-cap-instructions'>Instructions</Label>
            <Textarea
              id='aos-cap-instructions'
              value={draft.instructions}
              rows={5}
              maxLength={6000}
              placeholder='What this task agent does, what evidence it relies on, and what it returns.'
              onChange={event => setDraft({ ...draft, instructions: event.target.value })}
            />
          </div>
          <fieldset className='aos-wizard-field'>
            <legend className='aos-wizard-label'>Tools (a subset of the ten approved tools)</legend>
            <ul className='aos-wizard-tools'>
              {capabilityTools.map(tool => (
                <li key={tool}>
                  <label>
                    <input type='checkbox' checked={draft.tools.includes(tool)} onChange={() => toggleTool(tool)} />
                    {toolLabel(tool)}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <div className='aos-roster-actions'>
            <Button type='button' size='xs' variant='ghost' onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button
              type='button'
              size='xs'
              disabled={!draftReady || busyId === 'new'}
              onClick={() =>
                void run(
                  'new',
                  {
                    action: 'save',
                    slug: draftSlug,
                    title: draft.title.trim(),
                    department: draft.department,
                    instructions: draft.instructions.trim(),
                    toolAllowlist: draft.tools.filter((tool): tool is (typeof capabilityTools)[number] =>
                      (capabilityTools as readonly string[]).includes(tool)
                    ),
                    modelTier: draft.modelTier
                  },
                  () => setDraft(null)
                )
              }
            >
              Save draft
            </Button>
          </div>
        </div>
      )}

      <h3 className='aos-cap-heading'>Waiting for your approval</h3>
      {overview.requests.length === 0 ? (
        <p className='aos-workers-note'>No task agent is waiting for approval.</p>
      ) : (
        <ul className='aos-workers-list'>
          {overview.requests.map(request => (
            <li key={request.id} className='aos-cap-request'>
              <div className='aos-cap-request-body'>
                <strong>{request.capabilityTitle}</strong>
                <span className='aos-cap-meta'>
                  {startedByLabel(request.startedBy, request.requestedBy)} asked, in {request.missionTitle}
                </span>
                <p className='aos-cap-instruction'>{request.instruction}</p>
              </div>
              <div className='aos-roster-actions'>
                <Button
                  type='button'
                  size='xs'
                  disabled={busyId === request.id}
                  onClick={() => void run(request.id, { action: 'decide', runId: request.id, approve: true })}
                >
                  <Check aria-hidden='true' />
                  Approve
                </Button>
                <Button
                  type='button'
                  size='xs'
                  variant='outline'
                  disabled={busyId === request.id}
                  onClick={() => void run(request.id, { action: 'decide', runId: request.id, approve: false })}
                >
                  <X aria-hidden='true' />
                  Decline
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <h3 className='aos-cap-heading'>Pool</h3>
      <ul className='aos-cap-pool'>
        {overview.pool.map(slot => (
          <li key={slot.id} className='aos-cap-slot' data-busy={slot.busy ? 'yes' : 'no'}>
            <strong>{slot.displayName}</strong>
            <span className='aos-cap-meta'>
              {slot.busy
                ? `${slot.capabilityTitle ?? 'Task agent'} in ${slot.missionTitle ?? 'a mission'}`
                : slot.status === 'active'
                  ? 'Free'
                  : `Not active (${slot.status})`}
            </span>
          </li>
        ))}
      </ul>

      <h3 className='aos-cap-heading'>Catalog</h3>
      {overview.capabilities.length === 0 ? (
        <p className='aos-workers-note'>
          No capabilities yet. Create one, then approve it before a task agent can use it.
        </p>
      ) : (
        <ul className='aos-workers-list'>
          {overview.capabilities.map(capability => (
            <CapabilityRow
              key={capability.id}
              capability={capability}
              busy={busyId === capability.id}
              confirming={confirmingId === capability.id}
              onConfirm={() => setConfirmingId(capability.id)}
              onCancelConfirm={() => setConfirmingId(null)}
              onCommand={(command, onDone) => void run(capability.id, command, onDone)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function CapabilityRow({
  capability,
  busy,
  confirming,
  onConfirm,
  onCancelConfirm,
  onCommand
}: {
  capability: Capability
  busy: boolean
  confirming: boolean
  onConfirm: () => void
  onCancelConfirm: () => void
  onCommand: (command: CapabilityCommand, onDone?: () => void) => void
}) {
  const approved = capability.status === 'approved'

  return (
    <li className='aos-cap-row' data-status={capability.status}>
      <div className='aos-cap-row-body'>
        <strong>{capability.title}</strong>
        <span className='aos-wizard-tag'>{capability.department}</span>
        <span className='aos-status-pill' data-status={approved ? 'active' : 'draft'}>
          {approved ? 'approved' : 'draft'} v{capability.version}
        </span>
        <span className='aos-cap-meta'>
          {capability.toolAllowlist.length === 0
            ? 'No tools'
            : `${capability.toolAllowlist.length} ${capability.toolAllowlist.length === 1 ? 'tool' : 'tools'}`}
          {capability.openRuns > 0 ? ` · ${capability.openRuns} running` : ''}
        </span>
      </div>
      <div className='aos-roster-actions'>
        {approved && (
          <label className='aos-cap-switch'>
            <input
              type='checkbox'
              checked={capability.autoAccept}
              disabled={busy}
              onChange={event =>
                onCommand({ action: 'auto_accept', capabilityId: capability.id, enabled: event.target.checked })
              }
            />
            Auto-accept
          </label>
        )}
        {capability.status === 'draft' && (
          <Button
            type='button'
            size='xs'
            variant='outline'
            disabled={busy}
            onClick={() => onCommand({ action: 'approve', capabilityId: capability.id })}
          >
            Approve
          </Button>
        )}
        {confirming ? (
          <>
            <Button
              type='button'
              size='xs'
              variant='destructive'
              disabled={busy}
              onClick={() => onCommand({ action: 'retire', capabilityId: capability.id }, onCancelConfirm)}
            >
              Confirm retire
            </Button>
            <Button type='button' size='xs' variant='ghost' disabled={busy} onClick={onCancelConfirm}>
              Cancel
            </Button>
          </>
        ) : (
          <Button type='button' size='xs' variant='ghost' disabled={busy} onClick={onConfirm}>
            Retire
          </Button>
        )}
      </div>
    </li>
  )
}
