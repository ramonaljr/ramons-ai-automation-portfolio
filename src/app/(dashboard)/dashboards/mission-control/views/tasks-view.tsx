'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { GitBranch, Kanban, Plus, ShieldCheck, X } from 'lucide-react'

import { collapseRepeatedTasks } from '@/lib/mission-control/board'
import {
  isOpenMission,
  missionAssignees,
  missionTemplates,
  type Mission,
  type MissionTemplate
} from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'

import { AgentBoard, normalizeKanbanStatus, type AgentBoardTask } from '../agent-board'
import { AgentAvatar } from '../components/agent-avatar'
import { LiveMissions } from '../live-missions'
import type { McViewProps } from '../mc-view-types'
import { MissionApprovals } from '../mission-approvals'
import { useMissionControl } from '../mission-control-context'

import './tasks.css'

type TasksSubView = 'kanban' | 'missions' | 'approvals'
type Priority = 'low' | 'normal' | 'high' | 'urgent'

export function mapMissionsToBoardTasks(missions: Mission[]): AgentBoardTask[] {
  const tasks: AgentBoardTask[] = []

  for (const mission of missions) {
    if (mission.status === 'canceled' || mission.lifecycle === 'canceled') continue

    const titleByKey = new Map(mission.assignments.map(item => [item.key, item.title]))

    for (const assignment of mission.assignments) {
      tasks.push({
        id: assignment.id,
        missionId: mission.id,
        missionTitle: mission.title,
        priority: mission.priority,
        title: assignment.title,
        owner: assignment.department || assignment.assignee,
        status: normalizeKanbanStatus(assignment.status),
        rawStatus: assignment.status,
        description: assignment.artifact?.summary || assignment.instructions || mission.objective,
        evidence: `Mission: ${mission.title} · Priority: ${mission.priority} · Step: ${assignment.key} (${assignment.status.replaceAll('_', ' ')})`,
        source: 'mission',
        parents: assignment.dependsOn.map(key => titleByKey.get(key) ?? key),
        children: assignment.handoffTo.map(key => titleByKey.get(key) ?? key),
        outputSummary: assignment.artifact
          ? `${assignment.artifact.kind}: ${assignment.artifact.reference} - ${assignment.artifact.summary}`
          : undefined
      })
    }
  }

  return collapseRepeatedTasks(tasks, normalizeKanbanStatus)
}

const CREATION_TEMPLATES: { value: MissionTemplate; label: string }[] = missionTemplates.map(template => ({
  value: template,
  label: template.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase())
}))

export type TasksViewProps = {
  overview: MissionControlOverview | null
  sampleTasks?: AgentBoardTask[]
  liveTasks?: AgentBoardTask[]
  onOpenTask?: (task: AgentBoardTask) => void
  createMissionSignal?: number
} & Partial<McViewProps>

