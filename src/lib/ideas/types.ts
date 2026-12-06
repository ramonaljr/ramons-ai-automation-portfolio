export type IdeasSection = 'automation' | 'business'
export type BusinessMode = 'industry' | 'idea'
export type RunStatus =
  | 'queued'
  | 'running'
  | 'waiting_gate1'
  | 'waiting_gate2'
  | 'waiting_reply'
  | 'answered'
  | 'done'
  | 'failed'
  | 'cancelled'

export interface NumericRange {
  low: number
  high: number
  unit?: string
  basis?: string
  calc?: string
}

export interface FindingItem {
  id: string
  angle?: string
  finding: string
  quote?: string
  source?: string
  kind?: string
  size?: string
}

export interface MapStep {
  id: string
  lane: string
  label: string
  tool?: string
  minutes?: number
  wait_minutes?: number
  pain?: boolean
}

export interface BaselineEntry {
  kpi: string
  direction?: 'increase' | 'decrease'
  value: NumericRange
  basis?: string
}

export interface LeakEntry {
  id: string
  kpi?: string
  steps?: string[]
  what: string
  outcome_loss?: NumericRange
  usd_month?: NumericRange | null
  value_unavailable_reason?: string
  calc?: string
  basis?: string
}

export interface TargetEntry {
  kpi: string
  unit: string
  direction?: 'increase' | 'decrease'
  baseline: NumericRange
  target: NumericRange
}

export interface AutomationMove {
  kpi: string
  delta: NumericRange
  basis?: string
  independence_basis?: string
}

export interface AutomationDesign {
  id: string
  name?: string
  fixes?: string[]
  moves?: AutomationMove[]
  future_steps?: MapStep[]
  human_steps?: string[]
  tools?: string[]
  new_tools?: Array<{ name: string; usd_month?: number }>
  spec?: { name?: string; [key: string]: unknown }
}

export interface OutcomeImpactItem {
  id: string
  usd_month?: NumericRange | null
  value_unavailable_reason?: string
  run_cost_usd_month?: NumericRange | null
  cost_unavailable_reason?: string
  net_usd_month?: NumericRange | null
  effort_hours?: NumericRange
  payback_weeks?: NumericRange | null
  payback_note?: string
  outcome_per_hour?: number | null
  rank_basis?: string
  rank?: number
  impact?: number
  effort?: number
  metrics?: Array<{ name?: string; unit?: string; low?: number; high?: number }>
}

export interface OutcomeBriefKpi {
  kpi: string
  baseline?: string
  target?: string
  measure?: string
  check_at?: { week1?: string; week4?: string; week12?: string }
}

export interface OutcomeBrief {
  id: string
  promise?: string
  kpis?: OutcomeBriefKpi[]
  risks?: string[]
  build_outline?: string[]
  client_inputs?: string[]
  pilot?: string
  pricing?: {
    setup_usd?: NumericRange
    monthly_usd?: NumericRange
    outcome_fee?: { per?: string; usd?: number; share_pct?: number }
    share_pct?: number
    math?: string
    assumptions?: string[]
  }
}

export interface BusinessPain {
  id: string
  pain: string
  severity?: number
  evidence?: string[]
}

export interface BusinessIdea {
  id: string
  title: string
  buyer?: string
  solves?: string[]
  pitch?: string
  seed?: boolean
}

export interface BusinessRankItem {
  id: string
  rank?: number
  total?: number
  scores?: Record<string, number>
  reasons?: Record<string, string>
  validation_question?: string
  recommendation?: 'build' | 'narrow' | 'skip'
}

export interface BusinessBriefEconomics {
  pricing_model?: string
  target_wtp_evidence?: string
  estimated_build_cost?: string
  path_to_first_10k_mrr?: string
}

export interface BusinessBrief {
  id: string
  problem?: string
  solution?: string
  mvp?: string
  first_customers?: string
  risks?: string
  economics?: BusinessBriefEconomics
  next_steps?: string[]
}

export interface PilotCheckin {
  week: 1 | 4 | 12
  observed_at: string
  measures: Array<{ kpi: string; value: number }>
}

export interface IdeaRunData {
  format?: string
  run?: string
  date?: string
  partial?: boolean
  pipeline?: string
  flow?: string
  intake?: Record<string, unknown>
  findings?: FindingItem[]
  map?: {
    lanes?: string[]
    steps?: MapStep[]
    edges?: Array<[string, string]>
    baseline?: BaselineEntry[]
    leaks?: LeakEntry[]
    economics?: Record<string, NumericRange>
    targets?: TargetEntry[]
    proposed_targets?: TargetEntry[]
  }
  problems?: Array<{ id: string; problem?: string; severity?: number; cost?: NumericRange; basis?: string }>
  selected_problems?: string[]
  automations?: AutomationDesign[]
  impact?: OutcomeImpactItem[]
  selected_automations?: string[]
  pains?: BusinessPain[]
  selected_pains?: string[]
  ideas?: BusinessIdea[]
  ranking?: BusinessRankItem[]
  selected_ideas?: string[]
  briefs?: Array<OutcomeBrief | BusinessBrief>
  exports?: Record<
    string,
    {
      n8n?: Record<string, unknown> | null
      make?: Record<string, unknown> | null
      zapier?: Record<string, unknown> | null
      checklist?: string | null
      errors?: Record<string, string>
    }
  >
}

export interface IdeaRunInput {
  text?: string
  pipeline?: string
  flow?: string
  mode?: BusinessMode
  idea_type?: string
  engagement_id?: string
  engagement?: { client?: string; project?: string }
  pilot_checkins?: PilotCheckin[]
}

export interface IdeaRunRow {
  id: string
  run: string
  input: IdeaRunInput
  status: RunStatus | null
  stage: string | null
  gate: { kind?: string; message_id?: string } | null
  answer: { ids?: string[]; targets?: Array<{ kpi: string; target: { low: number; high: number } }> } | null
  log: Array<{ at?: string; stage?: string; msg?: string; model?: string; usage?: Record<string, number> }>
  error: string | null
  retry_after: string | null
  data: IdeaRunData
  created_at: string
  updated_at: string
}

export interface IdeaRunSummary {
  id: string
  run: string
  title: string
  section: IdeasSection
  isOutcome: boolean
  isAuto: boolean
  mode: BusinessMode
  clientName: string | null
  status: RunStatus | null
  stage: string | null
  gate: { kind?: string; message_id?: string } | null
  error: string | null
  retry_after: string | null
  date: string
  countsLine: string
  topLabel: string
  topBadge: string
  created_at: string
  updated_at: string
}

export interface IdeaMessage {
  id: string
  run_id: string
  at: string
  role: 'ai' | 'user' | 'system'
  kind: 'text' | 'question' | 'gate' | 'status' | 'note'
  body: string
  options: Record<string, unknown> | null
  answer: Record<string, unknown> | null
  answered_at: string | null
  meta: Record<string, unknown> | null
}

export interface IdeaWorkerStatus {
  online: boolean
  seenAt: string | null
  version: string | null
  paused: boolean
  canPause: boolean
}

export interface EngagementSummary {
  id: string
  client: string
  project: string
}
