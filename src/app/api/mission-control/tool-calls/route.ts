import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { isAssignmentId, parseToolCalls } from '@/lib/mission-control/tool-calls'

export const dynamic = 'force-dynamic'

type ToolCallRow = {
  id: string
  mission_id: string
  assignment_id: string
  profile: string
  tool: string
  args_digest: string
  outcome: string
  detail: string | null
  created_at: string
}

// Tool calls an agent made for one assignment (via ?assignmentId=<uuid>) or batched across the
// owner's recent missions (via ?limit=1..200, default 100). Owner only; arguments are never stored,
// only their digest and a short status detail.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const params = new URL(request.url).searchParams
  const assignmentId = params.get('assignmentId')

  if (assignmentId !== null) {
    if (!isAssignmentId(assignmentId)) return privateJson({ error: 'Choose an assignment.' }, 400)

    const { data, error } = await access.db.rpc('mc_tool_calls_for_assignment', { p_assignment: assignmentId })

    // The migration may not be applied yet; show an empty list rather than an error.
    if (error) return privateJson({ toolCalls: [], available: false })

    return privateJson({ toolCalls: parseToolCalls(data), available: true })
  }

  const rawLimit = Number(params.get('limit') ?? 100)
  const limit = Number.isInteger(rawLimit) ? Math.min(200, Math.max(1, rawLimit)) : 100

  const { data, error } = await access.db
    .from('mc_tool_calls')
    .select('id,mission_id,assignment_id,profile,tool,args_digest,outcome,detail,created_at')
    .eq('owner', access.owner)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error || !Array.isArray(data)) return privateJson({ toolCalls: [], available: false })

  const rows = data as ToolCallRow[]

  const parsed = parseToolCalls(
    rows.map(row => ({
      id: row.id,
      profile: row.profile,
      tool: row.tool,
      argsDigest: row.args_digest,
      outcome: row.outcome,
      detail: row.detail,
      createdAt: row.created_at
    }))
  )

  const byId = new Map(rows.map(row => [row.id, row]))

  const toolCalls = parsed.map(call => {
    const row = byId.get(call.id)

    return {
      ...call,
      missionId: row?.mission_id ?? null,
      assignmentId: row?.assignment_id ?? null
    }
  })

  return privateJson({ toolCalls, available: true })
}
