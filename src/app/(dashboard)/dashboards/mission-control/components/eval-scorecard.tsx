'use client'

import { useMemo } from 'react'

import { AlertCircle, ArrowRight } from 'lucide-react'

import type { AgentOsSummary } from '@/lib/mission-control/agentos-metrics'

type CollectiveSummary = AgentOsSummary['collectives'][number]
import { isOpenMission, type Mission } from '@/lib/mission-control/missions'

export function EvalScorecard({
  missions,
  collectives,
  onOpenMission
}: {
  missions: Mission[]
  collectives: CollectiveSummary[]
  onOpenMission: (missionId: string) => void
}) {
  const stats = useMemo(() => {
    const allAssignments = missions.flatMap(m =>
      m.assignments.map(a => ({ ...a, missionId: m.id, missionTitle: m.title }))
    )

    const accepted = allAssignments.filter(a => a.status === 'accepted')
    const flagged = allAssignments.filter(a => a.status === 'blocked' || a.status === 'returned')

    // Only open missions can still be reviewed; a canceled mission's submitted step is history.
    const openMissionIds = new Set(missions.filter(isOpenMission).map(m => m.id))
    const pendingReview = allAssignments.filter(a => a.status === 'submitted' && openMissionIds.has(a.missionId)).length
    const evaluated = accepted.length + flagged.length
    const passRate = evaluated > 0 ? Math.round((accepted.length / evaluated) * 1000) / 10 : 0
    const targetSla = 90
    const delta = evaluated > 0 ? Math.round((passRate - targetSla) * 10) / 10 : 0
    const activeModels = collectives.filter(c => Boolean(c.modelServed)).length
    const totalRuns = collectives.reduce((s, c) => s + c.totalRuns, 0)
    const avgRuns = collectives.length > 0 ? Math.round((totalRuns / collectives.length) * 10) / 10 : 0

    return {
      acceptedCount: accepted.length,
      evaluated,
      pendingReview,
      passRate,
      targetSla,
      delta,
      regressed: passRate < targetSla && evaluated > 0,
      flagged,
      activeModels,
      avgRuns
    }
  }, [missions, collectives])

  return (
    <section className='mc-eval-card' aria-label='Agent Eval Scorecard'>
      <div className='mc-map-header'>
        <div>
          <span className='aos-eyebrow'>Reliability</span>
          <h2>Mission Execution Quality</h2>
        </div>
        <span className='mc-pill' data-tone={stats.evaluated === 0 ? undefined : stats.regressed ? 'warn' : 'ok'}>
          {stats.evaluated === 0 ? 'No data' : stats.regressed ? 'Needs attention' : 'Healthy'}
        </span>
      </div>

      <div className='mc-eval-hero'>
        <div className='mc-eval-rate'>
          <strong>{stats.evaluated > 0 ? `${stats.passRate.toFixed(1)}%` : '—'}</strong>
          <span style={{ color: 'var(--mc-muted)', fontSize: '0.875rem' }}>
            {stats.evaluated > 0 ? 'acceptance rate' : 'No evaluated deliverables yet'}
          </span>
        </div>
        {stats.evaluated > 0 && (
          <span
            style={{
              fontFamily: 'var(--mc-mono)',
              fontSize: '0.875rem',
              color: stats.delta >= 0 ? 'var(--mc-ok)' : 'var(--danger)'
            }}
          >
            {stats.delta >= 0 ? `+${stats.delta}` : stats.delta} pts vs {stats.targetSla}% target SLA
          </span>
        )}
      </div>

      <div className='mc-eval-bar-wrap' role='progressbar' aria-valuenow={stats.passRate} aria-valuemin={0} aria-valuemax={100}>
        <div
          className='mc-eval-bar-fill'
          data-regressed={stats.regressed ? 'true' : undefined}
          style={{ width: `${Math.min(100, stats.passRate)}%` }}
        />
        <span className='mc-eval-baseline-tick' style={{ left: `${stats.targetSla}%` }} title='90% target SLA' />
      </div>

      <div className='mc-eval-metrics'>
        <div className='mc-eval-metric-row'>
          <span>Evaluated deliverables</span>
          <div className='mc-eval-metric-vals'>
            <strong>{stats.acceptedCount}/{stats.evaluated || 0}</strong>
          </div>
        </div>
        <div className='mc-eval-metric-row'>
          <span>Pending review</span>
          <div className='mc-eval-metric-vals'>
            <strong>{stats.pendingReview}</strong>
          </div>
        </div>
        <div className='mc-eval-metric-row'>
          <span>Active model coverage</span>
          <div className='mc-eval-metric-vals'>
            <strong>{stats.activeModels}/{collectives.length} agents</strong>
          </div>
        </div>
        <div className='mc-eval-metric-row'>
          <span>Average runs per agent</span>
          <div className='mc-eval-metric-vals'>
            <strong>{stats.avgRuns}</strong>
          </div>
        </div>
      </div>

      {stats.flagged.length > 0 && (
        <div className='mc-eval-cases'>
          <span className='aos-eyebrow'>Flagged or blocked ({stats.flagged.length})</span>
          {stats.flagged.slice(0, 4).map(item => (
            <button
              key={item.id}
              type='button'
              className='mc-eval-case-btn'
              onClick={() => onOpenMission(item.missionId)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <AlertCircle size={14} style={{ color: 'var(--danger)', flexShrink: 0 }} aria-hidden='true' />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <strong>{item.title}</strong> · {item.missionTitle}
                </span>
              </span>
              <ArrowRight size={14} aria-hidden='true' />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
