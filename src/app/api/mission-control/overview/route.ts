import { readHermesOverview } from '@/lib/mission-control/hermes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { missionControlSample } from '@/lib/mission-control/sample'
import type { MissionControlOverview } from '@/lib/mission-control/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const SNAPSHOT_WINDOW_MS = 10 * 60_000
let lastCompleteSnapshot: { connection: string; overview: MissionControlOverview } | undefined

function unavailable(
  status: 'disconnected' | 'error',
  board: MissionControlOverview['board'],
  message: string
): MissionControlOverview {
  return {
    status,
    source: 'unavailable',
    board,
    fetchedAt: null,
    stale: false,
    tasks: [],
    events: [],
    message,
    telemetry: {
      board: 'unavailable',
      taskHistory: 'unavailable',
      runStream: 'unavailable',
      agents: [],
      detailCoverage: { requested: 0, received: 0 }
    }
  }
}

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if ('response' in access) return access.response

  if (process.env.MISSION_CONTROL_MODE === 'sample') {
    lastCompleteSnapshot = undefined

    return privateJson(missionControlSample)
  }

  const baseUrl = process.env.HERMES_BASE_URL
  const token = process.env.HERMES_DASHBOARD_SESSION_TOKEN
  const boardSlug = process.env.HERMES_KANBAN_BOARD
  const boardName = process.env.HERMES_KANBAN_BOARD_NAME ?? 'Ramon AI Automation'
  const board = { slug: boardSlug ?? '', name: boardName }

  if (!baseUrl || !token || !boardSlug) {
    lastCompleteSnapshot = undefined

    return privateJson(unavailable('disconnected', board, 'No Hermes board connection is configured.'))
  }

  const connection = JSON.stringify([access.owner, baseUrl, token, boardSlug, boardName])

  try {
    const overview = await readHermesOverview({ baseUrl, boardSlug, boardName, token })

    if (overview.telemetry?.boardCoverage === 'complete') lastCompleteSnapshot = { connection, overview }

    return privateJson(overview)
  } catch {
    const snapshot = lastCompleteSnapshot?.overview

    if (
      lastCompleteSnapshot?.connection === connection &&
      snapshot?.fetchedAt &&
      snapshot.telemetry &&
      Date.now() - Date.parse(snapshot.fetchedAt) < SNAPSHOT_WINDOW_MS
    ) {
      return privateJson({
        ...snapshot,
        status: 'error',
        stale: true,
        message: 'Hermes is unavailable. Showing the last board snapshot from this server.',
        telemetry: {
          ...snapshot.telemetry,
          board: 'stale',
          agents: snapshot.telemetry.agents.map(agent => ({ ...agent, status: 'unknown', runningTaskIds: [] }))
        }
      } satisfies MissionControlOverview)
    }

    return privateJson(unavailable('error', board, 'Hermes could not be reached or returned an unreadable board.'))
  }
}
