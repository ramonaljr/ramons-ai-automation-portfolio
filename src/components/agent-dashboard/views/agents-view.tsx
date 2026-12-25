'use client'

import { useMemo, useState } from 'react'

import { CircleCheck, Layers, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import {
  AI_AGENTS,
  BUILT_ROLES_COUNT,
  PER_DAY,
  PLANNED_AI_AGENTS,
  PLANNED_AUTOMATIONS,
  PLANNED_TOTAL_ROLES,
  STAGE1_RUNS,
  UPCOMING_AGENTS_LIST,
  WEEK_TOTAL,
  sum
} from '../data'
import { useDashboard } from '../store'
import {
  BadgePill,
  EmptyNotice,
  KpiCard,
  Modal,
  PageHeader,
  PillTabs,
  Ring,
  SearchField,
  Sparkline,
  gradeForScore
} from '../ui'

export function AgentsView() {
  const reducedMotion = Boolean(useReducedMotion())
  const { openSwarm } = useDashboard()
  const [deptFilter, setDeptFilter] = useState<string>('all')
  const [query, setQuery] = useState<string>('')
  const [upcomingOpen, setUpcomingOpen] = useState(false)

  const tabs = useMemo(() => {
    return [
      { id: 'all', label: `All ${AI_AGENTS.length}` },
      ...STAGE1_RUNS.map(run => ({
        id: run.slug,
        label: `${run.department} ${AI_AGENTS.filter(agent => agent.deptSlug === run.slug).length}`
      }))
    ]
  }, [])

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase()

    return AI_AGENTS.filter(agent => {
      if (deptFilter !== 'all' && agent.deptSlug !== deptFilter) return false
      if (!q) return true

      return `${agent.name} ${agent.does} ${agent.deptName}`.toLowerCase().includes(q)
    })
  }, [deptFilter, query])

  const aiWeeklyTotal = useMemo(() => sum(AI_AGENTS.map(agent => agent.weeklyWork)), [])

  const enterProps = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.4, ease: [0.2, 0.8, 0.2, 1] as const }
      }

  return (
    <motion.div {...enterProps}>
      <PageHeader
        title="AI Agents"
        description={`Five built Stage 1 agents that read, write, and check. Full target across all 5 departments is ${PLANNED_AI_AGENTS} AI agents and ${PLANNED_AUTOMATIONS} automations (${PLANNED_TOTAL_ROLES} roles).`}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button
              type="button"
              className="bfs-btn"
              onClick={() => setUpcomingOpen(true)}
            >
              <Plus aria-hidden="true" />
              New agent
            </button>
          </div>
        }
      />

      <div className="bfs-tools">
        <PillTabs
          options={tabs}
          value={deptFilter}
          onChange={setDeptFilter}
          layoutId="agents-filter-pill"
          ariaLabel="Filter agents by department"
        />
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search agents"
          ariaLabel="Search agents"
        />
      </div>

      <div className="bfs-kpis">
        <KpiCard
          title="AI agents"
          value={
            <>
              {AI_AGENTS.length}
              <small>/{BUILT_ROLES_COUNT} built roles</small>
            </>
          }
          detail="4 automations also built in Stage 1"
          visual={
            <Ring
              value={Math.round((AI_AGENTS.length / Math.max(BUILT_ROLES_COUNT, 1)) * 100)}
              label="of built roles are AI agents"
              color="#93a955"
              size={58}
              showPercent
            />
          }
        />
        <KpiCard
          title="Full company target"
          value={
            <>
              {BUILT_ROLES_COUNT}
              <small>/{PLANNED_TOTAL_ROLES}</small>
            </>
          }
          detail={`${PLANNED_AI_AGENTS} AI agents and ${PLANNED_AUTOMATIONS} automations planned`}
          visual={<Sparkline values={[2, 3, 4, 6, 7, 8, 9]} />}
        />
        <KpiCard
          title="Hand-offs this week"
          value={aiWeeklyTotal}
          detail={`${WEEK_TOTAL} total with automations`}
          visual={<Sparkline values={PER_DAY} />}
        />
      </div>

      <div className="bfs-cards bfs-two2">
        {filteredAgents.length > 0 ? (
          filteredAgents.map(agent => {
            const grade = gradeForScore(agent.score)

            return (
              <motion.button
                key={agent.id}
                type="button"
                layout={!reducedMotion}
                className="bfs-card bfs-ag"
                onClick={() => openSwarm(agent.deptSlug)}
              >
                <span className="bfs-agt">
                  <Ring value={agent.score} label="right first time" color={grade.color} size={50} />
                  <span className="bfs-mid">
                    <b>{agent.name}</b>
                    <span>{agent.does}</span>
                  </span>
                  <BadgePill tone={grade.tone}>{grade.label}</BadgePill>
                </span>
                <span className="bfs-agb">
                  <span>
                    <Layers aria-hidden="true" />
                    {agent.weeklyWork} this week
                  </span>
                  <span>
                    <CircleCheck aria-hidden="true" />
                    Sample ready
                  </span>
                  <BadgePill tone="n">{agent.deptName}</BadgePill>
                </span>
              </motion.button>
            )
          })
        ) : (
          <EmptyNotice text="Nothing matches that search." />
        )}
      </div>

      <Modal
        open={upcomingOpen}
        onClose={() => setUpcomingOpen(false)}
        title="Upcoming Stage 2 agents"
        description="Stage 1 includes 9 built roles (5 AI agents and 4 automations) across Sales and Operations. Five more AI agents are planned next to reach 20 total roles (10 AI agents and 10 automations)."
        footer={
          <button type="button" className="bfs-btn" onClick={() => setUpcomingOpen(false)}>
            Got it
          </button>
        }
      >
        <div className="grid gap-2.5">
          {UPCOMING_AGENTS_LIST.map(agent => (
            <div
              key={agent.name}
              className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <b className="text-[var(--bfs-ink)]">{agent.name}</b>
                <BadgePill tone="n">{agent.deptName}</BadgePill>
              </div>
              <p className="mt-1 text-sm text-[var(--bfs-text)]">{agent.does}</p>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-[var(--bfs-text)]">
          Sample roadmap only. Future Stage 2 agents are added and tested in Hermes before joining the dashboard.
        </p>
      </Modal>
    </motion.div>
  )
}
