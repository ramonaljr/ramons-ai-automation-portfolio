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

### Always-on (event inbox and outbox)
| File | Trigger | Sends to | Mission Control switch to turn on first |
| :--- | :--- | :--- | :--- |
| `outbox-dispatcher-v1.json` | Schedule, every 5 minutes | `POST /api/mission-control/outbox/dispatch`, then Slack | **Outbox** (`outboxEnabled`) |
| `n8n-error-to-incident-v2.json` | n8n Error Trigger | `POST /api/mission-control/inbox` (`kind: n8n.failed`) | **Inbox** (`inboxEnabled`) |
| `client-email-to-inbox-v1.json` (optional) | Gmail trigger on the `Clients` label | `POST /api/mission-control/inbox` (`kind: client_email.received`) | **Inbox** (`inboxEnabled`) |

See section 5, Always-on workflows, for what each one does, its credentials and how to switch it on.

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
- `N8N_BASE_URL` (base URL of your n8n instance, e.g. `https://n8n.ramonvallejera.com`, without trailing slash)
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
| **Mission Control Outbound Webhook Auth** | Header Auth (`X-Portfolio-Key` matching `N8N_WEBHOOK_KEY`) | All outbound `Mission action` webhook nodes (`kickoff-v3`, `gmail-draft-v1`, `qbo-stripe-invoice-v1`, `airtable-apollo-crm-v1`, `google-drive-sheets-v1`, `slack-executive-alerts-v1`, `pandadoc-esign-v1`) |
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

## 5. Always-on workflows

These three come with the Mission Control always-on build (`docs/mission-control/always-on.md`). All three ship inactive. Each one reads the Mission Control address from the n8n variable `MISSION_CONTROL_BASE_URL`, the same way `n8n-error-to-incident-v1.json` does: set it to `https://ramonvallejera.com` (no trailing slash). If your n8n blocks `$env` in nodes, put the address in place of `CONFIGURE_MISSION_CONTROL_BASE_URL` (dispatcher) or `https://CONFIGURE_OWNER_BASE_URL` (the two inbox workflows).

Intake keys are made in Mission Control, **Settings -> Intake keys**. Each key covers one source and is shown once. In n8n, save it as a **Bearer Auth** credential; nothing in these files holds a key.

### Outbox dispatcher (`outbox-dispatcher-v1.json`)

What it does, every 5 minutes:
1. Checks that `MISSION_CONTROL_BASE_URL` and `SLACK_CHANNEL_ID` are set. If not, the run stops before anything is claimed.
2. Claims urgent items (`{action: "claim", mode: "urgent"}`) and posts each one to Slack as its own message, with a link back to Mission Control.
3. Marks the items Slack accepted as `sent`, and every other item as `failed` with a short reason (Slack's error, a network error or no answer). The Slack nodes continue on error, so a failed post always reaches the mark step. Mission Control retries a failed item, and after the third failure it marks it failed and opens an `n8n.failed` inbox row.
4. Claims the digest (`mode: "digest"`). Mission Control only hands it out once a day, after the digest time. If there are items, it posts **one** message: a title line, one bullet per item (at most 40) and "+N more in Mission Control", then marks all of them sent or failed.

Text written by agents is escaped for Slack, so an item can't ping `@channel` or disguise a link. If a claim or a mark call itself fails, the run stops with an error (your Error workflow sees it); claimed items are never dropped without a mark.

Credentials and settings:
| Node | Credential | Notes |
| :--- | :--- | :--- |
| `Claim urgent`, `Claim digest`, `Mark urgent`, `Mark digest` | Bearer Auth `Mission Control Outbox Intake Bearer` (`CONFIGURE_MISSION_CONTROL_OUTBOX_BEARER_CREDENTIAL_ID`) | An intake key with source **outbox** |
| `Post urgent to Slack`, `Post digest to Slack` | Slack API (`CONFIGURE_SLACK_CREDENTIAL_ID`), the same credential as `slack-executive-alerts-v1.json` | Channel from the n8n variable `SLACK_CHANNEL_ID`, as in the Slack executive alerts workflow |

The Slack executive alerts workflow is an approved-action webhook that checks `/actions/authorize` with an operation id, so the dispatcher posts directly with the same credential and channel instead of calling it.

To switch it on: apply the always-on migrations, create the outbox intake key, bind both credentials, set the two variables, turn on **Outbox** in Mission Control, **Settings -> Always-on**, then activate the workflow. With the Outbox switch off nothing is queued, so the dispatcher simply finds nothing to send.

### Error to Incident v2 (`n8n-error-to-incident-v2.json`)

Same trigger and the same redaction as v1, but it sends the inbox event shape to `/api/mission-control/inbox`:
```json
{
  "kind": "n8n.failed",
  "eventId": "n8n-exec:<executionId>",
  "occurredAt": "<now, ISO>",
  "summary": "Workflow failed: <name> (exec <id>) at <node> — <redacted error>",
  "payload": { "workflowId": "...", "executionId": "...", "workflowName": "...", "node": "..." }
}
```
The same failure sent twice is one inbox row (same `eventId`), so the send step retries up to 3 times.

Credential: Bearer Auth `Mission Control Incident Intake Bearer` (`CONFIGURE_MISSION_CONTROL_INCIDENT_BEARER_CREDENTIAL_ID`), an intake key with source **incident** (the key v1 uses works).

To switch it on: turn on **Inbox** in Mission Control first, import v2, bind the credential, activate it, and set it as the **Error Workflow** of your production workflows in place of v1. Keep v1 for any instance where the inbox is still off; v1 is unchanged.

### Client email to inbox (`client-email-to-inbox-v1.json`, optional)

Polls Gmail every minute for new mail matching `label:Clients -from:me` (change `Clients` to your label name in the trigger's search) and sends one inbox event per message:
`{kind: "client_email.received", eventId: "gmail:<messageId>", occurredAt, summary: "Email from <from>: <subject>" (at most 1,200 characters), payload: {messageId, threadId, from, subject}}`.
Only the sender and subject leave n8n: never the body, the snippet or attachments. Mission Control drafts a reply for review; nothing is sent to the client without an approved action.

Credentials: Gmail OAuth2 (`CONFIGURE_GMAIL_CREDENTIAL_ID`) on the trigger, and Bearer Auth `Mission Control Support Intake Bearer` (`CONFIGURE_MISSION_CONTROL_SUPPORT_INTAKE_BEARER_CREDENTIAL_ID`), an intake key with source **support**.

To switch it on: turn on **Inbox** in Mission Control, create the support intake key, bind both credentials, then activate the workflow.
