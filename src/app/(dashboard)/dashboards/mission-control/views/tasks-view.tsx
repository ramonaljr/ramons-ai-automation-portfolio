'use client'

import { useMemo, useState } from 'react'

import { AlertTriangle, Plus, RefreshCw, ShieldCheck } from 'lucide-react'

import { collapseRepeatedTasks } from '@/lib/mission-control/board'
import { isOpenMission, missionAssignees, type Mission } from '@/lib/mission-control/missions'
import { tabFor, type TabOf } from '@/lib/mission-control/views'

import { AgentBoard, normalizeKanbanStatus, type AgentBoardTask } from '../agent-board'
import { AgentAvatar } from '../components/agent-avatar'
import { McPillTabs } from '../components/tokari-ui'
import { LiveMissions } from '../live-missions'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl } from '../mission-control-context'

import './tasks.css'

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

export type TasksViewProps = McViewProps & {
  liveTasks?: AgentBoardTask[]
  onOpenTask?: (task: AgentBoardTask) => void
}

function dispatchOpenCreateMission() {
  window.dispatchEvent(new Event('mc-open-create-mission'))
}

export function TasksView({
  overview,
  liveTasks = [],
  onOpenTask,
  onOpenWorkflow,
  onNavigate,
  tab,
  onTabChange
}: TasksViewProps) {
  const subView = tabFor('tasks', tab)

  const { missionsData, missionsError, actionsInbox, roster, runtime, pulse, liveUpdates, refreshAll } =
    useMissionControl()

  const [assigneeFilter, setAssigneeFilter] = useState<string>('')

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])
  const missionBoardTasks = useMemo(() => mapMissionsToBoardTasks(missions), [missions])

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
              department: agent.department,
              profile: agent.hermesProfile
            }))
        : missionAssignees.map(agent => ({
            id: agent.id,
            name: agent.name,
            department: agent.department,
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

  const liveBoardMeta =
    overview?.status === 'connected' ? { stale: overview.stale, fetchedAt: overview.fetchedAt } : null

  const handleBoardOpen = (task: AgentBoardTask) => {
    if (task.missionId) {
      onOpenWorkflow(task.missionId)

      return
    }

    onOpenTask?.(task)
  }

  const isLoading = missionsData === null && !missionsError
  const totalCount = missionBoardTasks.length > 0 ? missionBoardTasks.length : liveTasks.length

  return (
    <section className='mc-v2-page' aria-label='Task Board'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Today</span>
          <h1>Task Board</h1>
          <p>
            {pulse.openMissions} open {pulse.openMissions === 1 ? 'mission' : 'missions'} · {totalCount}{' '}
            {totalCount === 1 ? 'task' : 'tasks'}
            {isLoading ? ' · loading…' : ''}
          </p>
        </div>
        <button type='button' className='mc-v2-btn is-primary' onClick={dispatchOpenCreateMission}>
          <Plus size={15} aria-hidden='true' />
          New mission
        </button>
      </header>

      <div className='mc-tasks-strip' role='group' aria-label='Filter tasks by agent'>
        <button
          type='button'
          className='mc-tasks-agent-pill'
          aria-pressed={assigneeFilter === ''}
          onClick={() => setAssigneeFilter('')}
        >
          <span>All</span>
          <small>{totalCount}</small>
        </button>
        {busyStripAgents.map(agent => {
          const active = assigneeFilter === agent.department

          return (
            <button
              key={agent.id}
              type='button'
              className='mc-tasks-agent-pill'
              data-busy={agent.count > 0 ? 'true' : undefined}
              aria-pressed={active}
              onClick={() => setAssigneeFilter(prev => (prev === agent.department ? '' : agent.department))}
            >
              <AgentAvatar id={agent.id} size={22} />
              <span>{agent.name}</span>
              <small>{agent.count > 0 ? `${agent.count} active` : 'idle'}</small>
            </button>
          )
        })}
      </div>

      {missionsError && (
        <div className='mc-tasks-banner is-error' role='alert'>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={15} aria-hidden='true' />
            {missionsError}
          </span>
          <button type='button' className='mc-v2-btn is-sm' onClick={() => void refreshAll()}>
            <RefreshCw size={13} aria-hidden='true' />
            Retry
          </button>
        </div>
      )}

      <div className='mc-tasks-controls'>
        <McPillTabs<TabOf<'tasks'>>
          layoutId='mc-tasks-subtab'
          ariaLabel='Task Board views'
          value={subView}
          onChange={onTabChange}
          tabs={[
            { id: 'board', label: 'Board', count: totalCount },
            { id: 'missions', label: 'Missions', count: missions.length }
          ]}
        />

        <button type='button' className='mc-v2-btn is-sm' onClick={() => onNavigate('inbox', { tab: 'approvals' })}>
          <ShieldCheck size={14} aria-hidden='true' />
          Approvals
          {approvalsQueueCount > 0 && <span className='mc-v2-nav-badge is-warn'>{approvalsQueueCount}</span>}
        </button>
      </div>

      <div className='mc-tasks-stage'>
        {subView === 'board' &&
          (isLoading ? (
            <div className='mc-v2-card'>
              <p className='mc-v2-note'>Loading live missions and task assignments…</p>
            </div>
          ) : missionsError && missionBoardTasks.length === 0 ? (
            <div className='mc-v2-card'>
              <div className='mc-v2-empty'>
                <strong>Task board unavailable</strong>
                <p>{missionsError}</p>
                <button type='button' className='mc-v2-btn is-sm' onClick={() => void refreshAll()}>
                  <RefreshCw size={13} aria-hidden='true' /> Retry
                </button>
              </div>
            </div>
          ) : (
            <AgentBoard
              tasks={[]}
              liveTasks={liveTasks}
              missionTasks={missionBoardTasks}
              live={liveBoardMeta}
              ownerFilter={assigneeFilter}
              onOwnerFilterChange={setAssigneeFilter}
              onOpenTask={handleBoardOpen}
              onNewMission={dispatchOpenCreateMission}
              liveUpdates={liveUpdates}
            />
          ))}

        {subView === 'missions' && (
          <div className='mc-v2-card'>
            <LiveMissions view='missions' onOpenWorkflow={onOpenWorkflow} />
          </div>
        )}
      </div>
    </section>
  )
}
