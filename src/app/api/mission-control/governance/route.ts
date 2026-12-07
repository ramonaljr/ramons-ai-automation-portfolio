import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import { emptyGovernance, governanceCommandSchema, parseGovernance } from '@/lib/mission-control/governance'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The policy matrix, the last seven days of violations, pending reviews and engaged kill switches.
// Owner only. The migration may not be applied yet; the section then stays hidden.
export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const { data, error } = await access.db.rpc('mc_governance')

  if (error) return privateJson({ ...emptyGovernance(), available: false })

  return privateJson(parseGovernance(data))
}

// The one setting: how many violations in 24 hours pause an agent. The database checks the range.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 2_000)

    if ('response' in read) return read.response
    const command = governanceCommandSchema.safeParse(read.body)

    if (!command.success || command.data.action !== 'set_threshold') {
      return privateJson({ error: 'Supply a valid governance command.' }, 400)
    }

    const { data, error } = await access.db.rpc('mc_governance_settings_save', { p_threshold: command.data.threshold })

    if (error) return agentRpcFailure(error, 'Governance is unavailable.')
    if (!data) return privateJson({ error: 'Governance is unavailable.' }, 503)

    return privateJson({ result: data })
  } catch {
    return privateJson({ error: 'Governance is unavailable.' }, 503)
  }
}
