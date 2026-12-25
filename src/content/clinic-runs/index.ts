import type { AgentRun } from '@/lib/agent-run'

import billingHmo from './billing-hmo.json'
import intake from './intake.json'
import inventory from './inventory.json'
import postCare from './post-care.json'
import scheduling from './scheduling.json'

/** The 5 Kalinaw Dental & Aesthetics departments, in dashboard order. */
export const CLINIC_RUNS: AgentRun[] = [
  intake as AgentRun,
  scheduling as AgentRun,
  billingHmo as AgentRun,
  postCare as AgentRun,
  inventory as AgentRun
]
