export type MissionAction = {
  id: string
  mission_id: string
  revision: number
  title: string
  checklist: string[]
  list_id: string
  status:
    | 'pending'
    | 'dispatching'
    | 'needs_review'
    | 'verified'
    | 'rejected'
    | 'revision_requested'
    | 'expired'
    | 'failed'
  reason: string | null
  task_id: string | null
  expires_at: string
  updated_at: string
}

export const actionFields = 'id,mission_id,revision,title,checklist,list_id,status,reason,task_id,expires_at,updated_at'
export const actionWebhook = 'mission-control-kickoff-v3'
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function actionConfiguration() {
  const key = process.env.MISSION_CONTROL_KICKOFF_CONTROL_KEY
  const list = process.env.MISSION_CONTROL_CLICKUP_LIST_ID

  if (!key || !/^[0-9a-f]{64}$/.test(key) || !list || !/^\d{1,32}$/.test(list)) return null

  return {
    key,
    list,
    enabled: process.env.MISSION_CONTROL_MISSION_ACTIONS_ENABLED === 'true' && Boolean(process.env.N8N_WEBHOOK_KEY)
  }
}

export function verifiedTask(data: unknown, action: MissionAction, status: 'verified' | 'partial' = 'verified') {
  if (
    !data ||
    typeof data !== 'object' ||
    !('status' in data) ||
    data.status !== status ||
    !('operationId' in data) ||
    data.operationId !== action.id ||
    !('listId' in data) ||
    data.listId !== action.list_id ||
    !('taskId' in data) ||
    typeof data.taskId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(data.taskId)
  )
    return null

  return data.taskId
}
