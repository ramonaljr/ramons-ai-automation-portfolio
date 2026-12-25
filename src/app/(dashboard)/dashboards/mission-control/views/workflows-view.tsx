'use client'

import { useEffect, useMemo, useState } from 'react'

import {
  ArrowRight,
  GitBranch,
  Layers,
  MessagesSquare,
  Plug,
  Plus,
  ShieldCheck,
  Wrench
} from 'lucide-react'

import { approvedTools } from '@/lib/mission-control/agents'
import { relativeTimeShort } from '@/lib/mission-control/agentos-metrics'
import { isOpenMission, missionAssignees, type Mission } from '@/lib/mission-control/missions'
import { getSupabase } from '@/lib/supabase'

import { AgentAvatar } from '../components/agent-avatar'
import { postWithConfirm } from '../components/confirm-code'
import { ConsultThread } from '../components/consult-thread'
import { McN8nCanvas } from '../components/mc-n8n-canvas'
import { useConsults } from '../components/use-consults'
import { useMemories } from '../components/use-memories'
import type { McViewProps } from '../mc-view-types'
import { useMissionControl, type ExtendedMissionAction } from '../mission-control-context'

import './workflows.css'

export type WorkflowsViewProps = McViewProps & {
  initialMissionId?: string | null
}

const DEPARTMENTS = [
  'Chief of Staff',
  'Orchestrator',
  'Sales & Revenue Ops',
  'Delivery & Client Operations',
  'Finance & Back Office',
  'Marketing',
  'Client Success',
  'Engineering & Data',
  'Quality Assurance',
  'Operations'
] as const

const TOOL_LABEL_BY_ID = new Map<string, { label: string; access: string }>(
  approvedTools.map(tool => [tool.id, { label: tool.label, access: tool.access }])
)

function missionTone(status: Mission['status']): 'good' | 'wait' | 'bad' | 'accent' | undefined {
  if (status === 'completed') return 'good'
  if (status === 'blocked') return 'bad'
  if (status === 'needs_review') return 'wait'
  if (status === 'in_progress') return 'accent'

  return undefined
}

function agentStatusTone(status: string): 'good' | 'wait' | 'bad' | undefined {
  if (status === 'active') return 'good'
  if (status === 'onboarding' || status === 'draft') return 'wait'
  if (status === 'paused') return 'bad'

  return undefined
}

