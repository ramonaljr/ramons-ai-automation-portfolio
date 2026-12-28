import { ALWAYS_ON_UNAVAILABLE, isMissingRpc, type HubMode } from './always-on'
import {
  askTitle,
  DIRECT_ANSWER_TEMPLATE,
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
import { isToolEnabled, parseSwitches } from './tool-registry'

// The one engine adapter: start, queue (always-on inbox), read (what the stream sends), stop and usage,
// all through the owner's database functions. Hermes itself is reached only by the worker on the VPS.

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

      runtimeStatus = age >= 0 && age < 120_000 ? 'current' : 'stale'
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

async function refuseOverLimit(db: OwnerDb) {
  const { usage } = await engineUsage(db)
  const hold = limitHold(usage)

  if (hold) throw new EngineError(holdMessage(hold), 409)
}

export async function ensureHermesAskEnabled(db: OwnerDb): Promise<void> {
  const { data, error } = await db.rpc('mc_tool_switches_get')

  if (error) {
    if (['42883', '42P01', 'PGRST202'].includes(error.code ?? '')) return
    throw new EngineError('Tool switches could not be read. Try again.', 503)
  }

  if (!isToolEnabled('hermes_ask', parseSwitches(data))) {
    throw new EngineError('Ask Hermes is switched off in Tools.', 409)
  }
}

/**
 * Starts a run at once (the inbox switch is off). `answer` is the one-step direct answer; `plan` is
 * today's custom mission (Nash brief, Miku plan) and stays the default, so other callers such as the
 * Suite keep their behaviour.
 */
export async function startRun(db: OwnerDb, prompt: string, mode: HubMode = 'plan'): Promise<RunView> {
  await refuseOverLimit(db)

  const requestId = crypto.randomUUID()
  const source = hubSource(requestId)

  const { data, error } = await db.rpc('mc_mission_apply', {
    p_command: {
      action: 'create',
      requestId,
      template: mode === 'answer' ? DIRECT_ANSWER_TEMPLATE : 'custom_mission',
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

export type HubSettings = { available: boolean; inboxEnabled: boolean }

/**
 * The inbox switch for Ask Hermes. Before the always-on database update is applied the function is
 * missing: `available` is false and the Hub keeps today's path. Any other read failure also keeps the
 * direct path, which works with the switch in either position.
 */
export async function hubSettings(db: OwnerDb): Promise<HubSettings> {
  const { data, error } = await db.rpc('mc_always_on_settings')

  if (error) return { available: !isMissingRpc(error), inboxEnabled: false }

  const settings = data && typeof data === 'object' ? (data as { inboxEnabled?: unknown }) : {}

  return { available: true, inboxEnabled: settings.inboxEnabled === true }
}

export type QueuedAsk = { inboxId: string; notBefore: string | null }

/**
 * Writes the question to the inbox (the switch is on). Returns null when the database says the inbox
 * is off after all, so the route can start the run directly instead.
 */
export async function submitHub(db: OwnerDb, prompt: string, mode: HubMode): Promise<QueuedAsk | null> {
  await refuseOverLimit(db)

  const { data, error } = await db.rpc('mc_inbox_submit_hub', { p_prompt: prompt, p_mode: mode })

  if (error?.code === '42501') return null
  if (isMissingRpc(error)) throw new EngineError(ALWAYS_ON_UNAVAILABLE, 503)
  if (error?.code === '22023') throw new EngineError('That question could not be queued.', 400)
  if (error?.code === 'MC409') throw new EngineError('Too many questions are waiting in the inbox.', 409)
  if (error || !data) throw new EngineError('The inbox is unavailable.', 503)

  return data as QueuedAsk
}

export type InboxItemState = { id: string; status: string; missionId: string | null; note: string | null }

/** What Ask Hermes polls after queueing: the inbox row, and the run once the worker made its mission. */
export async function readInboxRun(db: OwnerDb, inboxId: string): Promise<{ inbox: InboxItemState; run?: RunView }> {
  const { data, error } = await db.rpc('mc_inbox_item', { p_id: inboxId })

  if (error?.code === 'P0002') throw new EngineError('That question was not found.', 404)
  if (isMissingRpc(error)) throw new EngineError(ALWAYS_ON_UNAVAILABLE, 503)
  if (error || !data) throw new EngineError('The inbox is unavailable.', 503)

  const inbox = data as InboxItemState

  if (!inbox.missionId) return { inbox }

  const mission = (await snapshot(db)).missions.find(m => m.id === inbox.missionId)

  return mission ? { inbox, run: toRunView(mission) } : { inbox }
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
