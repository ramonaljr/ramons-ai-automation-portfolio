import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { parseRuntimeLimits } from '@/lib/mission-control/runtime-limits'
import type { HermesAssignmentAttempt, HermesWorkerDiagnostics } from '@/lib/mission-control/types'

export const dynamic = 'force-dynamic'

type RawAttempt = HermesAssignmentAttempt & {
  error_code?: string | null
  model_served?: string | null
}

function mapAttempt(attempt: RawAttempt | null | undefined): HermesAssignmentAttempt | null {
  if (!attempt || typeof attempt !== 'object') return null

  const { error_code, model_served, ...rest } = attempt

  return {
    ...rest,
    ...(error_code !== undefined && rest.errorCode === undefined ? { errorCode: error_code } : {}),
    ...(model_served !== undefined && rest.modelServed === undefined ? { modelServed: model_served } : {})
  }
}

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const [{ data, error }, settings] = await Promise.all([
    access.db.rpc('mc_hermes_runtime_snapshot'),
    access.db.rpc('mc_hermes_dispatch_settings')
  ])

  if (error) {
    return privateJson({
      status: 'unavailable',
      lastPollAt: null,
      profiles: []
    } satisfies HermesWorkerDiagnostics)
  }

  if (!data) {
    return privateJson({
      status: 'not_configured',
      lastPollAt: null,
      profiles: []
    } satisfies HermesWorkerDiagnostics)
  }

  const age = Date.now() - Date.parse(data.lastPollAt)

  const profiles = Array.isArray(data.profiles)
    ? data.profiles.map((profile: { active?: RawAttempt[]; latest?: RawAttempt | null } & Record<string, unknown>) => ({
        ...profile,
        active: Array.isArray(profile.active)
          ? profile.active.map(a => mapAttempt(a)).filter((a): a is HermesAssignmentAttempt => Boolean(a))
          : [],
        latest: mapAttempt(profile.latest)
      }))
    : []

  return privateJson({
    status: age >= 0 && age < 120_000 ? 'current' : 'stale',
    lastPollAt: data.lastPollAt,
    dispatchPaused: data.dispatchPaused,
    maxConcurrent: data.maxConcurrent,
    dailyTokenBudget: data.dailyTokenBudget,
    dailyCostBudgetUsd: data.dailyCostBudgetUsd,
    settings: settings.error ? null : parseRuntimeLimits(settings.data),
    profiles
  } satisfies HermesWorkerDiagnostics)
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const size = Number(request.headers.get('content-length') ?? 0)

  if (size > 1024) return privateJson({ error: 'Dispatch settings are too large.' }, 413)

  let input: unknown

  try {
    const text = await request.text()

    if (Buffer.byteLength(text) > 1024) return privateJson({ error: 'Dispatch settings are too large.' }, 413)
    input = JSON.parse(text)
  } catch {
    return privateJson({ error: 'Dispatch settings could not be read.' }, 400)
  }

  const settings = parseRuntimeLimits(input)

  if (!settings) return privateJson({ error: 'Check the dispatch pause, concurrency and daily limits.' }, 400)

  const { data, error } = await access.db.rpc('mc_hermes_dispatch_save', {
    p_revision: settings.revision,
    p_paused: settings.dispatchPaused,
    p_max_concurrent: settings.maxConcurrent,
    p_daily_token_budget: settings.dailyTokenBudget,
    p_daily_cost_budget_usd: settings.dailyCostBudgetUsd
  })

  if (error?.code === 'MC409') return privateJson({ error: 'Dispatch settings changed. Reload before saving.' }, 409)
  if (error?.code === 'P0002') return privateJson({ error: 'The Hermes worker has not been provisioned.' }, 404)
  if (error) return privateJson({ error: 'Dispatch settings could not be saved.' }, error.code === '22023' ? 400 : 503)

  const saved = parseRuntimeLimits(data)

  return saved ? privateJson({ settings: saved }) : privateJson({ error: 'Dispatch settings are unavailable.' }, 503)
}
