import type {
  AutomationDesign,
  AutomationMove,
  BaselineEntry,
  BusinessBrief,
  BusinessIdea,
  BusinessMode,
  BusinessRankItem,
  IdeaRunData,
  IdeaRunInput,
  IdeaRunRow,
  IdeaRunSummary,
  IdeasSection,
  OutcomeImpactItem,
  TargetEntry
} from './types'

export const IDEA_FORMAT = 'idea-gen/run@1'
export const AUTO_FORMAT = 'idea-gen/auto@1'
export const AUTO2_FORMAT = 'idea-gen/auto@2'
export const ACTIVE_STATUSES = new Set(['queued', 'running', 'waiting_gate1', 'waiting_gate2', 'waiting_reply', 'answered'])

const isObj = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

export const isPct = (u?: string | null) => ['pct', '%', 'percent'].includes(String(u ?? '').trim().toLowerCase())

export function rangeOf(o: unknown): { lo: number; hi: number } | null {
  if (!isObj(o)) return null
  const lo = o.low == null || o.low === '' ? NaN : Number(o.low)
  const hi = o.high == null || o.high === '' ? NaN : Number(o.high)

  if (!Number.isFinite(lo) && !Number.isFinite(hi)) return null

  return { lo: Number.isFinite(lo) ? lo : hi, hi: Number.isFinite(hi) ? hi : lo }
}

export const fmtNum = (n: number) => String(Math.round(n * 10) / 10)
export const fmtRange = (r: { lo: number; hi: number } | null) =>
  r ? (r.lo === r.hi ? fmtNum(r.lo) : `${fmtNum(r.lo)}–${fmtNum(r.hi)}`) : '—'

export function fmtUsd(r: { lo: number; hi: number } | null): string {
  if (!r) return '—'
  const f = (v: number) => '$' + Math.round(v).toLocaleString('en-US')

  return r.lo === r.hi ? f(r.lo) : `${f(r.lo)}–${f(r.hi)}`
}

export function unitLabel(u?: string | null) {
  return String(u ?? '')
    .replace(/_(week|month|year|day|quarter)$/, ' / $1')
    .replace(/_/g, ' ')
}

export function fmtKpi(r: { lo: number; hi: number } | null, unit?: string | null) {
  if (!r) return '—'
  const rng = fmtRange(r)

  if (!unit) return rng

  return isPct(unit) ? `${rng}%` : `${rng} ${unitLabel(unit)}`
}

export function isOutcomeRun(r: { data?: IdeaRunData; input?: IdeaRunInput }): boolean {
  const d = r.data
  const inp = r.input

  return (
    d?.format === AUTO2_FORMAT ||
    d?.flow === 'outcome' ||
    (isObj(d?.intake) && d.intake.flow === 'outcome') ||
    inp?.flow === 'outcome'
  )
}

export function isAutoRun(r: { data?: IdeaRunData; input?: IdeaRunInput }): boolean {
  const d = r.data
  const inp = r.input

  return (
    d?.format === AUTO_FORMAT ||
    d?.format === AUTO2_FORMAT ||
    d?.pipeline === 'automation' ||
    (isObj(d?.intake) && d.intake.pipeline === 'automation') ||
    inp?.pipeline === 'automation'
  )
}

export function sectionOf(r: { data?: IdeaRunData; input?: IdeaRunInput }): IdeasSection {
  const t = String(r.input?.idea_type ?? (isObj(r.data?.intake) ? r.data.intake.idea_type : '') ?? '')

  if (t === 'startup' || t === 'content') return 'business'
  if (r.input?.pipeline === 'business' || r.data?.pipeline === 'business') return 'business'

  return isAutoRun(r) || t === 'automation' ? 'automation' : 'business'
}

