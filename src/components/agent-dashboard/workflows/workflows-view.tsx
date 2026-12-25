'use client'

import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { useDashboard } from '../store'
import { DepartmentSwarm } from './department-swarm'
import { N8nTaskCanvas } from './n8n-task-canvas'

export function WorkflowsView() {
  const { activeTaskId } = useDashboard()
  const reduceMotion = useReducedMotion()

  const transition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.28, ease: [0.2, 0.8, 0.2, 1] as const }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {activeTaskId ? (
        <motion.div
          key={`canvas-${activeTaskId}`}
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={transition}
          className="min-w-0"
        >
          <N8nTaskCanvas />
        </motion.div>
      ) : (
        <motion.div
          key="swarm-level"
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
          transition={transition}
          className="min-w-0"
        >
          <DepartmentSwarm />
        </motion.div>
      )}
    </AnimatePresence>
  )
}
