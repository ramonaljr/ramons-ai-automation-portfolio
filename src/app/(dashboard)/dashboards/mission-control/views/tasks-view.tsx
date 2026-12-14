'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { GitBranch, Kanban, Plus, ShieldCheck, X } from 'lucide-react'

import { collapseRepeatedTasks } from '@/lib/mission-control/board'
import { missionTemplates, type Mission, type MissionTemplate } from '@/lib/mission-control/missions'
import type { MissionControlOverview } from '@/lib/mission-control/types'

import { AgentBoard, normalizeKanbanStatus, type AgentBoardTask } from '../agent-board'
import { LiveMissions } from '../live-missions'
import { MissionApprovals } from '../mission-approvals'
import { useMissionControl } from '../mission-control-context'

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
          ? `${assignment.artifact.kind}: ${assignment.artifact.reference} — ${assignment.artifact.summary}`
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

export function TasksView({
  overview,
  sampleTasks,
  liveTasks,
  onOpenTask
}: {
  overview: MissionControlOverview | null
  sampleTasks: AgentBoardTask[]
  liveTasks: AgentBoardTask[]
  onOpenTask: (task: AgentBoardTask) => void
}) {
  const { missionsData, actionsInbox, pulse, liveUpdates, submitMissionCommand, busy } = useMissionControl()
  const [subView, setSubView] = useState<TasksSubView>('kanban')
  const [dialogOpen, setDialogOpen] = useState(false)

  const [title, setTitle] = useState('')
  const [template, setTemplate] = useState<MissionTemplate>('custom_mission')
  const [priority, setPriority] = useState<Priority>('normal')
  const [objective, setObjective] = useState('')
  const [formError, setFormError] = useState('')
  const [launchSuccess, setLaunchSuccess] = useState('')
  const titleInputRef = useRef<HTMLInputElement>(null)

  const missionBoardTasks = useMemo(
    () => mapMissionsToBoardTasks(missionsData?.missions ?? []),
    [missionsData]
  )

  const activeBoardTasks = useMemo(
    () =>
      missionBoardTasks.length > 0
        ? missionBoardTasks
        : overview?.status === 'connected' && liveTasks.length > 0
          ? liveTasks
          : sampleTasks,
    [missionBoardTasks, overview?.status, liveTasks, sampleTasks]
  )

  // Counts come from the board's own lanes, so each pill matches the column it names.
  const boardCounts = useMemo(() => {
    const counts = { backlog: 0, todo: 0, inProgress: 0, blocked: 0, review: 0, done: 0 }

    for (const task of activeBoardTasks) {
      const lane = normalizeKanbanStatus(task.status)

      if (lane === 'done') counts.done += 1
      else if (lane === 'in_progress') counts.inProgress += 1
      else if (lane === 'review') counts.review += 1
      else if (lane === 'blocked') counts.blocked += 1
      else if (lane === 'todo') counts.todo += 1
      else counts.backlog += 1
    }

    return { ...counts, total: activeBoardTasks.length }
  }, [activeBoardTasks])

  const missionStats = useMemo(() => {
    const completedMissions = (missionsData?.missions ?? []).filter(mission => mission.status === 'completed').length
    const approvalsQueueCount = (actionsInbox?.actions ?? []).filter(action => action.status === 'pending').length

    return {
      activeMissions: pulse.openMissions,
      completedMissions,
      totalApprovals: pulse.decisions,
      approvalsQueueCount
    }
  }, [actionsInbox, missionsData, pulse])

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
      setFormError('Provide a task title or objective.')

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
      setFormError(result.error || 'Could not launch mission task.')

      return
    }

    setTitle('')
    setObjective('')
    setPriority('normal')
    setDialogOpen(false)
    setLaunchSuccess('Mission task queued for execution.')
    setSubView('missions')
  }

  const liveBoardMeta =
    overview?.status === 'connected' ? { stale: overview.stale, fetchedAt: overview.fetchedAt } : null

  return (
    <section className='mc-ops-view' aria-label='Execution and Task Board'>
      <header className='mc-ops-header'>
        <div>
          <span className='mc-ops-eyebrow'>Execution</span>
          <h1 className='mc-ops-title'>Task board.</h1>
        </div>

        <div className='mc-ops-header-actions'>
          <div className='mc-ops-status-pills' aria-label='Task status summary'>
            <span className='mc-ops-pill'>
              <i aria-hidden='true' />
              {boardCounts.backlog} Backlog
            </span>
            <span className='mc-ops-pill mc-ops-pill-warn'>
              <i aria-hidden='true' />
              {boardCounts.todo} To Do
            </span>
            <span className='mc-ops-pill mc-ops-pill-info'>
              <i aria-hidden='true' />
              {boardCounts.inProgress} In Progress
            </span>
            {boardCounts.blocked > 0 ? (
              <span className='mc-ops-pill mc-ops-pill-warn'>
                <i aria-hidden='true' />
                {boardCounts.blocked} Blocked
              </span>
            ) : null}
            <span className='mc-ops-pill mc-ops-pill-info'>
              <i aria-hidden='true' />
              {boardCounts.review} Needs Review
            </span>
            <span className='mc-ops-pill mc-ops-pill-ok'>
              <i aria-hidden='true' />
              {boardCounts.done} Done
            </span>
          </div>

          <button
            type='button'
            className='mc-ops-primary-btn'
            onClick={() => {
              setFormError('')
              setDialogOpen(true)
            }}
          >
            <Plus size={16} aria-hidden='true' />
            Add Task
          </button>
        </div>
      </header>

      {launchSuccess && (
        <div className='mc-ops-banner mc-ops-banner-ok' role='status'>
          <span>{launchSuccess}</span>
          <button type='button' onClick={() => setLaunchSuccess('')} aria-label='Dismiss notice'>
            <X size={14} aria-hidden='true' />
          </button>
        </div>
      )}

      <div className='mc-ops-kpis' role='region' aria-label='Execution metrics'>
        <article className='mc-ops-kpi' data-tone='accent'>
          <span className='mc-ops-kpi-label'>Kanban Tasks</span>
          <strong className='mc-ops-kpi-value'>{boardCounts.total}</strong>
          <span className='mc-ops-kpi-sub'>
            {missionBoardTasks.length > 0
              ? 'Live mission tasks'
              : overview?.status === 'connected' && liveTasks.length > 0
                ? 'Live Hermes board'
                : 'Sample board'}
          </span>
        </article>

        <article className='mc-ops-kpi' data-tone='info'>
          <span className='mc-ops-kpi-label'>Active Missions</span>
          <strong className='mc-ops-kpi-value'>{missionStats.activeMissions}</strong>
          <span className='mc-ops-kpi-sub'>Orchestrated workflows</span>
        </article>

        <article className='mc-ops-kpi' data-tone='ok'>
          <span className='mc-ops-kpi-label'>Done</span>
          <strong className='mc-ops-kpi-value'>{boardCounts.done}</strong>
          <span className='mc-ops-kpi-sub'>
            {missionStats.completedMissions} completed mission{missionStats.completedMissions === 1 ? '' : 's'}
          </span>
        </article>

        <article className='mc-ops-kpi' data-tone='warn'>
          <span className='mc-ops-kpi-label'>Pending Approvals</span>
          <strong className='mc-ops-kpi-value'>{missionStats.totalApprovals}</strong>
          <span className='mc-ops-kpi-sub'>Actions &amp; reviews awaiting gate</span>
        </article>
      </div>

      <div className='mc-ops-subnav'>
        <div className='mc-ops-seg' role='tablist' aria-label='Execution sub-views'>
          <button
            type='button'
            role='tab'
            aria-selected={subView === 'kanban'}
            className='mc-ops-seg-btn'
            onClick={() => setSubView('kanban')}
          >
            <Kanban size={15} aria-hidden='true' />
            Kanban Board
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={subView === 'missions'}
            className='mc-ops-seg-btn'
            onClick={() => setSubView('missions')}
          >
            <GitBranch size={15} aria-hidden='true' />
            Missions &amp; DAG
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={subView === 'approvals'}
            className='mc-ops-seg-btn'
            onClick={() => setSubView('approvals')}
          >
            <ShieldCheck size={15} aria-hidden='true' />
            Approvals
            {missionStats.approvalsQueueCount > 0 && (
              <span className='mc-ops-seg-badge'>{missionStats.approvalsQueueCount}</span>
            )}
          </button>
        </div>
      </div>

      <div className='mc-ops-stage'>
        {subView === 'kanban' && (
          <p className='agent-board-live' data-live={liveUpdates ? 'on' : 'off'}>
            <span aria-hidden='true' />
            {liveUpdates ? 'Live: cards move as soon as the work changes' : 'Checking for changes every minute'}
          </p>
        )}

        {subView === 'kanban' && (
          <AgentBoard
            tasks={sampleTasks}
            liveTasks={liveTasks}
            missionTasks={missionBoardTasks}
            live={liveBoardMeta}
            onOpenTask={onOpenTask}
          />
        )}

        {subView === 'missions' && <LiveMissions view='missions' />}

        {subView === 'approvals' && (
          <div className='mc-ops-approvals-stack'>
            <MissionApprovals />
          </div>
        )}
      </div>

      {dialogOpen && (
        <div
          className='mc-ops-modal-backdrop'
          role='presentation'
          onClick={event => {
            if (event.target === event.currentTarget) setDialogOpen(false)
          }}
        >
          <div
            className='mc-ops-modal'
            role='dialog'
            aria-modal='true'
            aria-labelledby='mc-add-task-title'
          >
            <div className='mc-ops-modal-head'>
              <div>
                <span className='mc-ops-eyebrow'>Quick Launch</span>
                <h2 id='mc-add-task-title'>Add execution task</h2>
              </div>
              <button
                type='button'
                className='mc-ops-icon-btn'
                onClick={() => setDialogOpen(false)}
                aria-label='Close dialog'
              >
                <X size={16} aria-hidden='true' />
              </button>
            </div>

            <form className='mc-ops-form' onSubmit={handleCreateTask}>
              {formError && (
                <p className='mc-ops-form-error' role='alert'>
                  {formError}
                </p>
              )}

              <label className='mc-ops-field'>
                <span>Task title</span>
                <input
                  ref={titleInputRef}
                  type='text'
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  placeholder='e.g. Audit Q2 client onboarding pipeline'
                  maxLength={200}
                />
              </label>

              <div className='mc-ops-form-row'>
                <label className='mc-ops-field'>
                  <span>Workflow template</span>
                  <select
                    value={template}
                    onChange={e => setTemplate(e.target.value as MissionTemplate)}
                  >
                    {CREATION_TEMPLATES.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className='mc-ops-field'>
                  <span>Priority</span>
                  <select value={priority} onChange={e => setPriority(e.target.value as Priority)}>
                    <option value='low'>Low</option>
                    <option value='normal'>Normal</option>
                    <option value='high'>High</option>
                    <option value='urgent'>Urgent</option>
                  </select>
                </label>
              </div>

              <label className='mc-ops-field'>
                <span>Objective</span>
                <textarea
                  rows={3}
                  value={objective}
                  onChange={e => setObjective(e.target.value)}
                  placeholder='Describe the deliverable, context, or expected outcome...'
                  maxLength={3000}
                />
              </label>

              <div className='mc-ops-modal-foot'>
                <button
                  type='button'
                  className='mc-ops-ghost-btn'
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </button>
                <button type='submit' className='mc-ops-primary-btn' disabled={busy}>
                  {busy ? 'Launching…' : 'Launch Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  )
}