export function validateRunJson(d: unknown): string | null {
  if (!isObj(d)) return 'run.json must be a JSON object.'
  const fmt = d.format

  if (fmt === AUTO_FORMAT || fmt === AUTO2_FORMAT) {
    if (typeof d.run !== 'string' || !d.run.trim()) return 'run.json is missing "run".'
    if (!isObj(d.intake)) return 'run.json is missing "intake".'

    return null
  }

  if (fmt !== IDEA_FORMAT) return 'Unsupported format (expected idea-gen/run@1, auto@1, or auto@2).'

  for (const k of ['run', 'intake', 'ranking', 'ideas', 'briefs', 'pains', 'findings']) {
    if (!(k in d)) return `run.json is missing "${k}".`
  }

  for (const k of ['ranking', 'ideas', 'briefs', 'pains', 'findings']) {
    if (!Array.isArray(d[k])) return `"${k}" should be a list.`
  }

  return null
}

export function autoName(a: AutomationDesign | undefined | null, id?: string): string {
  const specName = isObj(a?.spec) && typeof a.spec.name === 'string' ? a.spec.name : ''

  return String(specName || a?.name || a?.id || id || '')
}

export function netMonthOf(item: OutcomeImpactItem | undefined | null): { lo: number; hi: number } | null {
  if (!item) return null
  const direct = rangeOf(item.net_usd_month)

  if (direct) return direct
  const gross = rangeOf(item.usd_month)
  const cost = rangeOf(item.run_cost_usd_month)

  if (!gross || !cost) return null

  return { lo: Math.round((gross.lo - cost.hi) * 100) / 100, hi: Math.round((gross.hi - cost.lo) * 100) / 100 }
}

export function rankWorkflows(impact: OutcomeImpactItem[]): OutcomeImpactItem[] {
  return [...impact].sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
}

export function workflowChartPoints(impact: OutcomeImpactItem[]) {
  const rows = impact
    .filter(i => i.id != null)
    .map(i => {
      const net = netMonthOf(i) ?? rangeOf(i.usd_month)
      const hrs = rangeOf(i.effort_hours)

      if (!net || !hrs) return null

      return { id: String(i.id), usd: Math.max(0, (net.lo + net.hi) / 2), hrs: (hrs.lo + hrs.hi) / 2 }
    })
    .filter((x): x is { id: string; usd: number; hrs: number } => Boolean(x))

  const niceMax = (v: number) => {
    if (!(v > 0)) return 1
    const p = Math.pow(10, Math.floor(Math.log10(v)))
    const f = v / p

    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
  }

  const mu = niceMax(Math.max(0, ...rows.map(r => r.usd)))
  const mh = niceMax(Math.max(0, ...rows.map(r => r.hrs)))
  const fmtK = (n: number) => (n >= 1000 ? '$' + fmtNum(n / 1000) + 'k' : '$' + fmtNum(n))
  const ticks = (m: number, f: (n: number) => string) => [0, 1, 2, 3, 4].map(k => f((m * k) / 4))

  return {
    rows,
    items: rows.map(r => ({ id: r.id, impact: 1 + (4 * r.usd) / mu, effort: 1 + (4 * r.hrs) / mh })),
    xTicks: ticks(mh, fmtNum),
    yTicks: ticks(mu, fmtK)
  }
}

