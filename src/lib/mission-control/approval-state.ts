import type { EmailDraftCheck } from './email-draft'

// What a pending approval needs before it can go out. One answer for the approvals list, the Overview queue
// and the bulk button, so none of them offers an approval the others would refuse.

export type ApprovalAction = {
  action_type?: string | null
  payload?: unknown
  checklist?: string[]
  destination?: string | null
  list_id?: string | null
  expires_at: string
  emailCheck?: EmailDraftCheck
}

export type ApprovalState = 'ready' | 'confirm' | 'fix' | 'off' | 'expired'

const HIGH_RISK = new Set(['invoice_draft', 'contract_send'])

export const isHighRiskAction = (type: string) => HIGH_RISK.has(type)

function filled(value: unknown) {
  if (typeof value === 'string') return value.trim().length > 0
  if (Array.isArray(value)) return value.length > 0

  return typeof value === 'number' ? Number.isFinite(value) : Boolean(value)
}

/** The details the connector has no default for. A Drive folder or a Slack channel is filled in by n8n. */
export function missingDetails(action: ApprovalAction, defaultList?: string | null): string[] {
  const payload = (
    action.payload && typeof action.payload === 'object' && !Array.isArray(action.payload) ? action.payload : {}
  ) as Record<string, unknown>

  const need = (label: string, ...keys: string[]) => (keys.some(key => filled(payload[key])) ? [] : [label])

  switch (action.action_type || 'clickup_kickoff') {
    case 'clickup_kickoff':
      return [
        ...(filled(payload.checklist) || action.checklist?.length ? [] : ['checklist']),
        ...(action.destination || action.list_id || defaultList ? [] : ['ClickUp list'])
      ]
    case 'invoice_draft':
      return [...need('client', 'client', 'customerId'), ...need('amount', 'amount', 'lineItems')]
    case 'crm_update':
      return [...need('record', 'record', 'recordId'), ...need('stage', 'stage', 'fields')]
    case 'drive_artifact':
      return need('content', 'content')
    case 'sheet_row':
      return need('row', 'row', 'values')
    case 'slack_brief':
      return need('message', 'message', 'text', 'blocks')
    case 'contract_send':
      return need('signer email', 'signerEmail')
    default:
      return []
  }
}

export function approvalState(
  action: ApprovalAction,
  options: { connectorEnabled: boolean; defaultList?: string | null; now: number }
): ApprovalState {
  if (Date.parse(action.expires_at) <= options.now) return 'expired'
  if (!options.connectorEnabled) return 'off'
  if (action.emailCheck ? !action.emailCheck.ready : missingDetails(action, options.defaultList).length > 0) return 'fix'

  return isHighRiskAction(action.action_type || '') ? 'confirm' : 'ready'
}
