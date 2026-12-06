export const actionTypes = [
  'clickup_kickoff',
  'email_draft',
  'invoice_draft',
  'crm_update',
  'drive_artifact',
  'sheet_row',
  'slack_brief',
  'contract_send'
] as const
export type ActionType = (typeof actionTypes)[number]

export type ConnectorStatus = {
  actionType: ActionType
  label: string
  app: string
  webhook: string
  enabled: boolean
}

export const ACTION_REGISTRY: Record<
  ActionType,
  {
    label: string
    app: string
    defaultWebhook: string
    envWebhookKey?: string
  }
> = {
  clickup_kickoff: {
    label: 'ClickUp Kickoff',
    app: 'ClickUp',
    defaultWebhook: 'mission-control-kickoff-v3'
  },
  email_draft: {
    label: 'Gmail Draft',
    app: 'Gmail',
    defaultWebhook: 'mission-control-gmail-draft-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_EMAIL_DRAFT'
  },
  invoice_draft: {
    label: 'QBO Invoice Draft',
    app: 'QuickBooks & Stripe',
    defaultWebhook: 'mission-control-qbo-stripe-invoice-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_INVOICE_DRAFT'
  },
  crm_update: {
    label: 'Airtable CRM Update',
    app: 'Airtable & Apollo',
    defaultWebhook: 'mission-control-airtable-apollo-crm-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_CRM_UPDATE'
  },
  drive_artifact: {
    label: 'Google Drive Doc/Folder',
    app: 'Google Drive',
    defaultWebhook: 'mission-control-google-drive-sheets-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_DRIVE_ARTIFACT'
  },
  sheet_row: {
    label: 'Google Sheet Row',
    app: 'Google Sheets',
    defaultWebhook: 'mission-control-google-drive-sheets-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_SHEET_ROW'
  },
  slack_brief: {
    label: 'Slack Brief / Alert',
    app: 'Slack',
    defaultWebhook: 'mission-control-slack-executive-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_SLACK_BRIEF'
  },
  contract_send: {
    label: 'PandaDoc eSign',
    app: 'PandaDoc',
    defaultWebhook: 'mission-control-pandadoc-esign-v1',
    envWebhookKey: 'MISSION_CONTROL_WEBHOOK_CONTRACT_SEND'
  }
}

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
  action_type?: ActionType
  payload?: Record<string, unknown> | null
  destination?: string | null
  execution_id?: string | null
  receipt?: Record<string, unknown> | null
  expires_at: string
  updated_at: string
}

export const legacyActionFields =
  'id,mission_id,revision,title,checklist,list_id,status,reason,task_id,expires_at,updated_at'
export const actionFields =
  'id,mission_id,revision,title,checklist,list_id,status,reason,task_id,action_type,payload,destination,execution_id,receipt,expires_at,updated_at'
export const actionWebhook = 'mission-control-kickoff-v3'
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isActionType(value: unknown): value is ActionType {
  return typeof value === 'string' && (actionTypes as readonly string[]).includes(value)
}

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function parseExecutionId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()

  return trimmed.length >= 1 && trimmed.length <= 128 ? trimmed : null
}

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

export function getConnectorStatuses(env: Record<string, string | undefined> = process.env): ConnectorStatus[] {
  const hasWebhookKey = Boolean(env.N8N_WEBHOOK_KEY)
  const multiAppEnabled = env.MISSION_CONTROL_MULTI_APP_ACTIONS_ENABLED === 'true'

  return actionTypes.map(actionType => {
    const entry = ACTION_REGISTRY[actionType]
    const override = entry.envWebhookKey ? env[entry.envWebhookKey]?.trim() : undefined
    const webhook = override || entry.defaultWebhook
    const enabled =
      actionType === 'clickup_kickoff'
        ? env.MISSION_CONTROL_MISSION_ACTIONS_ENABLED === 'true' && hasWebhookKey
        : hasWebhookKey && (multiAppEnabled || Boolean(override))

    return {
      actionType,
      label: entry.label,
      app: entry.app,
      webhook,
      enabled
    }
  })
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

const receiptIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const receiptIdKeys = [
  'id',
  'taskId',
  'externalId',
  'draftId',
  'invoiceId',
  'recordId',
  'fileId',
  'documentId',
  'envelopeId',
  'messageId'
] as const

export function verifiedConnectorReceipt(data: unknown, action: MissionAction): string | null {
  if (!isPlainRecord(data)) return null
  if (data.status !== 'verified') return null
  if (data.operationId !== action.id) return null
  if (data.actionType !== (action.action_type ?? 'clickup_kickoff')) return null
  if (!isPlainRecord(data.receipt)) return null

  if (typeof data.taskId === 'string' && receiptIdPattern.test(data.taskId)) {
    return data.taskId
  }

  for (const key of receiptIdKeys) {
    const value = data.receipt[key]

    if (typeof value === 'string' && receiptIdPattern.test(value)) {
      return value
    }
  }

  if (typeof data.executionId === 'string' && receiptIdPattern.test(data.executionId)) {
    return data.executionId
  }

  return receiptIdPattern.test(action.id) ? action.id : 'verified'
}
