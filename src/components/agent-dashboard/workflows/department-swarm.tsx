'use client'

import { useState } from 'react'

import { ArrowDown, ArrowRight, Bot, Cog, CornerDownLeft, Sparkles, UserCheck, X } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { countRoles } from '@/lib/agent-run'

import { getDatasetTasksByDept, useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, PageHeader, RunIcon, SubNodeIcon, TaskStatusIcon } from '../ui'

export function DepartmentSwarm() {
  const dataset = useDataset()
  const theme = dataset.canvasTheme
  const { flowDepartment, openSwarm, openTaskCanvas, isApproved } = useDashboard()
  const reduceMotion = useReducedMotion()
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null)

  const activeRun = dataset.runs.find(run => run.slug === flowDepartment) ?? dataset.runs[0]
  const deptTasks = getDatasetTasksByDept(dataset, activeRun.slug)
  const deptRoleCounts = countRoles([activeRun])
  const subNodeMap = dataset.subNodesByDept[activeRun.slug] ?? {}

  const sourcePlace = activeRun.places.find(place => place.kind === 'source')
  const aiPlaces = activeRun.places.filter(place => place.kind === 'ai')
  const automationPlaces = activeRun.places.filter(place => place.kind === 'automation')
  const personPlace = activeRun.places.find(place => place.kind === 'person')
  const appPlace = activeRun.places.find(place => place.kind === 'app')
  const hasSendBack = activeRun.steps.some(step => step.status === 'rejected')

  const primaryTask = deptTasks.find(task => task.isPrimary) ?? deptTasks[0]
  const primaryApproved = primaryTask ? isApproved(primaryTask.id) : false

  const selectedPlace = selectedRoleId
    ? activeRun.places.find(place => place.id === selectedRoleId) ?? null
    : null

  const connectedFromIds = new Set(
    selectedPlace
      ? activeRun.steps.filter(step => step.to === selectedPlace.id).map(step => step.from)
      : []
  )

  const connectedToIds = new Set(
    selectedPlace
      ? activeRun.steps.filter(step => step.from === selectedPlace.id).map(step => step.to)
      : []
  )

  const roleHighlightStyle = (placeId: string) => {
    if (!selectedPlace) return undefined

    if (placeId === selectedPlace.id) {
      return {
        boxShadow: `0 0 0 2px ${theme.ink}, 0 14px 26px -18px rgba(28, 36, 48, 0.45)`
      }
    }

    if (connectedFromIds.has(placeId) || connectedToIds.has(placeId)) {
      return { boxShadow: `0 0 0 2px ${theme.olive}` }
    }

    return { opacity: 0.5 }
  }

  const toggleRole = (placeId: string) => {
    setSelectedRoleId(prev => (prev === placeId ? null : placeId))
  }

  const handleRoleKeyDown = (event: React.KeyboardEvent, placeId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggleRole(placeId)
    }
  }

  const flowLineAnimate = reduceMotion
    ? undefined
    : { x: [-8, 12], opacity: [0.2, 1, 0.2] }

  const flowLineTransition = reduceMotion
    ? undefined
    : { duration: 1.8, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' as const }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <PageHeader
        title={`${activeRun.department} Swarm`}
        description={dataset.copy.workflows.swarmDescription}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="bfs-tag">Sample data</span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[0.85rem] font-medium"
              style={{ backgroundColor: theme.accentSoft, color: theme.ink }}
            >
              <Bot className="h-4 w-4" style={{ color: theme.accentInkMuted }} aria-hidden="true" />
              {deptRoleCounts.ai} AI {deptRoleCounts.ai === 1 ? 'agent' : 'agents'}, {deptRoleCounts.automation}{' '}
              {deptRoleCounts.automation === 1 ? 'automation' : 'automations'}
            </span>
          </div>
        }
      />

      {/* Department Pill Switcher with sliding accent pill */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Department swarm switcher"
          onKeyDown={event => {
            const idx = dataset.runs.findIndex(r => r.slug === activeRun.slug)
            let nextIdx = -1

            if (event.key === 'ArrowRight') nextIdx = (idx + 1) % dataset.runs.length
            else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + dataset.runs.length) % dataset.runs.length
            else if (event.key === 'Home') nextIdx = 0
            else if (event.key === 'End') nextIdx = dataset.runs.length - 1

            if (nextIdx >= 0) {
              event.preventDefault()
              setSelectedRoleId(null)
              openSwarm(dataset.runs[nextIdx].slug)
              event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIdx]?.focus()
            }
          }}
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1 [scrollbar-width:none]"
          style={{ backgroundColor: theme.tabTrack }}
        >
          {dataset.runs.map(run => {
            const active = run.slug === activeRun.slug
            const counts = countRoles([run])

            return (
              <button
                key={run.slug}
                type="button"
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                onClick={() => {
                  setSelectedRoleId(null)
                  openSwarm(run.slug)
                }}
                className="relative inline-flex min-h-[38px] shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-[0.88rem] font-medium transition-colors"
                style={{ color: theme.ink }}
              >
                {active && (
                  <motion.span
                    layoutId={`bfs-swarm-dept-pill-${dataset.id}`}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 460, damping: 34 }
                    }
                    className="absolute inset-0 rounded-full shadow-[0_2px_8px_-4px_rgba(28,36,48,0.28)]"
                    style={{ backgroundColor: theme.accent }}
                    aria-hidden="true"
                  />
                )}
                <RunIcon name={run.icon} className="relative z-10 h-4 w-4 shrink-0" />
                <span className="relative z-10 whitespace-nowrap">{run.department}</span>
                <span
                  className="relative z-10 rounded-full px-2 py-0.5 text-[0.72rem]"
                  style={
                    active
                      ? { backgroundColor: 'rgba(28, 36, 48, 0.1)', color: theme.ink }
                      : { backgroundColor: 'rgba(255, 255, 255, 0.65)', color: theme.text }
                  }
                >
                  {counts.ai + counts.automation}
                </span>
              </button>
            )
          })}
        </div>

        <p className="text-[0.86rem]" style={{ color: theme.text }}>
          {activeRun.title}
        </p>
      </div>

      {/* Visual Agent Swarm Overview Card */}
      <section className="bfs-card min-w-0 overflow-hidden" aria-label={`${activeRun.department} agent swarm diagram`}>
        <header className="mb-3.5 flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2>How the {activeRun.department} swarm hands work off</h2>
            <p className="text-[0.9rem]" style={{ color: theme.text }}>
              AI agents read and draft. Fixed n8n automations check the math and dates. Nothing goes out until you approve it.
            </p>
          </div>
          {primaryTask && (
            <button
              type="button"
              onClick={() => openTaskCanvas(primaryTask.id, 'play')}
              className="bfs-btn shrink-0"
            >
              Open n8n canvas
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </header>

        <div
          className="relative min-w-0 rounded-[20px] border p-4 sm:p-5"
          style={{
            borderColor: theme.hair,
            backgroundColor: theme.surface,
            backgroundImage: `radial-gradient(${theme.dotSwarm} 1px, transparent 1.3px)`,
            backgroundSize: '18px 18px'
          }}
        >
          <div className="grid grid-cols-1 items-center gap-3 xl:grid-cols-[minmax(152px,0.85fr)_20px_minmax(0,2.35fr)_20px_minmax(146px,0.82fr)_20px_minmax(152px,0.85fr)]">
            {/* Stage 1: Source */}
            {sourcePlace && (
              <div
                role="button"
                tabIndex={0}
                aria-pressed={selectedPlace?.id === sourcePlace.id}
                onClick={() => toggleRole(sourcePlace.id)}
                onKeyDown={event => handleRoleKeyDown(event, sourcePlace.id)}
                className="cursor-pointer rounded-[18px] border bg-white p-3.5 shadow-[0_6px_18px_-14px_rgba(28,36,48,0.28)] transition-all"
                style={{ borderColor: theme.borderCard, ...roleHighlightStyle(sourcePlace.id) }}
              >
                <span
                  className="mb-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.72rem] font-medium"
                  style={{ backgroundColor: theme.bg, color: theme.text }}
                >
                  Trigger
                </span>
                <div className="flex items-center gap-2.5 xl:flex-col xl:items-start xl:gap-2">
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white"
                    style={{ backgroundColor: theme.ink }}
                  >
                    <RunIcon name={sourcePlace.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <b className="block text-[0.94rem] leading-tight">{sourcePlace.name}</b>
                    <span className="mt-0.5 block text-[0.8rem] leading-snug" style={{ color: theme.text }}>
                      {sourcePlace.does}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Connector 1 */}
            <FlowLink
              accent={theme.accent}
              ink={theme.ink}
              line={theme.line}
              muted={theme.textMuted}
              text={theme.text}
              reduceMotion={reduceMotion}
              animate={flowLineAnimate}
              transition={flowLineTransition}
            />

            {/* Stage 2: AI Agent Swarm + Fixed n8n Automations */}
            <div className="grid min-w-0 grid-cols-1 gap-3">
              {/* AI Agent Swarm Cluster */}
              <div
                className="min-w-0 rounded-[20px] border p-3.5"
                style={{ borderColor: theme.accentBorderStrong, backgroundColor: theme.accentFrameBg }}
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[0.8rem] font-medium" style={{ color: theme.accentInk }}>
                    <Sparkles className="h-3.5 w-3.5" style={{ color: theme.accentInkMuted }} aria-hidden="true" />
                    AI Agent Swarm ({aiPlaces.length})
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[0.7rem] font-medium"
                    style={{ backgroundColor: theme.accent, color: theme.ink }}
                  >
                    {dataset.copy.workflows.swarmModelBadge}
                  </span>
                </div>

                <div
                  className={`grid min-w-0 grid-cols-1 gap-2.5 ${
                    aiPlaces.length > 1 ? 'sm:grid-cols-2' : ''
                  }`}
                >
                  {aiPlaces.map(place => {
                    const chips = subNodeMap[place.id] ?? []

                    return (
                      <div
                        key={place.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={selectedPlace?.id === place.id}
                        onClick={() => toggleRole(place.id)}
                        onKeyDown={event => handleRoleKeyDown(event, place.id)}
                        className="min-w-0 cursor-pointer rounded-[16px] border bg-white p-3 shadow-[0_6px_14px_-12px_rgba(28,36,48,0.28)] transition-all"
                        style={{ borderColor: theme.accentBorder, ...roleHighlightStyle(place.id) }}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                            style={{ backgroundColor: theme.accent, color: theme.ink }}
                          >
                            <RunIcon name={place.icon} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <b className="block text-[0.9rem] leading-tight">{place.name}</b>
                            <span className="block text-[0.78rem] leading-snug" style={{ color: theme.text }}>
                              {place.does}
                            </span>
                          </div>
                        </div>

                        {chips.length > 0 && (
                          <div
                            className="mt-2.5 flex flex-wrap gap-1.5 border-t border-dashed pt-2"
                            style={{ borderColor: theme.accentDash }}
                          >
                            {chips.map(chip => (
                              <span
                                key={chip.id}
                                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.69rem] font-medium"
                                style={{
                                  borderColor: theme.accentChipBorder,
                                  backgroundColor: theme.accentChipBg,
                                  color: theme.accentChipInk
                                }}
                              >
                                <SubNodeIcon name={chip.icon} className="h-3 w-3 shrink-0" />
                                {chip.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Fixed n8n Automations Cluster */}
              <div
                className="min-w-0 rounded-[20px] border bg-white/90 p-3.5"
                style={{ borderColor: theme.borderCard }}
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[0.8rem] font-medium" style={{ color: theme.ink }}>
                    <Cog className="h-3.5 w-3.5" style={{ color: theme.text }} aria-hidden="true" />
                    Fixed n8n Automations ({automationPlaces.length})
                  </span>
                  {hasSendBack ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.7rem] font-medium"
                      style={{ backgroundColor: theme.badBg, color: theme.bad }}
                    >
                      <CornerDownLeft className="h-3 w-3" aria-hidden="true" />
                      Send-back loop active
                    </span>
                  ) : (
                    <span
                      className="rounded-full px-2 py-0.5 text-[0.7rem] font-medium"
                      style={{ backgroundColor: theme.bg, color: theme.text }}
                    >
                      Strict rules, no guessing
                    </span>
                  )}
                </div>

                <div
                  className={`grid min-w-0 grid-cols-1 gap-2.5 ${
                    automationPlaces.length >= 3
                      ? 'sm:grid-cols-3'
                      : automationPlaces.length === 2
                        ? 'sm:grid-cols-2'
                        : ''
                  }`}
                >
                  {automationPlaces.map(place => (
                    <div
                      key={place.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={selectedPlace?.id === place.id}
                      onClick={() => toggleRole(place.id)}
                      onKeyDown={event => handleRoleKeyDown(event, place.id)}
                      className={`flex min-w-0 cursor-pointer rounded-[14px] border p-3 transition-all ${
                        automationPlaces.length >= 3
                          ? 'items-center gap-2.5 sm:flex-col sm:items-start sm:gap-2'
                          : 'items-center gap-2.5'
                      }`}
                      style={{
                        borderColor: theme.hair,
                        backgroundColor: theme.surfaceAlt,
                        ...roleHighlightStyle(place.id)
                      }}
                    >
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                        style={{ backgroundColor: theme.surfaceSoft, color: theme.ink }}
                      >
                        <RunIcon name={place.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <b className="block text-[0.88rem] leading-tight">{place.name}</b>
                        <span className="mt-0.5 block text-[0.76rem] leading-snug" style={{ color: theme.text }}>
                          {place.does}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Connector 2 */}
            <FlowLink
              accent={theme.accent}
              ink={theme.ink}
              line={theme.line}
              muted={theme.textMuted}
              text={theme.text}
              reduceMotion={reduceMotion}
              animate={flowLineAnimate}
              transition={flowLineTransition}
            />

            {/* Stage 3: Owner Approval Gate */}
            {personPlace && (
              <div
                role="button"
                tabIndex={0}
                aria-pressed={selectedPlace?.id === personPlace.id}
                onClick={() => toggleRole(personPlace.id)}
                onKeyDown={event => handleRoleKeyDown(event, personPlace.id)}
                className="cursor-pointer rounded-[18px] border p-3.5 transition-all"
                style={{
                  borderColor: primaryApproved ? theme.goodBorder : theme.waitBorder,
                  backgroundColor: primaryApproved ? theme.goodBg : theme.waitSurface,
                  ...roleHighlightStyle(personPlace.id)
                }}
              >
                <span
                  className="mb-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.72rem] font-medium"
                  style={{
                    backgroundColor: primaryApproved ? theme.goodBg : theme.waitBg,
                    color: primaryApproved ? theme.good : theme.wait
                  }}
                >
                  <UserCheck className="h-3 w-3" aria-hidden="true" />
                  {primaryApproved ? 'Approved' : 'Approval gate'}
                </span>
                <div className="flex items-center gap-2.5 xl:flex-col xl:items-start xl:gap-2">
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full"
                    style={
                      primaryApproved
                        ? { backgroundColor: theme.good, color: '#ffffff' }
                        : { backgroundColor: theme.waitPill, color: theme.ink }
                    }
                  >
                    <RunIcon name={personPlace.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <b className="block text-[0.94rem] leading-tight">{personPlace.name}</b>
                    <span className="mt-0.5 block text-[0.8rem] leading-snug" style={{ color: theme.text }}>
                      {personPlace.does}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Connector 3 */}
            <FlowLink
              accent={theme.accent}
              ink={theme.ink}
              line={theme.line}
              muted={theme.textMuted}
              text={theme.text}
              reduceMotion={reduceMotion}
              animate={flowLineAnimate}
              transition={flowLineTransition}
            />

            {/* Stage 4: Output App */}
            {appPlace && (
              <div
                role="button"
                tabIndex={0}
                aria-pressed={selectedPlace?.id === appPlace.id}
                onClick={() => toggleRole(appPlace.id)}
                onKeyDown={event => handleRoleKeyDown(event, appPlace.id)}
                className="cursor-pointer rounded-[18px] border bg-white p-3.5 shadow-[0_6px_18px_-14px_rgba(28,36,48,0.28)] transition-all"
                style={{ borderColor: theme.borderCard, ...roleHighlightStyle(appPlace.id) }}
              >
                <span
                  className="mb-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[0.72rem] font-medium"
                  style={{ backgroundColor: theme.bg, color: theme.text }}
                >
                  Output app
                </span>
                <div className="flex items-center gap-2.5 xl:flex-col xl:items-start xl:gap-2">
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white"
                    style={{ backgroundColor: theme.ink }}
                  >
                    <RunIcon name={appPlace.icon} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <b className="block text-[0.94rem] leading-tight">{appPlace.name}</b>
                    <span className="mt-0.5 block text-[0.8rem] leading-snug" style={{ color: theme.text }}>
                      {appPlace.does}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {selectedPlace ? (
            <div
              className="mt-4 flex flex-col gap-3 rounded-[18px] border bg-white p-4 shadow-[0_10px_24px_-18px_rgba(28,36,48,0.35)] md:flex-row md:items-center md:justify-between"
              style={{ borderColor: theme.line }}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full"
                    style={{ backgroundColor: theme.accent, color: theme.ink }}
                  >
                    <RunIcon name={selectedPlace.icon} className="h-4 w-4" />
                  </span>
                  <b className="text-[0.98rem]">{selectedPlace.name}</b>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[0.72rem] font-medium"
                    style={{ backgroundColor: theme.bg, color: theme.text }}
                  >
                    {selectedPlace.kind === 'ai'
                      ? 'AI agent'
                      : selectedPlace.kind === 'automation'
                        ? 'Fixed n8n automation'
                        : selectedPlace.kind === 'person'
                          ? dataset.copy.workflows.ownerActorLabel ?? `${dataset.ownerLabel} approval`
                          : selectedPlace.kind === 'app'
                            ? 'Output app'
                            : 'Trigger'}
                  </span>
                </div>
                <p className="mt-1.5 text-[0.88rem]" style={{ color: theme.text }}>
                  {selectedPlace.does}.
                </p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8rem]" style={{ color: theme.text }}>
                  <span>
                    <strong className="font-medium" style={{ color: theme.ink }}>Gets work from:</strong>{' '}
                    {connectedFromIds.size > 0
                      ? activeRun.places
                          .filter(place => connectedFromIds.has(place.id))
                          .map(place => place.name)
                          .join(', ')
                      : 'Start of workflow'}
                  </span>
                  <span>
                    <strong className="font-medium" style={{ color: theme.ink }}>Hands on to:</strong>{' '}
                    {connectedToIds.size > 0
                      ? activeRun.places
                          .filter(place => connectedToIds.has(place.id))
                          .map(place => place.name)
                          .join(', ')
                      : 'End of workflow'}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {primaryTask && (
                  <button
                    type="button"
                    onClick={() => openTaskCanvas(primaryTask.id, 'play')}
                    className="bfs-sm text-white shadow-none"
                    style={{ backgroundColor: theme.ink }}
                  >
                    Open in n8n canvas
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedRoleId(null)}
                  className="bfs-sm"
                  aria-label="Clear selected role"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-center text-[0.78rem]" style={{ color: theme.text }}>
              Click any role card above to highlight its connected hand-offs.
            </p>
          )}
        </div>
      </section>

      {/* Department Tasks List */}
      <section className="min-w-0" aria-label={`${activeRun.department} tasks`}>
        <div className="mb-2.5 flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h2>{activeRun.department} tasks</h2>
            <p className="text-[0.88rem]" style={{ color: theme.text }}>
              Click any task to open Level 2: its step-by-step n8n canvas with live checks and replay controls.
            </p>
          </div>
          <span className="text-[0.82rem]" style={{ color: theme.text }}>{deptTasks.length} sample tasks</span>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3.5 md:grid-cols-2">
          {deptTasks.map(task => {
            const approved = isApproved(task.id)
            const effectiveStatus = approved ? 'done' : task.status

            const badgeText = approved
              ? task.deptSlug === dataset.copy.workflows.bookedStatusDeptSlug
                ? dataset.copy.workflows.bookedStatusLabel
                : 'Done'
              : task.status === 'waiting'
                ? 'Needs you'
                : task.status === 'working'
                  ? 'Working'
                  : 'Done'

            const badgeTone =
              effectiveStatus === 'waiting'
                ? 'w'
                : effectiveStatus === 'working'
                  ? 'k'
                  : 'g'

            return (
              <div
                key={task.id}
                role="button"
                tabIndex={0}
                onClick={() => openTaskCanvas(task.id, 'play')}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    openTaskCanvas(task.id, 'play')
                  }
                }}
                className="bfs-card group flex min-w-0 cursor-pointer flex-col gap-3 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_32px_-22px_rgba(28,36,48,0.42)] focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-[1.02rem] leading-snug">{task.title}</b>
                      {task.isPrimary && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[0.7rem] font-medium"
                          style={{ backgroundColor: theme.accentSoft, color: theme.accentInk }}
                        >
                          Recorded flow
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[0.86rem]" style={{ color: theme.text }}>
                      {dataset.copy.workflows.canvasCustomerLabel}:{' '}
                      <span className="font-medium" style={{ color: theme.ink }}>{task.customer}</span>
                    </p>
                  </div>

                  <BadgePill tone={badgeTone} className="inline-flex items-center gap-1.5">
                    <TaskStatusIcon status={effectiveStatus} />
                    {badgeText}
                  </BadgePill>
                </div>

                <p className="text-[0.9rem] leading-relaxed" style={{ color: theme.text }}>{task.summary}</p>

                <div
                  className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3"
                  style={{ borderColor: theme.hair }}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[0.8rem]" style={{ color: theme.text }}>
                    <span
                      className="rounded-full px-2.5 py-1 font-medium"
                      style={{ backgroundColor: theme.bg, color: theme.ink }}
                    >
                      {task.run.steps.length} steps
                    </span>
                    <span>{task.startedLabel}</span>
                    {task.notes && (
                      <span className="hidden sm:inline">· {task.notes.replace(/\.$/, '')}</span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={event => {
                      event.stopPropagation()
                      openTaskCanvas(task.id, 'play')
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-[0.84rem] font-medium text-white transition-opacity group-hover:opacity-90"
                    style={{ backgroundColor: theme.ink }}
                  >
                    Open n8n canvas
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </section>

      {/* Honest 5-Department Summary Note */}
      <section
        className="bfs-card flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
        style={{ backgroundColor: theme.surfaceAlt }}
      >
        <div className="min-w-0">
          <h2 className="text-[0.98rem]">{dataset.copy.workflows.swarmFooterTitle}</h2>
          <p className="mt-1 max-w-3xl text-[0.88rem]" style={{ color: theme.text }}>
            {dataset.copy.workflows.swarmFooterBody}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap gap-1.5">
          {dataset.runs.map(run => {
            const active = run.slug === activeRun.slug
            const counts = countRoles([run])

            return (
              <button
                key={run.slug}
                type="button"
                onClick={() => {
                  setSelectedRoleId(null)
                  openSwarm(run.slug)
                }}
                className="rounded-full border px-3 py-1 text-[0.78rem] font-medium transition-colors"
                style={
                  active
                    ? { borderColor: theme.ink, backgroundColor: theme.accent, color: theme.ink }
                    : { borderColor: theme.borderCard, backgroundColor: '#ffffff', color: theme.text }
                }
              >
                {run.department} ({counts.ai + counts.automation})
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function FlowLink({
  accent,
  ink,
  line,
  muted,
  text,
  reduceMotion,
  animate,
  transition
}: {
  accent: string
  ink: string
  line: string
  muted: string
  text: string
  reduceMotion: boolean | null
  animate?: { x: number[]; opacity: number[] }
  transition?: { duration: number; repeat: number; ease: 'easeInOut' }
}) {
  return (
    <>
      {/* Desktop horizontal connector */}
      <div className="relative hidden h-6 items-center justify-center xl:flex" aria-hidden="true">
        <div className="h-[2px] w-full rounded-full" style={{ backgroundColor: line }} />
        {!reduceMotion && animate && transition && (
          <motion.span
            className="absolute h-2.5 w-2.5 rounded-full border-2"
            style={{ borderColor: ink, backgroundColor: accent }}
            animate={animate}
            transition={transition}
          />
        )}
        <ArrowRight className="absolute -right-1 h-3.5 w-3.5" style={{ color: text }} />
      </div>

      {/* Mobile & tablet vertical connector */}
      <div className="flex justify-center py-0.5 xl:hidden" aria-hidden="true">
        <ArrowDown className="h-4 w-4" style={{ color: muted }} />
      </div>
    </>
  )
}