export function combineKpiDeltas(data: IdeaRunData, selectedIds: string[]) {
  const map = data.map ?? {}
  const baseline = arr<BaselineEntry>(map.baseline)
  const targets = arr<TargetEntry>(map.targets)
  const proposed = arr<TargetEntry>(map.proposed_targets)
  const autos = arr<AutomationDesign>(data.automations)
  const selSet = new Set(selectedIds.map(String))
  const pickedAutos = autos.filter(a => selSet.has(String(a.id)))
  const key = (s: string) => s.trim().toLowerCase()

  return baseline.map(b => {
    const k = key(b.kpi)
    const dir = b.direction === 'decrease' ? 'decrease' : 'increase'
    const base = rangeOf(b.value)
    const unit = b.value?.unit ?? ''
    const tgtEntry = targets.find(t => key(t.kpi) === k) ?? proposed.find(t => key(t.kpi) === k)
    const target = rangeOf(tgtEntry?.target)

    const moves = pickedAutos.flatMap(a =>
      arr<AutomationMove>(a.moves)
        .filter(m => key(m.kpi) === k)
        .map(m => ({ id: a.id, delta: rangeOf(m.delta), independence_basis: m.independence_basis }))
    )

    let overlap = ''

    if (moves.length > 1) {
      const missing = moves.some(m => !String(m.independence_basis ?? '').trim())

      if (missing) overlap = 'Multiple picks move this KPI without independence evidence'
    }

    let proj = base ? { ...base } : null
    let moved = false

    if (!overlap && base && moves.length) {
      for (const m of moves) {
        if (!m.delta) continue
        moved = true

        if (proj) {
          proj = { lo: proj.lo + m.delta.lo, hi: proj.hi + m.delta.hi }
        }
      }

      if (proj && isPct(unit)) {
        proj = { lo: Math.max(0, Math.min(100, proj.lo)), hi: Math.max(0, Math.min(100, proj.hi)) }
      }
    }

    return {
      kpi: b.kpi,
      direction: dir,
      unit,
      base,
      target,
      proposed: !targets.some(t => key(t.kpi) === k) && Boolean(target),
      proj: overlap ? null : proj,
      moved,
      overlap
    }
  })
}

