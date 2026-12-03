export const KICKOFF_OPERATION_ID = 'clickup-kickoff-sandbox-v1'
export const KICKOFF_WEBHOOK_PATH = 'mission-control-clickup-kickoff-v2'

const CLAIM_TOKEN = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

export function isKickoffClaimToken(value: unknown): value is string {
  return typeof value === 'string' && CLAIM_TOKEN.test(value)
}

export function kickoffConfiguration() {
  const controlKey = process.env.MISSION_CONTROL_KICKOFF_CONTROL_KEY
  const listId = process.env.MISSION_CONTROL_CLICKUP_LIST_ID

  if (process.env.MISSION_CONTROL_CLICKUP_KICKOFF_ENABLED !== 'true' || !process.env.N8N_WEBHOOK_KEY ||
    !controlKey || !/^[a-f0-9]{64}$/.test(controlKey) || !listId || !/^\d{1,32}$/.test(listId)) {
    return null
  }

  return { controlKey, listId }
}
