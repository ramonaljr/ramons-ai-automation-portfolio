import type { AgentRun } from '@/lib/agent-run'
import operations from './operations.json'
import sales from './sales.json'

/** The departments on the page, in the order they show. */
export const RUNS: AgentRun[] = [sales as AgentRun, operations as AgentRun]
