# Mission Control · n8n Connector Workflows (Wave 1 & Wave 2)

Portable n8n workflow exports for Mission Control outbound approved actions and inbound business event intake.
All workflows ship **inactive (`active: false`)**, with `saveDataErrorExecution: "all"`, `saveDataSuccessExecution: "none"`, and `CONFIGURE_*` placeholder credential IDs (no hardcoded secrets).

## Workflow Inventory

### Core Kickoff
| File | Trigger / Webhook Path | Direction | Action / Event |
| :--- | :--- | :--- | :--- |
| `kickoff-v3.json` | `mission-control-kickoff-v3` | Outbound | `clickup_kickoff` (ClickUp task + native checklist) |

### Agent Tools (MCP)
| File | Trigger | Purpose |
| :--- | :--- | :--- |
| `agent-tools-mcp-v1.json` | MCP Server Trigger `mission-control-agent-tools` (bearer auth) | Exposes ten tools to `mc-*` Hermes profiles: reads `crm_lookup`, `drive_search`, `drive_read`, `clickup_task_read`, `sheet_read`, `web_fetch`; safe writes `gmail_create_draft`, `sandbox_sheet_append`, `sandbox_doc_create`, `clickup_comment` |
| `agent-tools-runner-v1.json` | Execute Workflow (called by each tool node) | Validates arguments, pins writes to the sandbox sheet, sandbox Drive folder and Mission Control ClickUp list, creates drafts only, asks `mc_tool_allowed_record` first so a task agent can only use its capability's tools (the call is refused and logged when the gate is unavailable), and logs every call through `mc_tool_log_insert` |

Apply the capabilities migration (`20261209000400`) before importing this version of the runner: its first node calls `mc_tool_allowed_record` and refuses everything while that function is missing. Import the runner first, then put its workflow id into the ten tool nodes of the MCP workflow. Both ship inactive.

### Wave 1 Connectors
| File | Trigger / Webhook Path | Direction | Action / Event |
| :--- | :--- | :--- | :--- |
| `gmail-draft-v1.json` | `mission-control-gmail-draft-v1` | Outbound | `email_draft` (Gmail draft only, never auto-sends) |
| `qbo-stripe-invoice-v1.json` | `mission-control-qbo-stripe-invoice-v1` + Stripe webhook | Both | `invoice_draft` / `billing.payment_received`, `billing.payment_failed` |
| `airtable-apollo-crm-v1.json` | `mission-control-airtable-apollo-crm-v1` + Apollo/Airtable webhook | Both | `crm_update` / `crm.lead_received`, `crm.deal_won` |
| `google-drive-sheets-v1.json` | `mission-control-google-drive-sheets-v1` | Outbound | `drive_artifact`, `sheet_row` |
| `slack-executive-alerts-v1.json` | `mission-control-slack-executive-v1` | Outbound | `slack_brief` |

### Wave 2 Connectors
| File | Trigger / Webhook Path | Direction | Action / Event |
| :--- | :--- | :--- | :--- |
| `pandadoc-esign-v1.json` | `mission-control-pandadoc-esign-v1` + `mission-control-pandadoc-events-v1` | Both | `contract_send` / `contract.signed` |
| `tally-onboarding-intake-v1.json` | `mission-control-tally-onboarding-v1` | Inbound | `onboarding.form_submitted` |
| `cal-booking-intake-v1.json` | `mission-control-cal-booking-v1` | Inbound | `sales.call_booked` |
| `fireflies-call-intake-v1.json` | `mission-control-fireflies-call-v1` | Inbound | `sales.call_completed` |
| `support-inbox-intake-v1.json` | `mission-control-support-inbox-v1` | Inbound | `support.ticket_received` |
| `n8n-error-to-incident-v1.json` | n8n Error Trigger | Inbound | `incident.workflow_failed` (sanitized, secrets redacted) |
| `clickup-milestone-to-billing-v1.json` | `mission-control-clickup-milestone-v1` | Inbound | `clickup.milestone_completed` |