export function TasksView({
  overview,
  sampleTasks = [],
  liveTasks = [],
  onOpenTask,
  onOpenWorkflow,
  createMissionSignal = 0
}: TasksViewProps) {
  const { missionsData, actionsInbox, roster, runtime, pulse, liveUpdates, submitMissionCommand, busy } =
    useMissionControl()

  const [subView, setSubView] = useState<TasksSubView>('kanban')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [lastSignal, setLastSignal] = useState(0)

  if (createMissionSignal > 0 && createMissionSignal !== lastSignal) {
    setLastSignal(createMissionSignal)
    setDialogOpen(true)
  }

  const [title, setTitle] = useState('')
  const [template, setTemplate] = useState<MissionTemplate>('custom_mission')
  const [priority, setPriority] = useState<Priority>('normal')
  const [objective, setObjective] = useState('')
  const [formError, setFormError] = useState('')
  const [launchSuccess, setLaunchSuccess] = useState('')
  const titleInputRef = useRef<HTMLInputElement>(null)

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  const missionBoardTasks = useMemo(() => mapMissionsToBoardTasks(missions), [missions])

  const activeBoardTasks = useMemo(
    () =>
      missionBoardTasks.length > 0
        ? missionBoardTasks
        : overview?.status === 'connected' && liveTasks.length > 0
          ? liveTasks
          : sampleTasks,
    [missionBoardTasks, overview?.status, liveTasks, sampleTasks]
  )

  const busyStripAgents = useMemo(() => {
    const activeByAssignee = new Map<string, number>()

    for (const mission of missions) {
      if (!isOpenMission(mission)) continue

      for (const step of mission.assignments) {
        if (step.status === 'in_progress' || step.status === 'submitted' || step.status === 'ready') {
          const key = step.assignee.toLowerCase()

          activeByAssignee.set(key, (activeByAssignee.get(key) ?? 0) + 1)
        }
      }
    }

    for (const profile of runtime?.profiles ?? []) {
      const key = profile.profile.toLowerCase()

      if (profile.active.length > 0) {
        activeByAssignee.set(key, Math.max(activeByAssignee.get(key) ?? 0, profile.active.length))
      }
    }

    const base =
      roster.filter(agent => agent.status !== 'retired').length > 0
        ? roster
            .filter(agent => agent.status !== 'retired')
            .map(agent => ({
              id: agent.slug,
              name: agent.displayName,
              profile: agent.hermesProfile
            }))
        : missionAssignees.map(agent => ({
            id: agent.id,
            name: agent.name,
            profile: agent.id
          }))

    return base.map(agent => ({
      ...agent,
      count: activeByAssignee.get(agent.profile.toLowerCase()) ?? activeByAssignee.get(agent.id.toLowerCase()) ?? 0
    }))
  }, [missions, roster, runtime])

  const approvalsQueueCount = useMemo(
    () => (actionsInbox?.actions ?? []).filter(action => action.status === 'pending').length,
    [actionsInbox]
  )

  useEffect(() => {
    const onOpenCreate = () => setDialogOpen(true)
    const onOpenMissionsTab = () => setSubView('missions')
    const onOpenApprovalsTab = () => setSubView('approvals')

    window.addEventListener('mc-open-create-mission', onOpenCreate)
    window.addEventListener('mc-open-missions-tab', onOpenMissionsTab)
    window.addEventListener('mc-open-approvals-tab', onOpenApprovalsTab)

    return () => {
      window.removeEventListener('mc-open-create-mission', onOpenCreate)
      window.removeEventListener('mc-open-missions-tab', onOpenMissionsTab)
      window.removeEventListener('mc-open-approvals-tab', onOpenApprovalsTab)
    }
  }, [])

  useEffect(() => {
    if (!dialogOpen) return
    titleInputRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDialogOpen(false)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [dialogOpen])

  async function handleCreateTask(event: React.FormEvent) {
    event.preventDefault()
    setFormError('')
    setLaunchSuccess('')

    const trimmedTitle = title.trim()
    const trimmedObjective = objective.trim()

    if (!trimmedTitle && !trimmedObjective) {
      setFormError('Provide a mission title or objective.')

      return
    }

    const result = await submitMissionCommand({
      action: 'create',
      requestId: crypto.randomUUID(),
      template,
      priority,
      ...(trimmedTitle ? { title: trimmedTitle } : {}),
      ...(trimmedObjective ? { objective: trimmedObjective } : {})
    })

    if (!result.ok) {
      setFormError(result.error || 'Could not launch mission.')

      return
    }

    setTitle('')
    setObjective('')
    setPriority('normal')
    setDialogOpen(false)
    setLaunchSuccess('Mission queued for execution.')
    setSubView('missions')
  }

  const liveBoardMeta =
    overview?.status === 'connected' ? { stale: overview.stale, fetchedAt: overview.fetchedAt } : null

  const handleBoardOpen = (task: AgentBoardTask) => {
    if (task.missionId && onOpenWorkflow) {
      onOpenWorkflow(task.missionId)

      return
    }

    onOpenTask?.(task)
  }

  return (
    <section className='mc-v2-page' aria-label='Task Board'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Work</span>
          <h1>Task Board</h1>
          <p>
            {pulse.openMissions} open {pulse.openMissions === 1 ? 'mission' : 'missions'} · {activeBoardTasks.length}{' '}
            {activeBoardTasks.length === 1 ? 'task' : 'tasks'}
            {missionBoardTasks.length === 0 && liveTasks.length === 0 ? ' · sample board' : ''}
          </p>
        </div>
        <button
          type='button'
          className='mc-v2-btn is-primary'
          onClick={() => {
            setFormError('')
            setDialogOpen(true)
          }}
        >
          <Plus size={15} aria-hidden='true' />
          New mission
        </button>
      </header>

      <div className='mc-tasks-strip' aria-label='Active agents busy strip'>
        {busyStripAgents.map(agent => (
          <span key={agent.id} className='mc-tasks-agent-pill' data-busy={agent.count > 0 ? 'true' : undefined}>
            <AgentAvatar id={agent.id} size={22} />
            <span>{agent.name}</span>
            <small>{agent.count > 0 ? `${agent.count} active` : 'idle'}</small>
          </span>
        ))}
      </div>

      {launchSuccess && (
        <div className='mc-tasks-banner' role='status'>
          <span>{launchSuccess}</span>
          <button
            type='button'
            className='mc-v2-btn is-sm is-ghost'
            onClick={() => setLaunchSuccess('')}
            aria-label='Dismiss notice'
          >
            <X size={14} aria-hidden='true' />
          </button>
        </div>
      )}

      <div>
        <div className='mc-v2-tabs' role='tablist' aria-label='Task Board views'>
          <button
            type='button'
            role='tab'
            aria-selected={subView === 'kanban'}
            className='mc-v2-tab'
            onClick={() => setSubView('kanban')}
          >
            <Kanban size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} aria-hidden='true' />
            Board
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={subView === 'missions'}
            className='mc-v2-tab'
            onClick={() => setSubView('missions')}
          >
            <GitBranch size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} aria-hidden='true' />
            Missions
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={subView === 'approvals'}
            className='mc-v2-tab'
            onClick={() => setSubView('approvals')}
          >
            <ShieldCheck size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} aria-hidden='true' />
            Approvals
            {approvalsQueueCount > 0 && (
              <span className='mc-v2-nav-badge is-warn' style={{ marginLeft: 6 }}>
                {approvalsQueueCount}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className='mc-tasks-stage'>
        {subView === 'kanban' && (
          <AgentBoard
            tasks={sampleTasks}
            liveTasks={liveTasks}
            missionTasks={missionBoardTasks}
            live={liveBoardMeta}
            onOpenTask={handleBoardOpen}
            liveUpdates={liveUpdates}
          />
        )}

        {subView === 'missions' && (
          <div className='mc-v2-card'>
            <LiveMissions view='missions' />
          </div>
        )}

        {subView === 'approvals' && (
          <div className='mc-v2-card'>
            <MissionApprovals />
          </div>
        )}
      </div>

      {dialogOpen && (
        <div
          className='mc-tasks-modal-backdrop'
          role='presentation'
          onClick={event => {
            if (event.target === event.currentTarget) setDialogOpen(false)
          }}
        >
          <div className='mc-tasks-modal' role='dialog' aria-modal='true' aria-labelledby='mc-new-mission-title'>
            <div className='mc-tasks-modal-head'>
              <div>
                <span className='mc-v2-eyebrow'>Quick launch</span>
                <h2 id='mc-new-mission-title' style={{ marginTop: 2 }}>
                  New mission
                </h2>
              </div>
              <button
                type='button'
                className='mc-v2-btn is-sm is-ghost'
                onClick={() => setDialogOpen(false)}
                aria-label='Close dialog'
              >
                <X size={16} aria-hidden='true' />
              </button>
            </div>

            <form className='mc-tasks-form' onSubmit={handleCreateTask}>
              {formError && (
                <p className='mc-v2-note' role='alert' style={{ color: 'var(--mc-bad)' }}>
                  {formError}
                </p>
              )}

              <label className='mc-tasks-field'>
                <span>Mission title</span>
                <input
                  ref={titleInputRef}
                  type='text'
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder='e.g. Audit Q2 client onboarding pipeline'
                  maxLength={200}
                />
              </label>

              <div className='mc-tasks-form-row'>
                <label className='mc-tasks-field'>
                  <span>Workflow template</span>
                  <select value={template} onChange={e => setTemplate(e.target.value as MissionTemplate)}>
                    {CREATION_TEMPLATES.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className='mc-tasks-field'>
                  <span>Priority</span>
                  <select value={priority} onChange={e => setPriority(e.target.value as Priority)}>
                    <option value='low'>Low</option>
                    <option value='normal'>Normal</option>
                    <option value='high'>High</option>
                    <option value='urgent'>Urgent</option>
                  </select>
                </label>
              </div>

              <label className='mc-tasks-field'>
                <span>Objective</span>
                <textarea
                  rows={3}
                  value={objective}
                  onChange={e => setObjective(e.target.value)}
                  placeholder='Describe the deliverable, context, or expected outcome...'
                  maxLength={3000}
                />
              </label>

              <div className='mc-tasks-modal-foot'>
                <button type='button' className='mc-v2-btn' onClick={() => setDialogOpen(false)}>
                  Cancel
                </button>
                <button type='submit' className='mc-v2-btn is-primary' disabled={busy}>
                  {busy ? 'Launching...' : 'Launch mission'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
