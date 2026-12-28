'use client'

import { useEffect, useRef, useState } from 'react'

import { ChevronDown } from 'lucide-react'

import { missionTemplates, type MissionPriority, type MissionTemplate } from '@/lib/mission-control/missions'

import { useMissionControl } from '../mission-control-context'
import { emitMcToast, McModal } from './tokari-ui'

export type CreateMissionPreset = {
  template?: MissionTemplate | string
  title?: string
  objective?: string
  engagementId?: string
  priority?: MissionPriority
  sourceContext?: string
  definitionOfDone?: string
  dueAt?: string
}

const display = (value: string) => value.replaceAll('_', ' ')

const ALL_TEMPLATES: string[] = Array.from(
  new Set([
    ...missionTemplates,
    'outbound_prospecting',
    'pre_call_brief',
    'post_call_proposal',
    'support_triage',
    'content_campaign',
    'ops_audit'
  ])
)

const PRIORITIES: MissionPriority[] = ['low', 'normal', 'high', 'urgent']

function toDatetimeLocal(value?: string): string {
  if (!value) return ''
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) return ''
  const offset = date.getTimezoneOffset() * 60_000

  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

export function CreateMissionModal({
  open,
  preset,
  onClose,
  onCreated
}: {
  open: boolean
  preset?: CreateMissionPreset | null
  onClose: () => void
  onCreated?: (missionId: string) => void
}) {
  const { busy, missionsData, submitMissionCommand, selectMission } = useMissionControl()
  const requestIdRef = useRef<string | null>(null)
  const engagements = missionsData?.engagements ?? []

  const [template, setTemplate] = useState<string>('client_kickoff')
  const [title, setTitle] = useState('')
  const [priority, setPriority] = useState<MissionPriority>('normal')
  const [objective, setObjective] = useState('')
  const [engagementId, setEngagementId] = useState('')
  const [definitionOfDone, setDefinitionOfDone] = useState('')
  const [sourceContext, setSourceContext] = useState('')
  const [due, setDue] = useState('')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (!open) return
    requestIdRef.current = null
    setLocalError('')

    const nextTemplate =
      preset?.template && ALL_TEMPLATES.includes(preset.template) ? preset.template : 'client_kickoff'

    const nextPriority: MissionPriority =
      preset?.priority && PRIORITIES.includes(preset.priority) ? preset.priority : 'normal'

    setTemplate(nextTemplate)
    setTitle(preset?.title ?? '')
    setPriority(nextPriority)
    setObjective(preset?.objective ?? '')
    setEngagementId(preset?.engagementId ?? '')
    setDefinitionOfDone(preset?.definitionOfDone ?? '')
    setSourceContext(preset?.sourceContext ?? '')
    setDue(toDatetimeLocal(preset?.dueAt))
    setDetailsOpen(
      Boolean(preset?.engagementId || preset?.definitionOfDone || preset?.sourceContext || preset?.dueAt)
    )
  }, [open, preset])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLocalError('')

    const res = await submitMissionCommand({
      action: 'create',
      requestId: requestIdRef.current || (requestIdRef.current = crypto.randomUUID()),
      template,
      ...(engagementId ? { engagementId } : {}),
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(objective.trim() ? { objective: objective.trim() } : {}),
      ...(definitionOfDone.trim() ? { definitionOfDone: definitionOfDone.trim() } : {}),
      ...(sourceContext.trim() ? { sourceContext: sourceContext.trim() } : {}),
      ...(due ? { dueAt: new Date(due).toISOString() } : {}),
      priority
    })

    if (res.ok) {
      requestIdRef.current = null
      const createdId = res.data?.missions[0]?.id

      if (createdId) {
        selectMission(createdId)
        onCreated?.(createdId)
      }

      emitMcToast('Mission created', 'ok')
      onClose()
    } else if (res.error) {
      setLocalError(res.error)
      emitMcToast(res.error, 'bad')
    }
  }

  return (
    <McModal
      open={open}
      onClose={onClose}
      title='Start a mission'
      eyebrow='New mission'
      size='md'
      className='mc-create-modal'
    >
      {localError && (
        <p className='mc-live-alert' role='alert'>
          {localError}
        </p>
      )}
      <form className='mc-create-form' onSubmit={event => void handleSubmit(event)}>
        <div className='mc-create-grid'>
          <label className='mc-create-field mc-create-span-2'>
            <span>Title (optional)</span>
            <input
              value={title}
              onChange={event => setTitle(event.target.value)}
              maxLength={200}
              placeholder='e.g. Acme Q1 kickoff & onboarding'
              autoFocus
            />
          </label>

          <label className='mc-create-field'>
            <span>Template</span>
            <select value={template} onChange={event => setTemplate(event.target.value)}>
              {ALL_TEMPLATES.map(item => (
                <option key={item} value={item}>
                  {display(item)}
                </option>
              ))}
            </select>
          </label>

          <label className='mc-create-field'>
            <span>Priority</span>
            <select value={priority} onChange={event => setPriority(event.target.value as MissionPriority)}>
              {PRIORITIES.map(item => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className='mc-create-field mc-create-span-2'>
            <span>Objective {template === 'custom_mission' ? '(required)' : '(optional)'}</span>
            <textarea
              required={template === 'custom_mission'}
              value={objective}
              onChange={event => setObjective(event.target.value)}
              maxLength={3000}
              rows={3}
              placeholder='What should the agents deliver?'
            />
          </label>
        </div>

        <details
          className='mc-create-details'
          open={detailsOpen}
          onToggle={event => setDetailsOpen(event.currentTarget.open)}
        >
          <summary>
            <span>Details</span>
            <small>Engagement, definition of done, source context, due date</small>
            <ChevronDown size={15} aria-hidden='true' />
          </summary>
          <div className='mc-create-grid'>
            <label className='mc-create-field mc-create-span-2'>
              <span>Client / project</span>
              <select value={engagementId} onChange={event => setEngagementId(event.target.value)}>
                <option value=''>None selected</option>
                {engagements.map(eng => (
                  <option key={eng.id} value={eng.id}>
                    {eng.client} · {eng.project}
                  </option>
                ))}
              </select>
            </label>

            <label className='mc-create-field mc-create-span-2'>
              <span>Definition of done (optional)</span>
              <textarea
                value={definitionOfDone}
                onChange={event => setDefinitionOfDone(event.target.value)}
                maxLength={3000}
                rows={2}
                placeholder='Concrete criteria before this mission can be accepted.'
              />
            </label>

            <label className='mc-create-field mc-create-span-2'>
              <span>Source context (optional)</span>
              <textarea
                value={sourceContext}
                onChange={event => setSourceContext(event.target.value)}
                maxLength={3000}
                rows={2}
                placeholder='Deal notes, links, or trigger context.'
              />
            </label>

            <label className='mc-create-field mc-create-span-2'>
              <span>Due date (optional)</span>
              <input type='datetime-local' value={due} onChange={event => setDue(event.target.value)} />
            </label>
          </div>
        </details>

        <div className='mc-create-actions'>
          <button type='button' className='mc-v2-btn is-ghost' onClick={onClose}>
            Cancel
          </button>
          <button type='submit' className='mc-v2-btn is-primary' disabled={busy}>
            {busy ? 'Creating…' : 'Create mission'}
          </button>
        </div>
      </form>
    </McModal>
  )
}