## Canonical Connector Contracts

### Outbound Dispatch Envelope (`Mission Control -> n8n`)
Every outbound connector accepts the canonical dispatch envelope from `POST /api/mission-control/actions`:
```json
{
  "mode": "dispatch",
  "operationId": "<uuid>",
  "claimToken": "<uuid>",
  "actionType": "email_draft | invoice_draft | crm_update | drive_artifact | sheet_row | slack_brief | contract_send",
  "ownerBaseUrl": "https://your-mission-control-domain.example (ignored by the connectors; they use MISSION_CONTROL_BASE_URL)",
  "listId": "external",
  "title": "Human-readable action title",
  "checklist": [],
  "destination": "optional target identifier",
  "payload": {}
}
```
Canonical `payload` fields by `actionType`:
- `email_draft`: `{ recipient, subject, body, cc?, threadId? }` (also accepts legacy `gmail_draft` / flat `to`, `bodyText`)
- `invoice_draft`: `{ client, amount, description, currency?, customerId?, lineItems?, createStripePaymentLink? }` (also accepts legacy `qbo_stripe_invoice` / `qbo_draft_invoice`)
- `crm_update`: `{ record, stage, baseId?, tableId?, fields? }` (also accepts legacy `airtable_update_deal` / `airtable_update_lead`)
- `drive_artifact`: `{ folder, docTitle, content?, artifactType? }` (falls back to flat `parentFolderId`, `name`)
- `sheet_row`: `{ tab, row, spreadsheetId?, values? }` (falls back to flat `range`, `values`)
- `slack_brief`: `{ channel, message, blocks? }` (falls back to `destination` / `text`; builds Block Kit deep link to `${ownerBaseUrl}/dashboards/mission-control#tasks` when `blocks` is omitted)
- `contract_send`: `{ signerEmail, sowTitle, signerName?, firstName?, lastName?, templateId?, message? }`

### Authorize Callback (`n8n -> POST /api/mission-control/actions/authorize`)
All 7 non-ClickUp connectors send `{ operationId, claimToken, actionType }` using the canonical `actionType`, and require `{ allowed: true }` before writing externally.

### Verified Receipt (`n8n -> Mission Control`)
```json
{
  "status": "verified",
  "operationId": "<uuid>",
  "actionType": "<canonical actionType>",
  "executionId": "<n8n execution id>",
  "receipt": {
    "provider": "gmail | qbo | qbo+stripe | airtable | google_drive | google_sheets | slack | pandadoc",
    "externalId": "<provider resource id>",
    "url": "https://...",
    "summary": "Verified action summary"
  }
}
```

## 1. Environment Variables

### Next.js / Mission Control App
Set these in your deployment environment (`.env.local` or hosting provider):
- `MISSION_CONTROL_BASE_URL` / owner site URL
- `MISSION_CONTROL_MISSION_ACTIONS_ENABLED=true`
- `MISSION_CONTROL_MULTI_APP_ACTIONS_ENABLED=true`
- `N8N_WEBHOOK_BASE_URL` (base URL of your n8n `/webhook/` endpoint)
- `N8N_WEBHOOK_KEY` (shared Header Auth secret for outbound Mission Control -> n8n calls)
- `MISSION_CONTROL_KICKOFF_CONTROL_KEY` (64-char hex key for `/api/mission-control/actions/authorize`)
- `MISSION_CONTROL_CLICKUP_LIST_ID` (numeric ClickUp destination list ID, when ClickUp kickoff is used)

