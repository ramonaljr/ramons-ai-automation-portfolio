'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { ArrowRight, Brain, ChevronDown, Play, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { gradeForDatasetScore, sumValues, useDataset } from '../dataset-context'
import { useDashboard } from '../store'
import { BadgePill, FaceAvatar, KpiCard, Modal, PageHeader, Ring } from '../ui'

const CHART_W = 700
const CHART_H = 210

function buildCurvePath(values: number[], chartMax: number) {
  const denom = Math.max(values.length - 1, 1)
  const pts = values.map((val, idx) => [(idx * CHART_W) / denom, 192 - (val / chartMax) * 168] as const)
  let path = `M${pts[0][0]},${pts[0][1]}`

  for (let i = 0; i < pts.length - 1; i += 1) {
    const midX = (pts[i][0] + pts[i + 1][0]) / 2

    path += `C${midX},${pts[i][1]} ${midX},${pts[i + 1][1]} ${pts[i + 1][0]},${pts[i + 1][1]}`
  }

  return path
}

export function HomeView() {
  const reducedMotion = Boolean(useReducedMotion())
  const dataset = useDataset()
  const theme = dataset.canvasTheme
  const chartMax = Math.ceil(Math.max(...dataset.perDay, 10) * 1.12)

  const {
    chatThreads,
    pendingApprovalCount,
    pendingProposedCount,
    emergencyPaused,
    goView,
    openChat,
    openSwarm,
    openTaskCanvas,
    isApproved,
    submitNewRequest
  } = useDashboard()

  const [selectedDept, setSelectedDept] = useState<string>('all')
  const [activeDay, setActiveDay] = useState<number>(dataset.days.length - 1)
  const [requestOpen, setRequestOpen] = useState(false)
  const [reqCustomer, setReqCustomer] = useState('')
  const [reqDept, setReqDept] = useState(dataset.defaultDeptSlug)
  const [reqMessage, setReqMessage] = useState('')

  const targetSeries = useMemo(() => {
    if (selectedDept === 'all') return dataset.perDay

    return dataset.weekByDept[selectedDept] ?? dataset.perDay
  }, [dataset.perDay, dataset.weekByDept, selectedDept])

  const [displaySeries, setDisplaySeries] = useState<number[]>(() =>
    reducedMotion ? targetSeries : dataset.days.map(() => 0)
  )

  const displayRef = useRef<number[]>(displaySeries)

  useEffect(() => {
    displayRef.current = displaySeries
  }, [displaySeries])

  useEffect(() => {
    if (reducedMotion) return

    const start = [...displayRef.current]
    const startedAt = performance.now()
    const duration = 680
    let frame = 0

    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - startedAt) / duration))
      const eased = 1 - (1 - k) ** 3

      setDisplaySeries(start.map((val, idx) => val + ((targetSeries[idx] ?? 0) - val) * eased))

      if (k < 1) {
        frame = window.requestAnimationFrame(step)
      }
    }

    frame = window.requestAnimationFrame(step)

    return () => window.cancelAnimationFrame(frame)
  }, [targetSeries, reducedMotion])

  const renderedSeries = reducedMotion ? targetSeries : displaySeries

  const [feedItems, setFeedItems] = useState(() => dataset.activityFeed.slice(0, 5))
  const feedIndexRef = useRef(5)

  useEffect(() => {
    if (reducedMotion || dataset.activityFeed.length === 0) return

    const timer = window.setInterval(() => {
      const next = dataset.activityFeed[feedIndexRef.current % dataset.activityFeed.length]

      feedIndexRef.current += 1
      setFeedItems(prev => [next, ...prev.slice(0, 4)])
    }, 3400)

    return () => window.clearInterval(timer)
  }, [dataset.activityFeed, reducedMotion])

  const approvedPrimaryCount = useMemo(() => {
    return dataset.approvalTaskIds.filter(id => isApproved(id)).length
  }, [dataset.approvalTaskIds, isApproved])

  const curvePath = useMemo(() => buildCurvePath(renderedSeries, chartMax), [chartMax, renderedSeries])
  const areaPath = `${curvePath}L${CHART_W},${CHART_H}L0,${CHART_H}Z`
  const chartTotal = Math.round(sumValues(renderedSeries))
  const activeValue = Math.round(renderedSeries[activeDay] ?? 0)
  const dayDenom = Math.max(dataset.days.length - 1, 1)
  const knobLeftPct = (activeDay / dayDenom) * 100
  const knobTopPct = ((192 - ((renderedSeries[activeDay] ?? 0) / chartMax) * 168) / CHART_H) * 100

  const tipTransform =
    activeDay === 0
      ? 'translate(0, calc(-100% - 16px))'
      : activeDay === dataset.days.length - 1
        ? 'translate(-100%, calc(-100% - 16px))'
        : 'translate(-50%, calc(-100% - 16px))'

  const maxDayTotal = Math.max(...dataset.perDay, 1)
  const lastIdx = dataset.perDay.length - 1
  const todayDelta = (dataset.perDay[lastIdx] ?? 0) - (dataset.perDay[Math.max(0, lastIdx - 1)] ?? 0)

  const enterProps = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 16 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.45, ease: [0.2, 0.8, 0.2, 1] as const }
      }

  const handlePlotMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientX - rect.left) / Math.max(rect.width, 1)
    const idx = Math.max(0, Math.min(dataset.days.length - 1, Math.round(ratio * dayDenom)))

    if (idx !== activeDay) {
      setActiveDay(idx)
    }
  }

  const handleRequestSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const customer = reqCustomer.trim()
    const message = reqMessage.trim()

    if (!customer || !message) return

    submitNewRequest({ customer, deptSlug: reqDept, message })
    setReqCustomer('')
    setReqDept(dataset.defaultDeptSlug)
    setReqMessage('')
    setRequestOpen(false)
  }

  const dotPatternId = `bfs-home-dots-${dataset.id}`
  const fadeGradientId = `bfs-home-fade-${dataset.id}`

  return (
    <motion.div className="bfs-view" {...enterProps}>
      <PageHeader
        title="Welcome back"
        description={dataset.copy.home.description}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button
              type="button"
              className="bfs-btn bfs-btn-ghost"
              onClick={() => goView('brain')}
            >
              <Brain aria-hidden="true" />
              Brain &amp; Ask AI
              {pendingProposedCount > 0 && (
                <span
                  className="ml-0.5 inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[0.72rem] font-semibold tabular-nums"
                  style={{ background: 'var(--bfs-coral)', color: 'var(--bfs-ink)' }}
                  aria-label={`${pendingProposedCount} proposed memories waiting review`}
                >
                  {pendingProposedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className="bfs-btn bfs-btn-ghost"
              onClick={() => setRequestOpen(true)}
            >
              <Plus aria-hidden="true" />
              New request
            </button>
            <button
              type="button"
              className="bfs-btn max-w-full whitespace-normal text-center sm:whitespace-nowrap"
              onClick={() => openTaskCanvas(dataset.heroTaskId, 'play')}
            >
              <Play aria-hidden="true" />
              {dataset.copy.home.watchCtaLabel}
            </button>
          </div>
        }
      />

      <div className="bfs-dash">
        <div className="bfs-left">
          <div className="bfs-kpis">
            <KpiCard
              title="Roles built"
              value={
                <>
                  {dataset.builtRolesCount}
                  <small>/{dataset.plannedTotalRoles}</small>
                </>
              }
              detail={
                <>
                  <em>{dataset.roleCounts.ai} AI</em> {dataset.roleCounts.automation} automations
                </>
              }
              visual={
                <Ring
                  value={Math.round((dataset.builtRolesCount / Math.max(dataset.plannedTotalRoles, 1)) * 100)}
                  label="of planned roles built"
                  color={theme.olive}
                  size={58}
                  showPercent
                />
              }
            />
            <KpiCard
              title="Hand-offs today"
              value={dataset.perDay[lastIdx] ?? 0}
              detail={
                <>
                  <em>{todayDelta >= 0 ? `+${todayDelta}` : todayDelta}</em> {dataset.copy.home.todayRightFirstTimeLabel}
                </>
              }
              visual={
                <Ring
                  value={dataset.copy.home.rightFirstTimePct}
                  label="right first time"
                  color={theme.ink}
                  size={58}
                  showPercent
                />
              }
            />
            <KpiCard
              title={dataset.copy.home.approvedKpiTitle}
              value={
                <>
                  {approvedPrimaryCount}
                  <small>/{dataset.approvalTaskIds.length}</small>
                </>
              }
              detail={
                <>
                  <em>{pendingApprovalCount === 0 ? 'All done' : `${pendingApprovalCount} waiting`}</em> {dataset.copy.home.approvedKpiSub}
                </>
              }
              visual={
                <Ring
                  value={Math.round((approvedPrimaryCount / Math.max(dataset.approvalTaskIds.length, 1)) * 100)}
                  label="approved"
                  color={theme.badBorder}
                  size={58}
                  showPercent
                />
              }
            />
          </div>

          <section className="bfs-card bfs-use">
            <header>
              <div>
                <h2>Work this week</h2>
                <p>
                  <b>{chartTotal}</b> hand-offs between roles
                </p>
              </div>
              <label className="bfs-sel">
                <span className="bfs-sr">Department</span>
                <select value={selectedDept} onChange={event => setSelectedDept(event.target.value)}>
                  <option value="all">All departments</option>
                  {dataset.runs.map(run => (
                    <option key={run.slug} value={run.slug}>
                      {run.department}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </label>
            </header>

            <div className="bfs-plot" onPointerMove={handlePlotMove}>
              <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} preserveAspectRatio="none" aria-hidden="true">
                <defs>
                  <pattern id={dotPatternId} width="7" height="7" patternUnits="userSpaceOnUse">
                    <circle cx="1.5" cy="1.5" r="1" fill={theme.ink} opacity={theme.chartDotOpacity} />
                  </pattern>
                  <linearGradient id={fadeGradientId} x2="0" y2="1">
                    <stop stopColor={theme.accent} stopOpacity="0.75" />
                    <stop offset="1" stopColor={theme.accent} stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path fill={`url(#${fadeGradientId})`} d={areaPath} />
                <path fill={`url(#${dotPatternId})`} d={areaPath} />
                <path className="bfs-line-path" d={curvePath} />
              </svg>
              <i
                className="bfs-knob"
                style={{ left: `${knobLeftPct}%`, top: `${knobTopPct}%` }}
                aria-hidden="true"
              />
              <output
                className="bfs-tip"
                style={{ left: `${knobLeftPct}%`, top: `${knobTopPct}%`, transform: tipTransform }}
              >
                <small>{dataset.days[activeDay]}</small>
                {activeValue}
              </output>
            </div>

            <div className="bfs-days" role="group" aria-label="Select day">
              {dataset.days.map((day, idx) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={idx === activeDay}
                  onClick={() => setActiveDay(idx)}
                >
                  {day}
                </button>
              ))}
            </div>
          </section>

          <div className="bfs-two">
            <section className="bfs-card min-w-0">
              <header>
                <h2>Recent conversations</h2>
                <button type="button" className="bfs-lnk" onClick={() => goView('chat')}>
                  View all <ArrowRight aria-hidden="true" />
                </button>
              </header>
              <div>
                {chatThreads.map(thread => {
                  const approved = thread.linkedApprovalId ? isApproved(thread.linkedApprovalId) : false
                  const label = approved ? 'Approved' : thread.statusLabel
                  const tone = approved ? 'g' : thread.statusTone

                  return (
                    <button
                      key={thread.id}
                      type="button"
                      className="bfs-row"
                      onClick={() => openChat(thread.id)}
                    >
                      <FaceAvatar name={thread.customer} color={thread.avatarColor} />
                      <span className="bfs-mid">
                        <b>{thread.customer}</b>
                        <span>{thread.preview}</span>
                      </span>
                      <span className="bfs-end">
                        <small>{thread.time}</small>
                        <BadgePill tone={tone}>{label}</BadgePill>
                      </span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className="bfs-card min-w-0">
              <header>
                <h2>Activity</h2>
                <button type="button" className="bfs-lnk" onClick={() => goView('audit')}>
                  View all <ArrowRight aria-hidden="true" />
                </button>
              </header>
              <ul className="bfs-acts2">
                {feedItems.map(item => (
                  <li key={`${item.id}-${item.title}`}>
                    <motion.div
                      layout={!reducedMotion}
                      initial={reducedMotion ? false : { opacity: 0.4, x: -16 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
                      style={{
                        width: `${item.width}%`,
                        background: dataset.darkDeptSlugs.includes(item.deptSlug)
                          ? theme.tabTrack
                          : dataset.deptHues[item.deptSlug] ?? theme.accent
                      }}
                    >
                      <b>{item.title}</b>
                      <span>{item.deptName}</span>
                    </motion.div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>

        <div className="bfs-right">
          <section className="bfs-card min-w-0">
            <header>
              <div>
                <h2>Top roles</h2>
                <p>Work that passed first time</p>
              </div>
            </header>
            <div>
              {dataset.topRoles.map(role => {
                const grade = gradeForDatasetScore(dataset, role.score)

                return (
                  <button
                    key={role.id}
                    type="button"
                    className="bfs-row"
                    onClick={() => openSwarm(role.deptSlug)}
                  >
                    <Ring value={role.score} label="right first time" color={grade.color} />
                    <span className="bfs-mid">
                      <b>{role.name}</b>
                      <span>
                        {role.kind === 'ai' ? 'AI agent' : 'Automation'}, {role.deptName}
                      </span>
                    </span>
                    <BadgePill tone={grade.tone}>{grade.label}</BadgePill>
                  </button>
                )
              })}
            </div>
            <button type="button" className="bfs-lnk bfs-lnk-all" onClick={() => goView('agents')}>
              See all agents <ArrowRight aria-hidden="true" />
            </button>
          </section>

          <section className="bfs-card bfs-load min-w-0">
            <h2>Department load</h2>
            <p>Hand-offs per day</p>
            <div className="bfs-cols">
              {dataset.days.map((day, idx) => (
                <div key={day} title={`${day}: ${dataset.perDay[idx]}`}>
                  <span>
                    {dataset.runs.map(run => {
                      const val = dataset.weekByDept[run.slug]?.[idx] ?? 0

                      if (!val) return null

                      return (
                        <i
                          key={run.slug}
                          style={{
                            flex: val,
                            background: dataset.deptHues[run.slug] ?? theme.olive
                          }}
                        />
                      )
                    })}
                    <u style={{ flex: Math.max(0, maxDayTotal - (dataset.perDay[idx] ?? 0)) }} />
                  </span>
                  <small>{day}</small>
                </div>
              ))}
            </div>
            <ul className="bfs-leg">
              {dataset.runs.map(run => (
                <li key={run.slug}>
                  <i style={{ background: dataset.deptHues[run.slug] ?? theme.olive }} aria-hidden="true" />
                  {run.department}
                  <b>{sumValues(dataset.weekByDept[run.slug] ?? [])}</b>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-[var(--bfs-text)]">
              {dataset.copy.home.loadFooter}
            </p>
            <button
              type="button"
              className="bfs-btn bfs-btn-wide"
              onClick={() => goView('kanban')}
            >
              {pendingApprovalCount > 0
                ? `Review ${pendingApprovalCount} approval${pendingApprovalCount === 1 ? '' : 's'}`
                : 'All approvals given'}
            </button>
          </section>
        </div>
      </div>

      <Modal
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title={dataset.copy.home.requestModalTitle}
        description={dataset.copy.home.requestModalDesc}
        footer={
          <>
            <button type="button" className="bfs-btn bfs-btn-ghost" onClick={() => setRequestOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="bfs-new-request-form" className="bfs-btn">
              {emergencyPaused ? 'Queue request (paused)' : 'Add sample request'}
            </button>
          </>
        }
      >
        <form id="bfs-new-request-form" className="bfs-modal-form" onSubmit={handleRequestSubmit}>
          <label className="bfs-fld">
            <span>{dataset.copy.home.requestNameLabel}</span>
            <input
              type="text"
              required
              value={reqCustomer}
              onChange={event => setReqCustomer(event.target.value)}
              placeholder={dataset.copy.home.requestNamePlaceholder}
            />
          </label>
          <label className="bfs-fld">
            <span>Department</span>
            <select value={reqDept} onChange={event => setReqDept(event.target.value)}>
              {dataset.runs.map(run => (
                <option key={run.slug} value={run.slug}>
                  {run.department}
                </option>
              ))}
            </select>
          </label>
          <label className="bfs-fld">
            <span>Message</span>
            <textarea
              className="bfs-textarea"
              required
              rows={3}
              value={reqMessage}
              onChange={event => setReqMessage(event.target.value)}
              placeholder={dataset.copy.home.requestMessagePlaceholder}
            />
          </label>
        </form>
      </Modal>
    </motion.div>
  )
}
