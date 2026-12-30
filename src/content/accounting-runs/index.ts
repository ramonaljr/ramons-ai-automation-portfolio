import type { AgentRun } from '@/lib/agent-run'

import advisory from './advisory.json'
import bookkeeping from './bookkeeping.json'
import financialStatements from './financial-statements.json'
import onboarding from './onboarding.json'
import periodClose from './period-close.json'
import taxation from './taxation.json'

/** The 6 Alder & Finch Accounting departments, in dashboard order. */
export const ACCOUNTING_RUNS: AgentRun[] = [
  onboarding as AgentRun,
  bookkeeping as AgentRun,
  financialStatements as AgentRun,
  taxation as AgentRun,
  periodClose as AgentRun,
  advisory as AgentRun
]
