'use client'

import { useMemo, useState } from 'react'

import { Check, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { BUSY_STRIPS, DEPT_HUES, KANBAN_COLUMNS, ROLES, STAGE1_RUNS, findRole } from '../data'
import { useDashboard } from '../store'
import { BadgePill, Modal, PageHeader, RunIcon } from '../ui'

export function KanbanView() {
  const reducedMotion = Boolean(useReducedMotion())

  const {
    queuedTasks,
    pendingApprovalCount,
    approveTask,
    isApproved,
    openTaskCanvas,
    addQueuedTask,
    showToast
  } = useDashboard()

  const [newTaskOpen, setNewTaskOpen] = useState(false)
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDept, setTaskDept] = useState('sales')

  const deptRoles = useMemo(() => ROLES.filter(role => role.deptSlug === taskDept), [taskDept])
  const [taskRole, setTaskRole] = useState<string>('Lead')

  const effectiveRole = deptRoles.some(role => role.name === taskRole)
    ? taskRole
    : deptRoles[0]?.name ?? 'Lead'

  const handleCreateTask = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const title = taskTitle.trim()

    if (!title) return

    addQueuedTask(title, effectiveRole, taskDept)
    setTaskTitle('')
    setTaskDept('sales')
    setTaskRole('Lead')
    setNewTaskOpen(false)
  }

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
        title="Task Board"
        description="Every Brightfold Solar task from queued to done across all 5 departments. Click any card or Review button to open its n8n canvas."
        actions={
          <div className="bfs-hd">
            <span className="bfs-tag">Sample data</span>
            <button type="button" className="bfs-btn" onClick={() => setNewTaskOpen(true)}>
              <Plus aria-hidden="true" />
              New task
            </button>
          </div>
        }
      />

      <section className="bfs-card">
        <h2>Who is busy</h2>
        <div className="bfs-busy">
          {BUSY_STRIPS.map(item => {
            const role = findRole(item.roleName)
            const deptSlug = role?.deptSlug ?? 'sales'
            const bg = DEPT_HUES[deptSlug] ?? '#d0ee7e'
            const fg = deptSlug === 'operations' ? '#ffffff' : '#252523'
            const approvedNow = item.tone === 'w' && isApproved(item.canvasId)
            const badgeLabel = approvedNow ? 'Approved' : item.status
            const badgeTone = approvedNow ? 'g' : item.tone
            const doingText = approvedNow ? 'Approved by you' : item.doing
            const progress = approvedNow ? 100 : item.progress
            const barColor = progress > 95 ? '#93a955' : progress > 80 ? '#e0b13f' : '#f07f50'

            return (
              <button
                key={item.roleName}
                type="button"
                onClick={() => openTaskCanvas(item.canvasId, item.tone === 'w' && !approvedNow ? 'waiting' : 'play')}
              >
                <span className="bfs-bt">
                  <span className="bfs-ic" style={{ background: bg, color: fg }}>
                    <RunIcon name={role?.icon ?? 'clipboard'} />
                  </span>
                  <BadgePill tone={badgeTone}>{badgeLabel}</BadgePill>
                </span>
                <b>{item.roleName}</b>
                <span>{doingText}</span>
                <span className="bfs-hb">
                  <span className="bfs-bar">
                    <i style={{ width: `${progress}%`, background: barColor }} />
                  </span>
                  <b>{progress}%</b>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="bfs-card">
        <header>
          <div>
            <h2>Task pipeline</h2>
            <p>
              {queuedTasks.length} tasks today, {pendingApprovalCount} waiting for you
            </p>
          </div>
        </header>

        <div className="bfs-board" tabIndex={0} role="group" aria-label="Task pipeline">
          {KANBAN_COLUMNS.map(col => {
            const tasks = queuedTasks.filter(task => task.column === col.id)

            return (
              <div key={col.id} className={`bfs-kc bfs-kc-${col.id}`}>
                <h3>
                  <i aria-hidden="true" />
                  {col.label}
                  <span>{tasks.length}</span>
                </h3>

                {tasks.map(task => {
                  const deptColor = DEPT_HUES[task.deptSlug] ?? '#93a955'
                  const openMode = task.column === 'n' ? 'waiting' : 'play'

                  return (
                    <motion.article
                      key={task.id}
                      layout={!reducedMotion}
                      transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
                      className="bfs-kt"
                    >
                      <button
                        type="button"
                        className="block w-full cursor-pointer text-left"
                        onClick={() => openTaskCanvas(task.canvasId, openMode)}
                      >
                        <b className="block text-[0.92rem] leading-[1.35]">{task.title}</b>
                        <p className="mt-[6px] flex flex-nowrap items-center justify-between gap-[0.35rem] text-[0.78rem]">
                          <span className="inline-flex min-w-0 items-center gap-[0.4rem]">
                            <i className="bfs-hue shrink-0" style={{ background: deptColor }} aria-hidden="true" />
                            <span className="truncate">{task.roleName}</span>
                          </span>
                          <small className="shrink-0 flex items-center gap-[0.25rem] whitespace-nowrap text-[0.76rem]">
                            {task.column === 'd' && <Check className="h-3.5 w-3.5 text-[var(--bfs-good)]" aria-hidden="true" />}
                            {task.column === 'w' && typeof task.progress === 'number' ? `${task.progress}%` : task.meta}
                          </small>
                        </p>
                        {task.column === 'w' && typeof task.progress === 'number' && (
                          <div className="bfs-bar mt-[9px]">
                            <i style={{ width: `${task.progress}%` }} />
                          </div>
                        )}
                      </button>

                      {task.column === 'n' && (
                        <div className="bfs-ka">
                          <button
                            type="button"
                            className="bfs-btn"
                            onClick={() => {
                              approveTask(task.approvalId ?? task.canvasId)
                              showToast('Approved and moved to Done.')
                            }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="bfs-sm"
                            onClick={() => openTaskCanvas(task.canvasId, 'waiting')}
                          >
                            Review
                          </button>
                        </div>
                      )}
                    </motion.article>
                  )
                })}
              </div>
            )
          })}
        </div>
      </section>

      <Modal
        open={newTaskOpen}
        onClose={() => setNewTaskOpen(false)}
        title="New queued task"
        description="Add a sample task to the Queued column. It persists in this browser session and logs to Audit Logs."
        footer={
          <>
            <button type="button" className="bfs-btn bfs-btn-ghost" onClick={() => setNewTaskOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="bfs-new-task-form" className="bfs-btn">
              Add to queue
            </button>
          </>
        }
      >
        <form id="bfs-new-task-form" className="bfs-modal-form" onSubmit={handleCreateTask}>
          <label className="bfs-fld">
            <span>Task title</span>
            <input
              type="text"
              required
              value={taskTitle}
              onChange={event => setTaskTitle(event.target.value)}
              placeholder="e.g. Check battery stock for Cedar Ave"
            />
          </label>
          <label className="bfs-fld">
            <span>Department</span>
            <select value={taskDept} onChange={event => setTaskDept(event.target.value)}>
              {STAGE1_RUNS.map(run => (
                <option key={run.slug} value={run.slug}>
                  {run.department}
                </option>
              ))}
            </select>
          </label>
          <label className="bfs-fld">
            <span>Assigned role</span>
            <select value={effectiveRole} onChange={event => setTaskRole(event.target.value)}>
              {deptRoles.map(role => (
                <option key={role.id} value={role.name}>
                  {role.name} ({role.kind === 'ai' ? 'AI agent' : 'Automation'})
                </option>
              ))}
            </select>
          </label>
        </form>
      </Modal>
    </motion.div>
  )
}
