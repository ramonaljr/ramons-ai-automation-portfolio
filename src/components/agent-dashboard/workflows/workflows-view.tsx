'use client'

import { motion, useReducedMotion } from 'motion/react'

import { useDashboard } from '../store'
import { DepartmentSwarm } from './department-swarm'
import { N8nTaskCanvas } from './n8n-task-canvas'

export function WorkflowsView() {
  const { activeTaskId } = useDashboard()
  const reduceMotion = useReducedMotion()

  const transition = reduceMotion
    ? { duration: 0 }
    : { duration: 0.16, ease: [0.2, 0.8, 0.2, 1] as const }

  return (
    <motion.div
      key={activeTaskId ? `canvas-${activeTaskId}` : 'swarm-level'}
      initial={reduceMotion ? false : { opacity: 0.01, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={transition}
      className="min-w-0"
    >
      {activeTaskId ? <N8nTaskCanvas /> : <DepartmentSwarm />}
    </motion.div>
  )
}
