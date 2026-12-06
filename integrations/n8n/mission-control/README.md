# Mission Control · n8n Connector Workflows (Wave 1 & Wave 2)

Portable n8n workflow exports for Mission Control outbound approved actions and inbound business event intake.
All workflows ship **inactive (`active: false`)**, with `saveDataErrorExecution: "all"`, `saveDataSuccessExecution: "none"`, and `CONFIGURE_*` placeholder credential IDs (no hardcoded secrets).

## Workflow Inventory

### Core Kickoff
| File | Trigger / Webhook Path | Direction | Action / Event |
| :--- | :--- | :--- | :--- |
| `kickoff-v3.json` | `mission-control-kickoff-v3` | Outbound | `clickup_kickoff` (ClickUp task + native checklist) |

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
| `cal-booking-intake-v1.json` | `mission-control-cal-booking-v1` | Inbound | `crm.lead_received` |
| `n8n-error-to-incident-v1.json` | n8n Error Trigger | Inbound | `incident.workflow_failed` (sanitized, secrets redacted) |
| `clickup-milestone-to-billing-v1.json` | `mission-control-clickup-milestone-v1` | Inbound | `clickup.milestone_completed` |

## 1. Environment Variables

### Next.js / Mission Control App
Set these in your deployment environment (`.env.local` or hosting provider):
- `MISSION_CONTROL_BASE_URL` / owner site URL
- `MISSION_CONTROL_MISSION_ACTIONS_ENABLED=true`
- `N8N_WEBHOOK_BASE_URL` (base URL of your n8n `/webhook/` endpoint)
- `N8N_WEBHOOK_KEY` (shared Header Auth secret for outbound Mission Control -> n8n calls)
- `MISSION_CONTROL_KICKOFF_CONTROL_KEY` (64-char hex key for `/api/mission-control/actions/authorize`)
- `MISSION_CONTROL_CLICKUP_LIST_ID` (numeric ClickUp destination list ID)

### n8n Instance
Set this variable in n8n (**Settings -> Variables** or process environment):
- `MISSION_CONTROL_BASE_URL`: e.g. `https://your-mission-control-domain.example` (no trailing slash). Used by all authorize and event-intake HTTP nodes.

## 2. Import Workflows into n8n

1. In n8n, open **Workflows -> Import from File**.
2. Import each JSON from `integrations/n8n/mission-control/`.
3. Verify each imported workflow starts **Inactive**.

## 3. Bind Credentials

Replace every `CONFIGURE_*` placeholder credential and ID before activating:

| Integration | n8n Credential Type | Where to Bind |
| :--- | :--- | :--- |
| **Mission Control Outbound Webhook Auth** | Header Auth (`X-Mission-Control-Key` or configured header matching `N8N_WEBHOOK_KEY`) | All outbound `Mission action` webhook nodes (`kickoff-v3`, `gmail-draft-v1`, `qbo-stripe-invoice-v1`, `airtable-apollo-crm-v1`, `google-drive-sheets-v1`, `slack-executive-alerts-v1`, `pandadoc-esign-v1`) |
| **Mission Control Event Intake** | Bearer Auth (64-char hex event intake credential) | All `Emit *` HTTP Request nodes posting to `/api/mission-control/events` |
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
| **ClickUp** | ClickUp API (`clickUpApi`) + Webhook Header Auth | `kickoff-v3.json`, `clickup-milestone-to-billing-v1.json` |

## 4. Activate & Verify

1. Run the local contract tests before deploying:
   ```bash
   node --test integrations/n8n/mission-control/kickoff.test.mjs \
     integrations/n8n/mission-control/connectors-wave1.test.mjs \
     integrations/n8n/mission-control/connectors-wave2.test.mjs
   ```
2. For `n8n-error-to-incident-v1.json`, set it as the **Error Workflow** in the settings of your production Mission Control workflows.
3. Toggle each workflow **Active** in n8n once its credentials and `MISSION_CONTROL_BASE_URL` are bound.
4. Confirm in Mission Control **Settings -> Connected Apps** that the enabled connectors show as configured.
