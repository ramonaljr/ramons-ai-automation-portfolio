import { buildProvisioningPack, parsePackSource } from '@/lib/mission-control/agent-pack'
import { agentPackRequestSchema } from '@/lib/mission-control/agents'
import { agentRpcFailure, readBoundedJson } from '@/lib/mission-control/agent-route'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const unavailable = 'The provisioning pack is unavailable.'

// The provisioning pack for one draft or onboarding agent: a runnable script for the owner to run on
// the Hermes host. It is generated from the saved configuration and has no side effects and no
// secrets; the profile key is generated on the host by the script. The saved configuration comes
// back with it so the wizard can resume.
export async function POST(request: Request) {
  try {
    const access = await getMissionOwner(request)

    if (access.response) return access.response
    const read = await readBoundedJson(request, 1024)

    if ('response' in read) return read.response
    const command = agentPackRequestSchema.safeParse(read.body)

    if (!command.success) return privateJson({ error: 'Supply a valid agent id.' }, 400)

    const { data, error } = await access.db.rpc('mc_agent_pack_source', { p_agent: command.data.agentId })

    if (error) return agentRpcFailure(error, unavailable)
    const source = parsePackSource(data)

    if (!source) return privateJson({ error: unavailable }, 503)

    return privateJson({
      pack: buildProvisioningPack(source),
      draft: {
        slug: source.agent.slug,
        displayName: source.agent.displayName,
        department: source.agent.department,
        instructions: source.instructions,
        toolAllowlist: source.agent.toolAllowlist,
        modelTier: source.agent.modelTier,
        dailyTokenBudget: source.agent.dailyTokenBudget,
        dailyCostBudgetUsd: source.agent.dailyCostBudgetUsd
      }
    })
  } catch {
    return privateJson({ error: unavailable }, 503)
  }
}
