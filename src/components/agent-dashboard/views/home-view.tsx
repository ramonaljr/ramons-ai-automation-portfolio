'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

import { ArrowRight, ChevronDown, Play, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import {
  ACTIVITY_FEED,
  APPROVAL_TASK_IDS,
  BUILT_ROLES_COUNT,
  DAYS,
  DEPT_HUES,
  PER_DAY,
  PLANNED_TOTAL_ROLES,
  ROLE_COUNTS,
  STAGE1_RUNS,
  TOP_ROLES,
  WEEK_BY_DEPT,
  sum
} from '../data'
import { useDashboard } from '../store'
import { BadgePill, FaceAvatar, KpiCard, Modal, PageHeader, Ring, gradeForScore } from '../ui'

const CHART_W = 700
const CHART_H = 210
const CHART_MAX = Math.ceil(Math.max(...PER_DAY, 10) * 1.12)

function pointX(index: number) {
  return (index * CHART_W) / (DAYS.length - 1)
}

function pointY(value: number) {
  return 192 - (value / CHART_MAX) * 168
}

function buildCurvePath(values: number[]) {
  const pts = values.map((val, idx) => [pointX(idx), pointY(val)] as const)
  let path = `M${pts[0][0]},${pts[0][1]}`

  for (let i = 0; i < pts.length - 1; i += 1) {
    const midX = (pts[i][0] + pts[i + 1][0]) / 2

    path += `C${midX},${pts[i][1]} ${midX},${pts[i + 1][1]} ${pts[i + 1][0]},${pts[i + 1][1]}`
  }

  return path
}

export function HomeView() {
  const reducedMotion = Boolean(useReducedMotion())

  const {
    chatThreads,
    pendingApprovalCount,
    goView,
    openChat,
    openSwarm,
    openTaskCanvas,
    isApproved,
    submitNewRequest
  } = useDashboard()

  const [selectedDept, setSelectedDept] = useState<string>('all')
  const [activeDay, setActiveDay] = useState<number>(6)
  const [requestOpen, setRequestOpen] = useState(false)
  const [reqCustomer, setReqCustomer] = useState('')
  const [reqDept, setReqDept] = useState('sales')
  const [reqMessage, setReqMessage] = useState('')

  const targetSeries = useMemo(() => {
    if (selectedDept === 'all') return PER_DAY

    return WEEK_BY_DEPT[selectedDept] ?? PER_DAY
  }, [selectedDept])

  const [displaySeries, setDisplaySeries] = useState<number[]>(() =>
    reducedMotion ? targetSeries : DAYS.map(() => 0)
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

  const [feedItems, setFeedItems] = useState(() => ACTIVITY_FEED.slice(0, 5))
  const feedIndexRef = useRef(5)

  useEffect(() => {
    if (reducedMotion) return

    const timer = window.setInterval(() => {
      const next = ACTIVITY_FEED[feedIndexRef.current % ACTIVITY_FEED.length]

      feedIndexRef.current += 1
      setFeedItems(prev => [next, ...prev.slice(0, 4)])
    }, 3400)

    return () => window.clearInterval(timer)
  }, [reducedMotion])

  const approvedPrimaryCount = useMemo(() => {
    return APPROVAL_TASK_IDS.filter(id => isApproved(id)).length
  }, [isApproved])

  const curvePath = useMemo(() => buildCurvePath(renderedSeries), [renderedSeries])
  const areaPath = `${curvePath}L${CHART_W},${CHART_H}L0,${CHART_H}Z`
  const chartTotal = Math.round(sum(renderedSeries))
  const activeValue = Math.round(renderedSeries[activeDay] ?? 0)
  const knobLeftPct = (activeDay / (DAYS.length - 1)) * 100
  const knobTopPct = (pointY(renderedSeries[activeDay] ?? 0) / CHART_H) * 100

  const tipTransform =
    activeDay === 0
      ? 'translate(0, calc(-100% - 16px))'
      : activeDay === DAYS.length - 1
        ? 'translate(-100%, calc(-100% - 16px))'
        : 'translate(-50%, calc(-100% - 16px))'

  const maxDayTotal = Math.max(...PER_DAY, 1)
  const todayDelta = PER_DAY[6] - PER_DAY[5]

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
    const idx = Math.max(0, Math.min(DAYS.length - 1, Math.round(ratio * (DAYS.length - 1))))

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
    setReqDept('sales')
    setReqMessage('')
    setRequestOpen(false)
  }

  return (
    <motion.div className="bfs-view" {...enterProps}>
      <PageHeader
        title="Welcome back"
        description={`Here is how Brightfold Solar's week is going across all ${STAGE1_RUNS.length} departments (${BUILT_ROLES_COUNT} sample roles: ${ROLE_COUNTS.ai} AI agents, ${ROLE_COUNTS.automation} automations).`}
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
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
              onClick={() => openTaskCanvas('sales-dana', 'play')}
            >
              <Play aria-hidden="true" />
              Watch Dana&apos;s quote get checked &amp; fixed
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
                  {BUILT_ROLES_COUNT}
                  <small>/{PLANNED_TOTAL_ROLES}</small>
                </>
              }
              detail={
                <>
                  <em>{ROLE_COUNTS.ai} AI</em> {ROLE_COUNTS.automation} automations
                </>
              }
              visual={
                <Ring
                  value={Math.round((BUILT_ROLES_COUNT / PLANNED_TOTAL_ROLES) * 100)}
                  label="of planned roles built"
                  color="#93a955"
                  size={58}
                  showPercent
                />
              }
            />
            <KpiCard
              title="Hand-offs today"
              value={PER_DAY[6]}
              detail={
                <>
                  <em>{todayDelta >= 0 ? `+${todayDelta}` : todayDelta}</em> 94% right first time
                </>
              }
              visual={<Ring value={94} label="right first time" color="#252523" size={58} showPercent />}
            />
            <KpiCard
              title="Quotes & plans approved"
              value={
                <>
                  {approvedPrimaryCount}
                  <small>/{APPROVAL_TASK_IDS.length}</small>
                </>
              }
              detail={
                <>
                  <em>{pendingApprovalCount === 0 ? 'All done' : `${pendingApprovalCount} waiting`}</em> in 5 depts
                </>
              }
              visual={
                <Ring
                  value={Math.round((approvedPrimaryCount / Math.max(APPROVAL_TASK_IDS.length, 1)) * 100)}
                  label="approved"
                  color="#f59a73"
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
                  {STAGE1_RUNS.map(run => (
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
                  <pattern id="bfs-home-dots" width="7" height="7" patternUnits="userSpaceOnUse">
                    <circle cx="1.5" cy="1.5" r="1" fill="#252523" opacity="0.2" />
                  </pattern>
                  <linearGradient id="bfs-home-fade" x2="0" y2="1">
                    <stop stopColor="#d0ee7e" stopOpacity="0.75" />
                    <stop offset="1" stopColor="#d0ee7e" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path fill="url(#bfs-home-fade)" d={areaPath} />
                <path fill="url(#bfs-home-dots)" d={areaPath} />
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
                <small>{DAYS[activeDay]}</small>
                {activeValue}
              </output>
            </div>

            <div className="bfs-days" role="group" aria-label="Select day">
              {DAYS.map((day, idx) => (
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
                        background: item.deptSlug === 'operations' ? '#e3e0d8' : DEPT_HUES[item.deptSlug] ?? '#d0ee7e'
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
              {TOP_ROLES.map(role => {
                const grade = gradeForScore(role.score)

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
              {DAYS.map((day, idx) => (
                <div key={day} title={`${day}: ${PER_DAY[idx]}`}>
                  <span>
                    {STAGE1_RUNS.map(run => {
                      const val = WEEK_BY_DEPT[run.slug]?.[idx] ?? 0

                      if (!val) return null

                      return (
                        <i
                          key={run.slug}
                          style={{
                            flex: val,
                            background: DEPT_HUES[run.slug] ?? '#93a955'
                          }}
                        />
                      )
                    })}
                    <u style={{ flex: Math.max(0, maxDayTotal - PER_DAY[idx]) }} />
                  </span>
                  <small>{day}</small>
                </div>
              ))}
            </div>
            <ul className="bfs-leg">
              {STAGE1_RUNS.map(run => (
                <li key={run.slug}>
                  <i style={{ background: DEPT_HUES[run.slug] ?? '#93a955' }} aria-hidden="true" />
                  {run.department}
                  <b>{sum(WEEK_BY_DEPT[run.slug] ?? [])}</b>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-[var(--bfs-text)]">
              Sample week across all {STAGE1_RUNS.length} Brightfold Solar departments.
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
        title="New quote request"
        description="Add a sample customer request. It appears in Conversations, Task Board (Queued), Notifications, and Audit Logs."
        footer={
          <>
            <button type="button" className="bfs-btn bfs-btn-ghost" onClick={() => setRequestOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="bfs-new-request-form" className="bfs-btn">
              Add sample request
            </button>
          </>
        }
      >
        <form id="bfs-new-request-form" className="bfs-modal-form" onSubmit={handleRequestSubmit}>
          <label className="bfs-fld">
            <span>Customer name</span>
            <input
              type="text"
              required
              value={reqCustomer}
              onChange={event => setReqCustomer(event.target.value)}
              placeholder="e.g. Jordan Patel"
            />
          </label>
          <label className="bfs-fld">
            <span>Department</span>
            <select value={reqDept} onChange={event => setReqDept(event.target.value)}>
              {STAGE1_RUNS.map(run => (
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
              placeholder="Ask about solar panels, a battery, or a site visit..."
            />
          </label>
        </form>
      </Modal>
    </motion.div>
  )
}
