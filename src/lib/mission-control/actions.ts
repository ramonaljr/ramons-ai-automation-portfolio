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

  /**
   * Whether the n8n workflow behind this webhook is switched on. null when n8n couldn't be asked
   * (no N8N_API_KEY, or n8n didn't answer), so the dashboard says "Not verified" instead of "On".
   */
  n8nActive?: boolean | null

  /** What the dashboard light shows: live, configured but off in n8n, configured but unchecked, or paused here. */
  state?: ConnectorLightState
}

export type ConnectorLightState = 'on' | 'inactive_in_n8n' | 'unverified' | 'paused'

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

export function actionConfiguration(env: Record<string, string | undefined> = process.env) {
  const key = env.MISSION_CONTROL_KICKOFF_CONTROL_KEY
  const rawList = env.MISSION_CONTROL_CLICKUP_LIST_ID?.trim()
  const list = rawList && /^\d{1,32}$/.test(rawList) ? rawList : null

  if (!key || !/^[0-9a-f]{64}$/.test(key)) return null

  const hasWebhookKey = Boolean(env.N8N_WEBHOOK_KEY)
  const clickupEnabled = Boolean(list) && env.MISSION_CONTROL_MISSION_ACTIONS_ENABLED === 'true' && hasWebhookKey
  const multiAppEnabled = getConnectorStatuses(env).some(c => c.actionType !== 'clickup_kickoff' && c.enabled)

  return {
    key,
    list,
    clickupEnabled,
    enabled: clickupEnabled || multiAppEnabled
  }
}

export type OutboundActionBody = {
  mode: 'dispatch' | 'reconcile'
  operationId: string
  claimToken?: string
  actionType: ActionType
  ownerBaseUrl: string
  listId: string
  title: string
  checklist: string[]
  destination?: string
  payload?: Record<string, unknown>
}

export function buildOutboundActionBody(
  action: Pick<MissionAction, 'id' | 'action_type' | 'list_id' | 'title' | 'checklist' | 'destination' | 'payload'>,
  options: {
    mode: 'dispatch' | 'reconcile'
    claimToken?: string
    ownerBaseUrl: string
  }
): OutboundActionBody {
  const actionType: ActionType = action.action_type ?? 'clickup_kickoff'
  const normalizedBaseUrl = options.ownerBaseUrl.trim().replace(/\/+$/, '')

  return {
    mode: options.mode,
    operationId: action.id,
    ...(options.claimToken ? { claimToken: options.claimToken } : {}),
    actionType,
    ownerBaseUrl: normalizedBaseUrl,
    listId: action.list_id,
    title: action.title,
    checklist: Array.isArray(action.checklist) ? action.checklist : [],
    ...(action.destination ? { destination: action.destination } : {}),
    ...(action.payload ? { payload: action.payload } : {})
  }
}

export type ParsedAuthorizePayload =
  | {
      ok: true
      mode: 'clickup'
      actionType: 'clickup_kickoff'
      operationId: string
      claimToken: string
      title: string
      checklist: string[]
      listId: string
    }
  | {
      ok: true
      mode: 'typed'
      actionType: Exclude<ActionType, 'clickup_kickoff'>
      operationId: string
      claimToken: string
    }
  | {
      ok: false
      status: 400 | 503
    }

export function parseAuthorizePayload(input: unknown, clickupListId: string | null): ParsedAuthorizePayload {
  if (
    !isPlainRecord(input) ||
    typeof input.operationId !== 'string' ||
    !uuid.test(input.operationId) ||
    typeof input.claimToken !== 'string' ||
    !uuid.test(input.claimToken)
  ) {
    return { ok: false, status: 400 }
  }

  const rawActionType = input.actionType === undefined ? 'clickup_kickoff' : input.actionType

  if (!isActionType(rawActionType)) {
    return { ok: false, status: 400 }
  }

  if (rawActionType === 'clickup_kickoff') {
    if (!clickupListId) {
      return { ok: false, status: 503 }
    }

    if (
      typeof input.title !== 'string' ||
      !Array.isArray(input.checklist) ||
      input.checklist.some(item => typeof item !== 'string') ||
      input.listId !== clickupListId
    ) {
      return { ok: false, status: 400 }
    }

    return {
      ok: true,
      mode: 'clickup',
      actionType: 'clickup_kickoff',
      operationId: input.operationId,
      claimToken: input.claimToken,
      title: input.title,
      checklist: input.checklist,
      listId: input.listId
    }
  }

  return {
    ok: true,
    mode: 'typed',
    actionType: rawActionType,
    operationId: input.operationId,
    claimToken: input.claimToken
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

/** Webhook paths of the webhook trigger nodes in a list of n8n workflows (the shape n8n's public API returns). */
export function webhookPathsFromWorkflows(workflows: unknown): Set<string> {
  const paths = new Set<string>()

  if (!Array.isArray(workflows)) return paths

  for (const workflow of workflows) {
    const nodes = isPlainRecord(workflow) && Array.isArray(workflow.nodes) ? workflow.nodes : []

    for (const node of nodes) {
      if (!isPlainRecord(node) || node.type !== 'n8n-nodes-base.webhook') continue
      const parameters = isPlainRecord(node.parameters) ? node.parameters : null
      const path = typeof parameters?.path === 'string' ? parameters.path.trim().replace(/^\/+/, '') : ''

      if (path) paths.add(path)
    }
  }

  return paths
}

/**
 * Adds the n8n check to each connector. `activeWebhookPaths` is null when n8n couldn't be asked, which
 * leaves every configured connector "unverified" rather than claiming it is on.
 */
export function applyN8nActivity(connectors: ConnectorStatus[], activeWebhookPaths: Set<string> | null): ConnectorStatus[] {
  return connectors.map(connector => {
    const n8nActive = activeWebhookPaths ? activeWebhookPaths.has(connector.webhook) : null

    const state: ConnectorLightState = !connector.enabled
      ? 'paused'
      : n8nActive === null
        ? 'unverified'
        : n8nActive
          ? 'on'
          : 'inactive_in_n8n'

    return { ...connector, n8nActive, state }
  })
}
