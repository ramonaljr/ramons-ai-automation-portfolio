import type { AgentRun } from '@/lib/agent-run'
import sales from './sales.json'

/** The departments on the page, in the order they show. */
export const RUNS: AgentRun[] = [sales as AgentRun]
