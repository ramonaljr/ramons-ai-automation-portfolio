'use client'

import { useEffect, useMemo, useState } from 'react'

import { ArrowRight, GitBranch, Layers, MessagesSquare, Plus } from 'lucide-react'

import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { isOpenMission, missionAssignees, type Mission } from '@/lib/mission-control/missions'
import { formatViewHash, parseWorkflowDept } from '@/lib/mission-control/views'

import { ConsultThread } from '../components/consult-thread'
import { DepartmentSwarm } from '../components/department-swarm'
import { McN8nCanvas } from '../components/mc-n8n-canvas'
import { emitMcToast, McPillTabs } from '../components/tokari-ui'
import { useConsults } from '../components/use-consults'
import { useMemories } from '../components/use-memories'
import type { McViewProps } from '../mc-view-types'
import { useActionDecision, useMissionControl, type ExtendedMissionAction } from '../mission-control-context'

import './workflows.css'

export type WorkflowsViewProps = McViewProps & {
  initialMissionId?: string | null
  initialDept?: string | null
  onDeptChange?: (dept: string) => void
}

function missionTone(status: Mission['status']): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (status === 'completed') return 'good'
  if (status === 'blocked') return 'bad'
  if (status === 'needs_review') return 'wait'
  if (status === 'in_progress') return 'accent'

  return undefined
}