export function checkTargets(
  items: TargetEntry[],
  draft: Record<number, { low?: string; high?: string }>
): { ok: boolean; errs: string[]; targets: Array<{ kpi: string; target: { low: number; high: number } }> } {
  const errs: string[] = []
  const targets: Array<{ kpi: string; target: { low: number; high: number } }> = []

  const parseNum = (v: unknown) => {
    const t = String(v ?? '')
      .trim()
      .replace(/,/g, '')
      .replace(/%$/, '')

    if (!t || !/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null
    const n = Number(t)

    return Number.isFinite(n) ? n : null
  }

  items.forEach((it, i) => {
    const d = draft[i] ?? {}
    const lo = parseNum(d.low ?? it.target?.low)
    const hi = parseNum(d.high ?? it.target?.high)
    let e = ''

    if (lo == null || hi == null) e = 'Enter a number in both boxes'
    else if (lo < 0 || hi < 0) e = "A target can't be negative"
    else if (lo > hi) e = "Low can't be above high"
    else if (isPct(it.unit) && hi > 100) e = "A percentage can't go above 100"
    else if (it.direction === 'increase' && it.baseline && hi <= it.baseline.low) {
      e = `Increase target must move above baseline low (${it.baseline.low})`
    } else if (it.direction === 'decrease' && it.baseline && lo >= it.baseline.high) {
      e = `Decrease target must move below baseline high (${it.baseline.high})`
    }

    errs.push(e)
    if (!e && lo != null && hi != null) targets.push({ kpi: it.kpi, target: { low: lo, high: hi } })
  })

  return { ok: items.length > 0 && !errs.some(Boolean), errs, targets }
}

export function autoToOpportunity(data: IdeaRunData, id: string) {
  const auto = arr<AutomationDesign>(data.automations).find(a => String(a.id) === String(id))
  const impItem = arr<OutcomeImpactItem>(data.impact).find(i => String(i.id) === String(id))
  const hw = arr<{ unit?: string }>(impItem?.metrics).find(m => m.unit === 'hours_week')
  const hr = hw ? rangeOf(hw) : null

  let imp = Number.isFinite(Number(impItem?.impact)) ? Number(impItem?.impact) : 3
  let dif = Number.isFinite(Number(impItem?.effort)) ? Number(impItem?.effort) : 3

  if (isOutcomeRun({ data }) && impItem?.impact == null && impItem?.effort == null) {
    const pt = workflowChartPoints(arr<OutcomeImpactItem>(data.impact)).items.find(q => q.id === String(id))

    if (pt) {
      imp = pt.impact
      dif = pt.effort
    }
  }

  const clamp = (n: number) => Math.max(1, Math.min(5, Math.round(n)))

  return {
    name: autoName(auto, id),
    hrs: hr ? Math.round((hr.lo + hr.hi) / 2) : 0,
    imp: clamp(imp),
    dif: clamp(dif),
    con: 3
  }
}

export function compareFinalists(data: IdeaRunData, ids: string[]) {
  const ideas = arr<BusinessIdea>(data.ideas)
  const ranking = arr<BusinessRankItem>(data.ranking)
  const briefs = arr<BusinessBrief>(data.briefs)

  return ids
    .map(id => {
      const idea = ideas.find(i => i.id === id)
      const rank = ranking.find(r => r.id === id)
      const brief = briefs.find(b => b.id === id)

      if (!idea && !rank) return null

      return {
        id,
        title: idea?.title ?? id,
        seed: idea?.seed === true,
        buyer: idea?.buyer ?? '',
        pitch: idea?.pitch ?? '',
        rank: rank?.rank ?? null,
        total: rank?.total ?? null,
        scores: rank?.scores ?? {},
        reasons: rank?.reasons ?? {},
        validation_question: rank?.validation_question ?? '',
        recommendation: rank?.recommendation ?? null,
        economics: brief?.economics ?? null
      }
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
}

export function summarizeRun(row: IdeaRunRow): IdeaRunSummary {
  const d: IdeaRunData = isObj(row.data) ? row.data : {}
  const inp: IdeaRunInput = isObj(row.input) ? row.input : {}
  const intake = isObj(d.intake) ? d.intake : {}
  const sec = sectionOf({ data: d, input: inp })
  const outcome = isOutcomeRun({ data: d, input: inp })
  const auto = isAutoRun({ data: d, input: inp })
  const mode: BusinessMode = inp.mode === 'idea' || intake.mode === 'idea' ? 'idea' : 'industry'
  const title = String(inp.text ?? intake.business ?? intake.industry ?? row.run)

  const clientName = typeof inp.engagement?.client === 'string' && inp.engagement.client.trim()
    ? inp.engagement.client.trim()
    : null

  const date = String(d.date ?? row.created_at.slice(0, 10))
  const findings = arr(d.findings).length

  let countsLine = ''
  let topLabel = ''
  let topBadge = ''

  if (outcome) {
    const leaks = arr(d.map?.leaks).length
    const autos = arr<AutomationDesign>(d.automations)
    const sel = arr<string>(d.selected_automations)

    countsLine = `${findings} sources · ${leaks} leaks · ${autos.length} automations`
    const firstId = sel[0]

    if (firstId) {
      const a = autos.find(x => String(x.id) === String(firstId))

      topLabel = autoName(a, firstId)
    }
  } else if (auto) {
    const probs = arr(d.problems).length
    const autos = arr<AutomationDesign>(d.automations)
    const sel = arr<string>(d.selected_automations)

    countsLine = `${findings} sources · ${probs} problems · ${autos.length} automations`
    const firstId = sel[0]

    if (firstId) {
      const a = autos.find(x => String(x.id) === String(firstId))

      topLabel = autoName(a, firstId)
    }
  } else {
    const pains = arr(d.pains).length
    const ideas = arr<BusinessIdea>(d.ideas)
    const ranking = arr<BusinessRankItem>(d.ranking)

    countsLine = `${findings} sources · ${pains} pains · ${ideas.length} ideas`
    const top = ranking[0]

    if (top?.id) {
      topLabel = ideas.find(i => i.id === top.id)?.title ?? top.id
      topBadge = top.total != null ? String(top.total) : ''
    }
  }

  return {
    id: row.id,
    run: row.run,
    title,
    section: sec,
    isOutcome: outcome,
    isAuto: auto,
    mode,
    clientName,
    status: row.status,
    stage: row.stage,
    gate: row.gate,
    error: row.error,
    retry_after: row.retry_after,
    date,
    countsLine,
    topLabel,
    topBadge,
    created_at: row.created_at,
    updated_at: row.updated_at
  }
}

export function slugRunName(text: string): string {
  const day = new Date().toISOString().slice(0, 10)

  const slug =
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'run'

  const suffix = Math.random().toString(36).slice(2, 6)

  return `${day}-${slug}-${suffix}`
}
