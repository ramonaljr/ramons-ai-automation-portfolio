import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'
import { isAssignmentId, parseToolCalls } from '@/lib/mission-control/tool-calls'

export const dynamic = 'force-dynamic'

// Tool calls an agent made for one assignment, newest last. Owner only; arguments are never stored,
// only their digest and a short status detail.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const assignmentId = new URL(request.url).searchParams.get('assignmentId')

  if (!isAssignmentId(assignmentId)) return privateJson({ error: 'Choose an assignment.' }, 400)

  const { data, error } = await access.db.rpc('mc_tool_calls_for_assignment', { p_assignment: assignmentId })

  // The migration may not be applied yet; show an empty list rather than an error.
  if (error) return privateJson({ toolCalls: [], available: false })

  return privateJson({ toolCalls: parseToolCalls(data), available: true })
}