function slugifyDept(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function WorkflowsView({
  initialMissionId,
  initialDept,
  onDeptChange,
  onOpenNewMission,
  reducedMotion
}: WorkflowsViewProps) {
  const {
    missionsData,
    runtime,
    roster,
    actionsInbox,
    selectedMissionId,
    selectMission,
    liveTick
  } = useMissionControl()

  const decideAction = useActionDecision()

  const [level, setLevel] = useState<'swarms' | 'canvas'>(initialMissionId ? 'canvas' : 'swarms')
  const [selectedDept, setSelectedDept] = useState<string>('')
  const [localMissionId, setLocalMissionId] = useState<string>(initialMissionId ?? selectedMissionId ?? '')
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(0)
  const [syncedInitialId, setSyncedInitialId] = useState(initialMissionId ?? null)
  const [syncedInitialDept, setSyncedInitialDept] = useState(initialDept ?? null)

  if ((initialMissionId ?? null) !== syncedInitialId) {
    setSyncedInitialId(initialMissionId ?? null)

    if (initialMissionId) {
      setLocalMissionId(initialMissionId)
      setLevel('canvas')
    }
  }

  if ((initialDept ?? null) !== syncedInitialDept) {
    setSyncedInitialDept(initialDept ?? null)

    if (initialDept) {
      setSelectedDept(initialDept)
      setLevel('swarms')
    }
  }

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])

  // Derive departments dynamically from roster + missionAssignees + active mission steps so
  // custom onboarded departments always appear in the switcher.
  const departments = useMemo(() => {
    const seen = new Set<string>()
    const list: string[] = []

    const push = (name: string) => {
      const trimmed = name.trim()

      if (!trimmed) return
      const lower = trimmed.toLowerCase()

      if (seen.has(lower)) return
      seen.add(lower)
      list.push(trimmed)
    }

    for (const meta of missionAssignees) push(meta.department)

    for (const agent of roster) {
      if (agent.status !== 'retired') push(agent.department)
    }

    for (const mission of missions) {
      for (const step of mission.assignments) push(step.department)
    }

    return list
  }, [missions, roster])

  const activeDept = useMemo(() => {
    if (selectedDept) {
      const targetLower = selectedDept.toLowerCase()
      const targetSlug = slugifyDept(selectedDept)

      const matched = departments.find(
        d => d.toLowerCase() === targetLower || slugifyDept(d) === targetSlug
      )

      if (matched) return matched
    }

    return departments[0] ?? 'Chief of Staff'
  }, [departments, selectedDept])

  // Support #workflows:<dept> deep-links on mount, hashchange, and popstate.
  useEffect(() => {
    const applyDeptFromHash = () => {
      const parsed = parseWorkflowDept(window.location.hash)

      if (!parsed) return
      const targetLower = parsed.toLowerCase()
      const targetSlug = slugifyDept(parsed)

      const matched = departments.find(
        dept => dept.toLowerCase() === targetLower || slugifyDept(dept) === targetSlug
      )

      if (matched) {
        setSelectedDept(matched)
        setLevel('swarms')
      }
    }

    applyDeptFromHash()
    window.addEventListener('hashchange', applyDeptFromHash)
    window.addEventListener('popstate', applyDeptFromHash)

    return () => {
      window.removeEventListener('hashchange', applyDeptFromHash)
      window.removeEventListener('popstate', applyDeptFromHash)
    }
  }, [departments])

  const handleSelectDept = (dept: string) => {
    setSelectedDept(dept)

    if (onDeptChange) {
      onDeptChange(dept)

      return
    }

    const nextHash = formatViewHash('workflows', { dept })

    if (window.location.hash.replace(/^#/, '') !== nextHash) {
      const url = new URL(window.location.href)

      url.hash = nextHash
      window.history.replaceState(null, '', url)
    }
  }

  const refreshKey = useMemo(
    () => `${liveTick}|${missions.map(m => `${m.id}:${m.version}`).join(',')}`,
    [liveTick, missions]
  )

  useEffect(() => {
    const initial = window.setTimeout(() => setNowMs(Date.now()), 0)
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000)

    return () => {
      window.clearTimeout(initial)
      window.clearInterval(timer)
    }
  }, [])

  const activeMission = useMemo(
    () => missions.find(m => m.id === (localMissionId || selectedMissionId)) ?? missions[0] ?? null,
    [missions, localMissionId, selectedMissionId]
  )

  // Fetch consults ONCE and filter client-side for both the active department and active mission.
  const allConsults = useConsults(null, refreshKey)
  const { memories, reload: reloadMemories } = useMemories(refreshKey)

  const missionConsults = useMemo(
    () =>
      activeMission
        ? allConsults.consults.filter(c => c.missionId === activeMission.id)
        : [],
    [activeMission, allConsults.consults]
  )

  const openMission = (missionId: string) => {
    setLocalMissionId(missionId)
    selectMission(missionId)
    setLevel('canvas')
  }

  const connectors = useMemo(() => actionsInbox?.connectors ?? [], [actionsInbox])

  const deptMissions = useMemo(() => {
    const lower = activeDept.toLowerCase()

    return missions
      .filter(mission => mission.assignments.some(step => step.department.toLowerCase() === lower))
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  }, [missions, activeDept])

  const deptRoster = useMemo(() => {
    const lower = activeDept.toLowerCase()

    return roster.filter(agent => agent.status !== 'retired' && agent.department.toLowerCase() === lower)
  }, [roster, activeDept])

  const fallbackMeta = useMemo(
    () => missionAssignees.filter(item => item.department.toLowerCase() === activeDept.toLowerCase()),
    [activeDept]
  )

  const deptProfileSet = useMemo(() => {
    const profiles = new Set<string>()

    for (const agent of deptRoster) profiles.add(agent.hermesProfile.toLowerCase())
    for (const meta of fallbackMeta) profiles.add(meta.id.toLowerCase())

    return profiles
  }, [deptRoster, fallbackMeta])

  const deptConsults = useMemo(
    () =>
      allConsults.consults.filter(
        c =>
          deptProfileSet.has(c.askingProfile.toLowerCase()) ||
          deptProfileSet.has(c.targetProfile.toLowerCase())
      ),
    [allConsults.consults, deptProfileSet]
  )

  const deptPendingApprovals = useMemo(() => {
    const deptMissionIds = new Set(deptMissions.map(m => m.id))

    return (actionsInbox?.actions ?? []).filter(
      action => action.status === 'pending' && deptMissionIds.has(action.mission_id)
    ).length
  }, [actionsInbox, deptMissions])

  const deptTabs = useMemo(
    () =>
      departments.map(dept => ({
        id: dept,
        label: dept,
        count: missions.filter(
          m => isOpenMission(m) && m.assignments.some(step => step.department.toLowerCase() === dept.toLowerCase())
        ).length
      })),
    [departments, missions]
  )

  const activeRunCountForProfile = (profile: string) => {
    const match = runtime?.profiles?.find(item => item.profile.toLowerCase() === profile.toLowerCase())

    return match?.active.length ?? 0
  }

  async function approveAction(action: ExtendedMissionAction): Promise<string | null> {
    if (approvingId) return null
    setApprovingId(action.id)

    try {
      const result = await decideAction({
        command: 'approve',
        missionId: action.mission_id,
        actionId: action.id,
        title: action.title,
        checklist: action.checklist ?? []
      })

      if (!result.ok) {
        const errorText = result.error ?? 'The approval did not go through.'

        emitMcToast(errorText, 'bad')

        return errorText
      }

      emitMcToast(`Approved: ${action.title}`, 'ok')

      return null
    } finally {
      setApprovingId(null)
    }
  }

  const missionActions = useMemo(
    () =>
      activeMission
        ? (actionsInbox?.actions ?? []).filter(action => action.mission_id === activeMission.id)
        : [],
    [actionsInbox, activeMission]
  )

  return (
    <section className='mc-v2-page' aria-label='Workflows and Agent Swarms'>
      <header className='mc-v2-page-head'>
        <div className='mc-v2-page-title'>
          <span className='mc-v2-eyebrow'>Work</span>
          <h1>Workflows</h1>
          <p>
            {level === 'swarms'
              ? 'Department agent swarms, approved tools, live consults, and connected n8n gates.'
              : 'Interactive per-task workflow canvas with hand-offs, replay, sub-nodes, and owner controls.'}
          </p>
        </div>

        <div className='mc-wf-head-actions'>
          <div className='mc-v2-tabs' role='tablist' aria-label='Workflow level'>
            <button
              type='button'
              role='tab'
              aria-selected={level === 'swarms'}
              className='mc-v2-tab'
              onClick={() => setLevel('swarms')}
            >
              <Layers size={13} aria-hidden='true' />
              Agent swarms
            </button>
            <button
              type='button'
              role='tab'
              aria-selected={level === 'canvas'}
              className='mc-v2-tab'
              disabled={!activeMission}
              onClick={() => setLevel('canvas')}
            >
              <GitBranch size={13} aria-hidden='true' />
              Task canvas
            </button>
          </div>

          <button type='button' className='mc-v2-btn is-primary' onClick={onOpenNewMission}>
            <Plus size={15} aria-hidden='true' />
            New mission
          </button>
        </div>
      </header>

      {level === 'swarms' ? (
        <>
          <div className='mc-wf-dept-strip'>
            <McPillTabs
              tabs={deptTabs}
              value={activeDept}
              onChange={handleSelectDept}
              layoutId='mc-wf-dept-pill'
              ariaLabel='Departments'
            />
          </div>

          <DepartmentSwarm
            department={activeDept}
            agents={deptRoster}
            fallbackMeta={fallbackMeta}
            activeRunCountForProfile={activeRunCountForProfile}
            connectors={connectors}
            consults={deptConsults}
            pendingApprovals={deptPendingApprovals}
            missions={deptMissions}
            reducedMotion={reducedMotion}
            onOpenMission={openMission}
          />

          <div className='mc-v2-grid-2'>
            <article className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <h2>Missions involving {activeDept}</h2>
                  <p className='mc-v2-note'>Click any mission to open its Level 2 per-task n8n canvas.</p>
                </div>
                <span className='mc-v2-pill'>{deptMissions.length} missions</span>
              </div>

              {deptMissions.length === 0 ? (
                <div className='mc-v2-empty'>
                  <strong>No missions touch {activeDept} yet</strong>
                  <p>Select another department or launch a new mission to inspect its execution canvas.</p>
                  {missions.length > 0 && (
                    <button
                      type='button'
                      className='mc-v2-btn is-sm'
                      onClick={() => openMission(missions[0].id)}
                    >
                      Open latest mission canvas
                      <ArrowRight size={13} aria-hidden='true' />
                    </button>
                  )}
                </div>
              ) : (
                <div className='mc-wf-mission-list'>
                  {deptMissions.map(mission => (
                    <button
                      key={mission.id}
                      type='button'
                      className='mc-wf-mission-item'
                      onClick={() => openMission(mission.id)}
                    >
                      <div className='mc-wf-mission-copy'>
                        <strong>{mission.title}</strong>
                        <small>
                          {mission.assignments.length} steps · {mission.priority} ·{' '}
                          {nowMs > 0 ? relativeTimeShort(mission.updatedAt, nowMs) : 'Recent'}
                        </small>
                      </div>
                      <div className='mc-wf-mission-end'>
                        <span className='mc-v2-pill' data-tone={missionTone(mission.status)}>
                          {mission.status.replaceAll('_', ' ')}
                        </span>
                        <ArrowRight size={14} aria-hidden='true' />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </article>

            <article className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <h2>Live consult edges</h2>
                  <p className='mc-v2-note'>Peer-to-peer questions involving {activeDept}.</p>
                </div>
                <span
                  className='mc-v2-pill'
                  data-tone={deptConsults.some(c => c.status === 'open') ? 'wait' : undefined}
                >
                  <MessagesSquare size={12} aria-hidden='true' />
                  {deptConsults.length}
                </span>
              </div>

              {deptConsults.length === 0 ? (
                <p className='mc-v2-note'>No cross-department consults recorded for {activeDept}.</p>
              ) : (
                <div className='mc-wf-consult-stack'>
                  {Array.from(new Set(deptConsults.map(c => c.parentAssignmentId)))
                    .slice(0, 4)
                    .map(parentId => (
                      <ConsultThread
                        key={parentId}
                        assignmentId={parentId}
                        consults={deptConsults}
                        onChanged={allConsults.reload}
                      />
                    ))}
                </div>
              )}
            </article>
          </div>
        </>
      ) : activeMission ? (
        <McN8nCanvas
          key={activeMission.id}
          mission={activeMission}
          consults={missionConsults}
          memories={memories}
          onConsultsChanged={allConsults.reload}
          onMemoriesChanged={reloadMemories}
          onBack={() => setLevel('swarms')}
          allMissions={missions}
          onSelectMission={openMission}
          missionActions={missionActions}
          onApproveAction={approveAction}
          approvingActionId={approvingId}
          reducedMotion={reducedMotion}
        />
      ) : (
        <div className='mc-v2-card'>
          <div className='mc-v2-empty'>
            <strong>No missions loaded yet</strong>
            <p>Create a mission to inspect its interactive step-by-step workflow canvas.</p>
            <button type='button' className='mc-v2-btn is-primary is-sm' onClick={onOpenNewMission}>
              <Plus size={14} aria-hidden='true' />
              New mission
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
