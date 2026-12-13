import { ruleCommandSchema } from '@/lib/mission-control/always-on'
import { ownerFailure, readOwnerBody } from '@/lib/mission-control/always-on-routes'
import { getMissionOwner, privateJson } from '@/lib/mission-control/owner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Memory in layers: the owner's rules (only the owner edits them), the project index, what was already
// reported and each mission's progress. A rule command answers with the whole snapshot again.

export async function GET(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  try {
    const { data, error } = await access.db.rpc('mc_memory_layers')

    if (error || !data) return ownerFailure(error, { unavailable: 'Memory layers are unavailable.' })

    return privateJson(data)
  } catch {
    return privateJson({ error: 'Memory layers are unavailable.' }, 503)
  }
}

export async function POST(request: Request) {
  const access = await getMissionOwner(request)

  if (access.response) return access.response

  const body = await readOwnerBody(request, 4096)

  if (body.response) return body.response

  const parsed = ruleCommandSchema.safeParse(body.value)

  if (!parsed.success) return privateJson({ error: 'Send a valid rule command (rules are up to 500 characters).' }, 400)

  try {
    const { data, error } = await access.db.rpc('mc_owner_rule_apply', { p_command: parsed.data })

    if (error || !data) {
      return ownerFailure(error, {
        unavailable: 'The rule could not be saved.',
        invalid: 'That rule is not valid.',
        notFound: 'That rule was not found. Refresh and try again.',
        conflict: 'That rule already exists or changed meanwhile.'
      })
    }

    return privateJson(data)
  } catch {
    return privateJson({ error: 'The rule could not be saved.' }, 503)
  }
}
