'use client'

import { useState } from 'react'

import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Circle, Loader2, Pause, Play } from 'lucide-react'

import { Progress } from '@/components/ui/progress'
import type { Mission } from '@/lib/mission-control/missions'
import { formatStamp } from '@/lib/mission-control/time'

import { useMissionControl } from '../mission-control-context'

export function MissionGoalRunCard({
  mission,
  onSelectAssignment
}: {
  mission: Mission
  onSelectAssignment: (id: string) => void
}) {
  const { busy, submitMissionCommand, findLatestAttempt } = useMissionControl()
  const [expanded, setExpanded] = useState(true)

  const total = Math.max(1, mission.assignments.length)
  const accepted = mission.assignments.filter(a => a.status === 'accepted').length
  const pct = Math.round((accepted / total) * 100)
  const blockers = mission.assignments.filter(a => a.status === 'blocked' || a.status === 'returned')

  const nextStep =
    mission.assignments.find(a => a.status === 'ready' || a.status === 'in_progress' || a.status === 'returned') ??
    mission.assignments.find(a => a.status !== 'accepted') ??
    null

  const ringRadius = 18
  const ringCirc = 2 * Math.PI * ringRadius
  const ringOffset = ringCirc - (pct / 100) * ringCirc

  return (
    <div className='mc-goal-run-grid'>
      {/* Goal Card */}
      <section className='mc-goal-card' aria-label='Mission Goal Progress'>
        <div className='mc-goal-head'>
          <svg width='46' height='46' viewBox='0 0 46 46' aria-hidden='true'>
            <circle cx='23' cy='23' r={ringRadius} fill='none' stroke='var(--track)' strokeWidth='4' />
            <circle
              cx='23'
              cy='23'
              r={ringRadius}
              fill='none'
              stroke='var(--mc-ok)'
              strokeWidth='4'
              strokeLinecap='round'
              strokeDasharray={ringCirc}
              strokeDashoffset={ringOffset}
              transform='rotate(-90 23 23)'
            />
            <text x='23' y='26' textAnchor='middle' fontSize='10' fontWeight='700' fill='var(--mc-ink)'>
              {pct}%
            </text>
          </svg>
          <div style={{ minWidth: 0, flex: 1 }}>
            <strong style={{ display: 'block', fontSize: '1rem' }}>{mission.title}</strong>
            <span style={{ fontSize: '0.875rem', color: 'var(--mc-muted)' }}>
              {accepted} of {mission.assignments.length} sub-goals done
            </span>
          </div>
          {blockers.length > 0 && (
            <span className='mc-pill' data-tone='warn'>
              {blockers.length} blocker{blockers.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <div className='mc-goal-list'>
          {mission.assignments.map(step => (
            <div key={step.id} className='mc-goal-step'>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                {step.status === 'accepted' ? (
                  <CheckCircle2 size={15} style={{ color: 'var(--mc-ok)', flexShrink: 0 }} aria-hidden='true' />
                ) : step.status === 'in_progress' ? (
                  <Loader2 size={15} className='mc-spin' style={{ color: 'var(--select)', flexShrink: 0 }} aria-hidden='true' />
                ) : step.status === 'blocked' || step.status === 'returned' ? (
                  <AlertTriangle size={15} style={{ color: 'var(--danger)', flexShrink: 0 }} aria-hidden='true' />
                ) : (
                  <Circle size={15} style={{ color: 'var(--mc-muted)', flexShrink: 0 }} aria-hidden='true' />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{step.title}</span>
              </span>
              <span style={{ fontFamily: 'var(--mc-mono)', fontSize: '0.75rem', color: 'var(--mc-muted)' }}>
                {step.department}
              </span>
            </div>
          ))}
        </div>

        {nextStep && (
          <div className='mc-goal-next-box'>
            <div>
              <span className='aos-eyebrow'>Next step</span>
              <strong style={{ display: 'block', fontSize: '0.875rem' }}>{nextStep.title}</strong>
              <span style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>{nextStep.department}</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type='button' className='mc-btn-ghost' onClick={() => onSelectAssignment(nextStep.id)}>
                Inspect
              </button>
              {nextStep.executionMode !== 'external_receipt' &&
                (nextStep.status === 'ready' ||
                  nextStep.status === 'returned' ||
                  (nextStep.status === 'blocked' && nextStep.executionMode === 'worker')) && (
                  <button
                    type='button'
                    className='mc-btn-primary'
                    disabled={busy}
                    onClick={() =>
                      void submitMissionCommand({
                        action: nextStep.status === 'blocked' ? 'retry' : 'start',
                        missionId: mission.id,
                        assignmentId: nextStep.id,
                        expectedVersion: nextStep.version
                      })
                    }
                  >
                    {nextStep.status === 'blocked' ? 'Retry' : 'Run now'}
                  </button>
                )}
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Run Card */}
      <section className='mc-run-card' aria-label='Mission Run Card'>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <span className='aos-eyebrow'>Step log · {mission.template.replaceAll('_', ' ')}</span>
            <strong style={{ display: 'block', fontSize: '1rem' }}>Step execution log</strong>
          </div>
          <button
            type='button'
            className='mc-btn-ghost'
            onClick={() => setExpanded(v => !v)}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>

        <Progress
          size='sm'
          value={accepted}
          max={total}
          tone={blockers.length > 0 ? 'danger' : accepted === total ? 'success' : 'accent'}
          label='Execution progress'
          valueText={`Step ${Math.min(total, accepted + 1)} of ${total}`}
        />

        {expanded && (
          <div className='mc-run-rail'>
            {mission.assignments.map(step => {
              const attempt = findLatestAttempt(step.id)

              return (
                <div key={step.id} className='mc-run-step-row' data-status={step.status}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', fontSize: '0.875rem' }}>{step.title}</strong>
                    <code style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>
                      {step.key}({step.assignee})
                    </code>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {attempt?.modelServed && (
                      <span style={{ fontFamily: 'var(--mc-mono)', fontSize: '0.75rem', color: 'var(--mc-muted)' }}>
                        {attempt.modelServed}
                      </span>
                    )}
                    <span className='mc-pill' data-status={step.status}>
                      {step.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 6, borderTop: '1px solid var(--mc-line)' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--mc-muted)' }}>
            Started {formatStamp(mission.createdAt)}
          </span>
          {mission.lifecycle === 'active' ? (
            <button
              type='button'
              className='mc-btn-ghost'
              disabled={busy}
              onClick={() =>
                void submitMissionCommand({
                  action: 'pause',
                  missionId: mission.id,
                  expectedVersion: mission.version
                })
              }
            >
              <Pause size={13} aria-hidden='true' /> Pause
            </button>
          ) : mission.lifecycle === 'paused' ? (
            <button
              type='button'
              className='mc-btn-primary'
              disabled={busy}
              onClick={() =>
                void submitMissionCommand({
                  action: 'resume',
                  missionId: mission.id,
                  expectedVersion: mission.version
                })
              }
            >
              <Play size={13} aria-hidden='true' /> Resume
            </button>
          ) : null}
        </div>
      </section>
    </div>
  )
}
