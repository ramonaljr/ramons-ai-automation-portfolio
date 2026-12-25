import type { AgentRun } from '@/lib/agent-run'

import customerCare from './customer-care.json'
import finance from './finance.json'
import marketing from './marketing.json'
import operations from './operations.json'
import sales from './sales.json'

/** The departments on the page, in the order they show. */
export const RUNS: AgentRun[] = [
  sales as AgentRun,
  operations as AgentRun,
  finance as AgentRun,
  marketing as AgentRun,
  customerCare as AgentRun
]
