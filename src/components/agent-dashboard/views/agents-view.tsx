'use client'

import { useMemo, useState } from 'react'

import { CircleCheck, Layers, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import {
  AI_AGENTS,
  BUILT_ROLES_COUNT,
  PER_DAY,
  PLANNED_TOTAL_ROLES,
  ROLE_COUNTS,
  ROLES,
  STAGE1_RUNS,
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
  const [overviewOpen, setOverviewOpen] = useState(false)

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
    <motion.div className="bfs-view" {...enterProps}>
      <PageHeader
        title="AI Agents"
        description={`${AI_AGENTS.length} sample agents that read, write, and check across all ${STAGE1_RUNS.length} Brightfold Solar departments (plus ${ROLE_COUNTS.automation} automations for ${BUILT_ROLES_COUNT} total roles).`}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button
              type="button"
              className="bfs-btn"
              onClick={() => setOverviewOpen(true)}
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
              <small>/{BUILT_ROLES_COUNT} roles</small>
            </>
          }
          detail={`${ROLE_COUNTS.automation} automations run fixed rules`}
          visual={
            <Ring
              value={Math.round((AI_AGENTS.length / Math.max(BUILT_ROLES_COUNT, 1)) * 100)}
              label="of roles are AI agents"
              color="#93a955"
              size={58}
              showPercent
            />
          }
        />
        <KpiCard
          title="Roles across departments"
          value={
            <>
              {BUILT_ROLES_COUNT}
              <small>/{PLANNED_TOTAL_ROLES}</small>
            </>
          }
          detail={`All ${STAGE1_RUNS.length} solar departments covered`}
          visual={<Sparkline values={[4, 9, 13, 16, 18, 20, 20]} />}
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
        open={overviewOpen}
        onClose={() => setOverviewOpen(false)}
        title="How Brightfold Solar adds an agent"
        description={`All ${BUILT_ROLES_COUNT} sample roles (${ROLE_COUNTS.ai} AI agents and ${ROLE_COUNTS.automation} automations) across the ${STAGE1_RUNS.length} solar departments are shown here.`}
        footer={
          <button type="button" className="bfs-btn" onClick={() => setOverviewOpen(false)}>
            Got it
          </button>
        }
      >
        <div className="grid gap-2.5">
          {STAGE1_RUNS.map(run => {
            const deptRoles = ROLES.filter(role => role.deptSlug === run.slug)
            const aiCount = deptRoles.filter(role => role.kind === 'ai').length
            const autoCount = deptRoles.filter(role => role.kind === 'automation').length

            return (
              <div
                key={run.slug}
                className="rounded-2xl border border-[var(--bfs-hair)] bg-[var(--bfs-bg)] p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <b className="text-[var(--bfs-ink)]">{run.department}</b>
                  <BadgePill tone="n">
                    {aiCount} AI, {autoCount} auto
                  </BadgePill>
                </div>
                <p className="mt-1 text-sm text-[var(--bfs-text)]">{run.title}</p>
              </div>
            )
          })}
        </div>
        <p className="mt-3 text-xs text-[var(--bfs-text)]">
          Sample overview only. Additional specialist solar agents are defined and tested in Hermes with strict tool-free guardrails before joining a workflow.
        </p>
      </Modal>
    </motion.div>
  )
}