export function WorkflowsView({
  initialMissionId,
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
    refreshAll
  } = useMissionControl()

  const [level, setLevel] = useState<'swarms' | 'canvas'>(initialMissionId ? 'canvas' : 'swarms')
  const [activeDept, setActiveDept] = useState<string>(DEPARTMENTS[0])
  const [localMissionId, setLocalMissionId] = useState<string>(initialMissionId ?? selectedMissionId ?? '')
  const [approvingId, setApprovingId] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(0)
  const [syncedInitialId, setSyncedInitialId] = useState(initialMissionId ?? null)

  if ((initialMissionId ?? null) !== syncedInitialId) {
    setSyncedInitialId(initialMissionId ?? null)

    if (initialMissionId) {
      setLocalMissionId(initialMissionId)
      setLevel('canvas')
    }
  }

  const missions = useMemo(() => missionsData?.missions ?? [], [missionsData])
  const refreshKey = useMemo(() => missions.map(m => `${m.id}:${m.version}`).join(','), [missions])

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

  const allConsults = useConsults(null, refreshKey)
  const missionConsults = useConsults(level === 'canvas' && activeMission ? activeMission.id : null, refreshKey)
  const { memories, reload: reloadMemories } = useMemories(refreshKey)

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
    const matched = roster.filter(agent => agent.status !== 'retired' && agent.department.toLowerCase() === lower)

    if (matched.length > 0) return matched

    return []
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

  const deptToolIds = useMemo(() => {
    const ids = new Set<string>()

    for (const agent of deptRoster) {
      for (const toolId of agent.toolAllowlist) ids.add(toolId)
    }

    return Array.from(ids)
  }, [deptRoster])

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

  const deptMissionCount = (dept: string) =>
    missions.filter(
      m => isOpenMission(m) && m.assignments.some(step => step.department.toLowerCase() === dept.toLowerCase())
    ).length

  const activeRunCountForProfile = (profile: string) => {
    const match = runtime?.profiles?.find(item => item.profile.toLowerCase() === profile.toLowerCase())

    return match?.active.length ?? 0
  }

  async function approveAction(action: ExtendedMissionAction): Promise<string | null> {
    if (approvingId) return null
    setApprovingId(action.id)

    try {
      const token = (await getSupabase()?.auth.getSession())?.data.session?.access_token

      const result = await postWithConfirm(extra =>
        fetch('/api/mission-control/actions', {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            command: 'approve',
            missionId: action.mission_id,
            actionId: action.id,
            title: action.title,
            checklist: action.checklist ?? [],
            ...extra
          })
        })
      )

      if (!result.ok) {
        return typeof result.data.error === 'string' ? result.data.error : 'The approval did not go through.'
      }

      await refreshAll()

      return null
    } catch {
      return 'The approval service did not answer. Check your connection and try again.'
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
              : 'Interactive per-task workflow canvas with hand-offs, sub-nodes, and owner controls.'}
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <div className='mc-v2-tabs' role='tablist' aria-label='Workflow level'>
            <button
              type='button'
              role='tab'
              aria-selected={level === 'swarms'}
              className='mc-v2-tab'
              onClick={() => setLevel('swarms')}
            >
              <Layers size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} aria-hidden='true' />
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
              <GitBranch size={13} style={{ marginRight: 5, verticalAlign: '-2px' }} aria-hidden='true' />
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
          <div className='mc-wf-dept-strip' role='group' aria-label='Departments'>
            {DEPARTMENTS.map(dept => {
              const count = deptMissionCount(dept)

              return (
                <button
                  key={dept}
                  type='button'
                  className='mc-wf-dept-chip'
                  aria-pressed={activeDept === dept}
                  onClick={() => setActiveDept(dept)}
                >
                  <span>{dept}</span>
                  {count > 0 && <span className='mc-wf-dept-count'>{count}</span>}
                </button>
              )
            })}
          </div>

          <div className='mc-v2-card'>
            <div className='mc-v2-card-head'>
              <div>
                <h2>{activeDept} swarm</h2>
                <p className='mc-v2-note'>
                  Live Hermes agents assigned to this department, with approved tool access and approval gates.
                </p>
              </div>
              <span className='mc-wf-chip' data-tone={deptPendingApprovals > 0 ? 'wait' : 'good'}>
                <ShieldCheck size={13} aria-hidden='true' />
                Owner approval gate: {deptPendingApprovals > 0 ? `${deptPendingApprovals} pending` : 'Clear'}
              </span>
            </div>

            <div className='mc-wf-agent-grid'>
              {deptRoster.length > 0
                ? deptRoster.map(agent => {
                    const running = activeRunCountForProfile(agent.hermesProfile)

                    return (
                      <article key={agent.id} className='mc-wf-agent-card'>
                        <div className='mc-wf-agent-head'>
                          <AgentAvatar id={agent.slug} name={agent.displayName} size={42} />
                          <div className='mc-wf-agent-meta'>
                            <strong>{agent.displayName}</strong>
                            <small>profile: {agent.hermesProfile}</small>
                          </div>
                          <span className='mc-v2-pill' data-tone={agentStatusTone(agent.status)}>
                            {running > 0 ? `${running} running` : agent.status}
                          </span>
                        </div>

                        <div className='mc-wf-chip-row'>
                          <span className='mc-wf-chip'>{agent.modelTier} tier</span>
                          <span className='mc-wf-chip'>{agent.toolPolicy.replaceAll('_', ' ')}</span>
                          <span className='mc-wf-chip'>max {agent.maxConcurrent}x</span>
                        </div>

                        {agent.toolAllowlist.length > 0 ? (
                          <div className='mc-wf-chip-row'>
                            {agent.toolAllowlist.map(toolId => {
                              const meta = TOOL_LABEL_BY_ID.get(toolId)

                              return (
                                <span
                                  key={toolId}
                                  className='mc-wf-chip'
                                  data-tone={meta?.access === 'safe write' ? 'wait' : 'accent'}
                                >
                                  <Wrench size={11} aria-hidden='true' />
                                  {meta?.label ?? toolId}
                                </span>
                              )
                            })}
                          </div>
                        ) : (
                          <p className='mc-v2-note'>Inference only: no external tool writes enabled.</p>
                        )}
                      </article>
                    )
                  })
                : fallbackMeta.map(meta => {
                    const running = activeRunCountForProfile(meta.id)

                    return (
                      <article key={meta.id} className='mc-wf-agent-card'>
                        <div className='mc-wf-agent-head'>
                          <AgentAvatar id={meta.id} name={meta.name} size={42} />
                          <div className='mc-wf-agent-meta'>
                            <strong>{meta.name}</strong>
                            <small>profile: {meta.id}</small>
                          </div>
                          <span className='mc-v2-pill' data-tone={running > 0 ? 'good' : undefined}>
                            {running > 0 ? `${running} running` : 'ready'}
                          </span>
                        </div>
                        <p className='mc-v2-note'>
                          Roster metadata syncing from Hermes registry. Department hand-offs remain active.
                        </p>
                      </article>
                    )
                  })}
            </div>

            {deptToolIds.length > 0 && (
              <div>
                <p className='mc-v2-note' style={{ marginBottom: 6 }}>
                  Approved tools for {activeDept}
                </p>
                <div className='mc-wf-chip-row'>
                  {deptToolIds.map(toolId => {
                    const meta = TOOL_LABEL_BY_ID.get(toolId)

                    return (
                      <span
                        key={toolId}
                        className='mc-wf-chip'
                        data-tone={meta?.access === 'safe write' ? 'wait' : undefined}
                      >
                        {meta?.label ?? toolId} ({meta?.access ?? 'read'})
                      </span>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <div className='mc-v2-grid-2'>
            <article className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <h2>Connected n8n connectors</h2>
                  <p className='mc-v2-note'>Server-enforced webhook gates for external actions.</p>
                </div>
                <span className='mc-v2-pill'>
                  <Plug size={12} aria-hidden='true' />
                  {connectors.filter(c => c.enabled).length}/{connectors.length} on
                </span>
              </div>

              {connectors.length === 0 ? (
                <p className='mc-v2-note'>No connector status returned yet.</p>
              ) : (
                <div className='mc-wf-conn-grid'>
                  {connectors.map(connector => {
                    const isWarn = connector.enabled && connector.n8nActive === false

                    return (
                      <div key={connector.actionType} className='mc-wf-conn-card'>
                        <div style={{ minWidth: 0 }}>
                          <strong>{connector.label}</strong>
                          <small>{connector.app}</small>
                        </div>
                        <span
                          className='mc-wf-light'
                          data-on={connector.enabled && !isWarn ? 'true' : undefined}
                          data-state={isWarn ? 'warn' : undefined}
                          title={connector.enabled ? (isWarn ? 'n8n workflow inactive' : 'Active') : 'Disabled'}
                          aria-label={connector.enabled ? 'Connected' : 'Disabled'}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </article>

            <article className='mc-v2-card'>
              <div className='mc-v2-card-head'>
                <div>
                  <h2>Live consult edges</h2>
                  <p className='mc-v2-note'>Peer-to-peer questions involving {activeDept}.</p>
                </div>
                <span className='mc-v2-pill' data-tone={deptConsults.some(c => c.status === 'open') ? 'wait' : undefined}>
                  <MessagesSquare size={12} aria-hidden='true' />
                  {deptConsults.length}
                </span>
              </div>

              {deptConsults.length === 0 ? (
                <p className='mc-v2-note'>No cross-department consults recorded for {activeDept}.</p>
              ) : (
                <div style={{ display: 'grid', gap: 10 }}>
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
                    <div style={{ minWidth: 0 }}>
                      <strong>{mission.title}</strong>
                      <small>
                        {mission.assignments.length} steps · {mission.priority} ·{' '}
                        {nowMs > 0 ? relativeTimeShort(mission.updatedAt, nowMs) : 'Recent'}
                      </small>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
        </>
      ) : activeMission ? (
        <McN8nCanvas
          key={activeMission.id}
          mission={activeMission}
          consults={missionConsults.consults}
          memories={memories}
          onConsultsChanged={() => {
            missionConsults.reload()
            allConsults.reload()
          }}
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
