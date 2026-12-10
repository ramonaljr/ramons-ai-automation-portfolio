import {
  askTitle,
  engineState,
  holdMessage,
  hubSource,
  isHubRun,
  limitHold,
  toRunView,
  usageFromCapital,
  type EngineState,
  type EngineUsage,
  type RunView
} from './engine'
import type { Mission, MissionsResponse } from './missions'
import type { getMissionOwner } from './owner'
import { parseRuntimeLimits } from './runtime-limits'

// The one engine adapter: start, read (what the stream sends), stop and usage, all through the
// owner's database functions. Hermes itself is reached only by the worker on the VPS.

type OwnerDb = Extract<Awaited<ReturnType<typeof getMissionOwner>>, { db: unknown }>['db']

export class EngineError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
  }
}

export async function engineUsage(db: OwnerDb): Promise<{ state: EngineState; usage: EngineUsage }> {
  const [capital, settings, runtime] = await Promise.all([
    db.rpc('mc_agent_capital', { p_days: 1 }),
    db.rpc('mc_hermes_dispatch_settings'),
    db.rpc('mc_hermes_runtime_snapshot')
  ])

  const limits = settings.error ? null : parseRuntimeLimits(settings.data)
  const usage = usageFromCapital(capital.error ? null : capital.data, limits)

  let runtimeStatus: string = 'unavailable'

  if (!runtime.error) {
    if (!runtime.data) runtimeStatus = 'not_configured'
    else {
      const age = Date.now() - Date.parse(runtime.data.lastPollAt)

      runtimeStatus = age >= 0 && age < 60_000 ? 'current' : 'stale'
    }
  }

  return { state: engineState(runtimeStatus, usage.dispatchPaused), usage }
}

async function snapshot(db: OwnerDb): Promise<MissionsResponse> {
  const { data, error } = await db.rpc('mc_missions_snapshot')

  if (error || !data) throw new EngineError('Mission storage is unavailable.', 503)

  return data as MissionsResponse
}

export async function recentRuns(db: OwnerDb, limit = 8): Promise<RunView[]> {
  const data = await snapshot(db)

  return data.missions
    .filter(isHubRun)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, limit)
    .map(mission => toRunView(mission))
}

export async function startRun(db: OwnerDb, prompt: string): Promise<RunView> {
  const { usage } = await engineUsage(db)
  const hold = limitHold(usage)

  if (hold) throw new EngineError(holdMessage(hold), 409)

  const requestId = crypto.randomUUID()
  const source = hubSource(requestId)

  const { data, error } = await db.rpc('mc_mission_apply', {
    p_command: {
      action: 'create',
      requestId,
      template: 'custom_mission',
      title: askTitle(prompt),
      objective: prompt,
      sourceContext: source
    }
  })

  if (error?.code === '22023') throw new EngineError('That question could not be started.', 400)
  if (error || !data) throw new EngineError('Mission storage is unavailable.', 503)

  const mission = (data as MissionsResponse).missions.find(m => m.sourceContext === source)

  if (!mission) throw new EngineError('The run was saved but could not be read back.', 503)

  return toRunView(mission)
}

async function findRun(db: OwnerDb, runId: string): Promise<Mission> {
  const data = await snapshot(db)
  const mission = data.missions.find(m => m.id === runId && isHubRun(m))

  if (!mission) throw new EngineError('That run was not found.', 404)

  return mission
}

export async function readRun(db: OwnerDb, runId: string, afterEventId?: string | null): Promise<RunView> {
  return toRunView(await findRun(db, runId), afterEventId)
}

export async function stopRun(db: OwnerDb, runId: string): Promise<RunView> {
  const mission = await findRun(db, runId)

  if (toRunView(mission).done) return toRunView(mission)

  const { data, error } = await db.rpc('mc_mission_apply', {
    p_command: {
      action: 'cancel',
      missionId: mission.id,
      expectedVersion: mission.version,
      note: 'Stopped from the Hub.'
    }
  })

  if (error?.code === 'MC409') throw new EngineError('The run changed. Try Stop again.', 409)
  if (error || !data) throw new EngineError('The run could not be stopped.', 503)

  const updated = (data as MissionsResponse).missions.find(m => m.id === mission.id)

  return updated ? toRunView(updated) : toRunView(mission)
}
