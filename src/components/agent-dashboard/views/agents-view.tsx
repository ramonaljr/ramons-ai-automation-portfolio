'use client'

import { useMemo, useState } from 'react'

import { CircleCheck, Layers, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { gradeForDatasetScore, sumValues, useDataset } from '../dataset-context'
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
  Sparkline
} from '../ui'

export function AgentsView() {
  const reducedMotion = Boolean(useReducedMotion())
  const dataset = useDataset()
  const { openSwarm, emergencyPaused } = useDashboard()
  const [deptFilter, setDeptFilter] = useState<string>('all')
  const [query, setQuery] = useState<string>('')
  const [overviewOpen, setOverviewOpen] = useState(false)

  const tabs = useMemo(() => {
    return [
      { id: 'all', label: `All ${dataset.aiAgents.length}` },
      ...dataset.runs.map(run => ({
        id: run.slug,
        label: `${run.department} ${dataset.aiAgents.filter(agent => agent.deptSlug === run.slug).length}`
      }))
    ]
  }, [dataset.aiAgents, dataset.runs])

  const filteredAgents = useMemo(() => {
    const q = query.trim().toLowerCase()

    return dataset.aiAgents.filter(agent => {
      if (deptFilter !== 'all' && agent.deptSlug !== deptFilter) return false
      if (!q) return true

      return `${agent.name} ${agent.does} ${agent.deptName}`.toLowerCase().includes(q)
    })
  }, [dataset.aiAgents, deptFilter, query])

  const aiWeeklyTotal = useMemo(() => sumValues(dataset.aiAgents.map(agent => agent.weeklyWork)), [dataset.aiAgents])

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
        description={dataset.copy.agents.description}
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
          layoutId={`agents-filter-pill-${dataset.id}`}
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
              {dataset.aiAgents.length}
              <small>/{dataset.builtRolesCount} roles</small>
            </>
          }
          detail={`${dataset.roleCounts.automation} automations run fixed rules`}
          visual={
            <Ring
              value={Math.round((dataset.aiAgents.length / Math.max(dataset.builtRolesCount, 1)) * 100)}
              label="of roles are AI agents"
              color={dataset.canvasTheme.olive}
              size={58}
              showPercent
            />
          }
        />
        <KpiCard
          title="Roles across departments"
          value={
            <>
              {dataset.builtRolesCount}
              <small>/{dataset.plannedTotalRoles}</small>
            </>
          }
          detail={dataset.copy.agents.builtKpiDetail}
          visual={<Sparkline values={dataset.copy.agents.builtSparkline} />}
        />
        <KpiCard
          title="Hand-offs this week"
          value={aiWeeklyTotal}
          detail={`${dataset.weekTotal} total with automations`}
          visual={<Sparkline values={dataset.perDay} />}
        />
      </div>

      <div className="bfs-cards bfs-two2">
        {filteredAgents.length > 0 ? (
          filteredAgents.map(agent => {
            const grade = gradeForDatasetScore(dataset, agent.score)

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
                  <BadgePill tone={emergencyPaused ? 'w' : grade.tone}>
                    {emergencyPaused ? 'Paused' : grade.label}
                  </BadgePill>
                </span>
                <span className="bfs-agb">
                  <span>
                    <Layers aria-hidden="true" />
                    {agent.weeklyWork} this week
                  </span>
                  <span>
                    <CircleCheck aria-hidden="true" />
                    {emergencyPaused ? 'Emergency Pause' : 'Sample ready'}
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
        title={dataset.copy.agents.modalTitle}
        description={dataset.copy.agents.modalDesc}
        footer={
          <button type="button" className="bfs-btn" onClick={() => setOverviewOpen(false)}>
            Got it
          </button>
        }
      >
        <div className="grid gap-2.5">
          {dataset.runs.map(run => {
            const deptRoles = dataset.roles.filter(role => role.deptSlug === run.slug)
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
          {dataset.copy.agents.modalFooterNote}
        </p>
      </Modal>
    </motion.div>
  )
}