### n8n Instance
Set these variables in n8n (**Settings -> Variables** or process environment):
- `MISSION_CONTROL_BASE_URL`: e.g. `https://your-mission-control-domain.example` (no trailing slash). Used by all authorize and event-intake HTTP nodes. It is required: the connectors ignore any `ownerBaseUrl` sent in the request, so a caller holding the webhook key can't point the approval check at another server. If your n8n blocks `$env` access in nodes, replace `CONFIGURE_MISSION_CONTROL_BASE_URL` in each Validate or Normalize node with your site's address instead.
- Optional connector defaults when omitted from action payloads: `QBO_REALM_ID`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE_ID`, `GOOGLE_DRIVE_PARENT_FOLDER_ID`, `GOOGLE_SHEET_ID`, `SLACK_CHANNEL_ID`.

## 2. Import Workflows into n8n

1. In n8n, open **Workflows -> Import from File**.
2. Import each JSON from `integrations/n8n/mission-control/`.
3. Verify each imported workflow starts **Inactive**.

## 3. Bind Credentials

Replace every `CONFIGURE_*` placeholder credential and ID before activating:

| Integration | n8n Credential Type | Where to Bind |
| :--- | :--- | :--- |
| **Mission Control Outbound Webhook Auth** | Header Auth (`X-Mission-Control-Key` or configured header matching `N8N_WEBHOOK_KEY`) | All outbound `Mission action` webhook nodes (`kickoff-v3`, `gmail-draft-v1`, `qbo-stripe-invoice-v1`, `airtable-apollo-crm-v1`, `google-drive-sheets-v1`, `slack-executive-alerts-v1`, `pandadoc-esign-v1`) |
| **Mission Control Event Intake** | Bearer Auth (64-char hex event intake credential) | All `Emit *` / `Post *` HTTP Request nodes posting to `/api/mission-control/events` |
| **Gmail** | Gmail OAuth2 | `gmail-draft-v1.json` |
| **QuickBooks Online (QBO)** | QuickBooks OAuth2 | `qbo-stripe-invoice-v1.json` |
| **Stripe** | Stripe API / Webhook Secret | `qbo-stripe-invoice-v1.json` |
| **Airtable** | Airtable Personal Access Token | `airtable-apollo-crm-v1.json` |
| **Apollo** | Apollo API Key / Webhook Auth | `airtable-apollo-crm-v1.json` |
| **Google Drive / Google Sheets** | Google Drive OAuth2 & Google Sheets OAuth2 | `google-drive-sheets-v1.json` |
| **Slack** | Slack Bot Token (OAuth2) | `slack-executive-alerts-v1.json` |
| **PandaDoc** | Header Auth (`API-Key <your-pandadoc-key>`) + Webhook Auth; set default `CONFIGURE_PANDADOC_SOW_TEMPLATE_ID` | `pandadoc-esign-v1.json` |
| **Tally** | Webhook Header Auth (`CONFIGURE_TALLY_WEBHOOK_AUTH_CREDENTIAL_ID`) | `tally-onboarding-intake-v1.json` |
| **Cal.com** | Webhook Header Auth (`CONFIGURE_CAL_WEBHOOK_AUTH_CREDENTIAL_ID`) | `cal-booking-intake-v1.json` |
| **Fireflies.ai** | Webhook Header Auth (`CONFIGURE_FIREFLIES_WEBHOOK_AUTH_CREDENTIAL_ID`) | `fireflies-call-intake-v1.json` |
| **Support Inbox** | Webhook Header Auth (`CONFIGURE_SUPPORT_WEBHOOK_AUTH_CREDENTIAL_ID`) | `support-inbox-intake-v1.json` |
| **ClickUp** | ClickUp API (`clickUpApi`) + Webhook Header Auth | `kickoff-v3.json`, `clickup-milestone-to-billing-v1.json` |

## 4. Activate & Verify

1. Run the local contract tests before deploying:
   ```bash
   node --test integrations/n8n/mission-control/*.test.mjs
   ```
2. For `n8n-error-to-incident-v1.json`, set it as the **Error Workflow** in the settings of your production Mission Control workflows.
3. Toggle each workflow **Active** in n8n once its credentials and `MISSION_CONTROL_BASE_URL` are bound.
4. Confirm in Mission Control **Settings -> Connected Apps** that the enabled connectors show as configured.
