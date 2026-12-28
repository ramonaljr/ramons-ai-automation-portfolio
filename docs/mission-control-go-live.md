# Mission Control · Day-0 Live Go-Live Runbook

Copy-pasteable cutover sequence for bringing **Tokari Mission Control v2** live across Supabase, VPS `189.31.32.41`, n8n (`https://n8n.ramonvallejera.com`), and Vercel (`https://ramonvallejera.com`).

> [!IMPORTANT]
> Execute these steps in order: **Database → VPS Worker & Profiles → n8n Credentials & Workflows → Vercel Env Vars → 5-Minute Live Smoke Test**.
> Never print `/root/mission-control/worker.env` or any profile `.env` into logs or chat, and **never** run `hermes gateway restart` — only touch `mc-*` profiles and the `mission-control-worker` container.

---

## Step 1 — Supabase Database Push & RPC Smoke Check

Push the 23 migrations spanning `20261208001000` through `20261214000100`:

| Range | Purpose |
| :--- | :--- |
| `20261208001000_mission_control_retire_kickoff_v2.sql` | Retire legacy kickoff v2 |
| `20261209000100` – `20261209000600` | Agent registry, lifecycle, onboarding, worker agents, capabilities/task agents, token capital, governance |
| `20261211000100` – `20261211000800` | Client Desk pipeline, tools & runs, intake keys, subscriptions, suite, outreach note fix, delete/client, agent names & handoff |
| `20261213034152_mission_control_incident_merge.sql` | Incident deduplication / merge |
| `20261213100100` – `20261213100500` | Always-on inbox, batching & timers, approvals, memory, outbox |
| `20261214000100_desk_mc_audit_fixes.sql` | Client Desk & Mission Control audit fixes |

From the repository root:

```bash
# Preview pending migrations first
supabase migration list --linked

# Apply all pending migrations to the linked Supabase project
supabase db push --linked
```

### RPC Smoke Check

Verify core RPC functions exist in `public` using the Supabase SQL Editor (or `psql` against your linked database):

```sql
select routine_name
from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'mc_missions_snapshot',
    'mc_agent_roster',
    'mc_hermes_runtime_snapshot',
    'mc_tool_allowed_record',
    'mc_tool_log_record',
    'mc_inbox_snapshot',
    'mc_outbox_claim',
    'mc_outbox_mark',
    'mc_waiting_on_you',
    'mc_intake_key_create',
    'mc_always_on_settings_save',
    'mc_lead_states',
    'mc_library_snapshot'
  )
order by routine_name;
```

Confirm all 13 RPCs are returned. If any function is missing, re-check `supabase migration list --linked` before proceeding.

---

## Step 2 — VPS `189.31.32.41`: Align Profiles & Recreate Worker

SSH into the VPS and confirm scope (only `/docker/hermes-agent/data/profiles/mc-*` and `/root/mission-control`):

```bash
ssh root@189.31.32.41
```

### 2a. Align `mc-*` profile toolsets (dry run first, then `--apply`)

```bash
# 1. Dry run — inspect every mc-* profile diff against mc-delivery-client-ops
bash /root/mission-control/repo/integrations/hermes/mission-control/align-agent-toolsets.sh

# 2. Apply once diffs look expected (creates timestamped config.yaml.bak-* backups)
bash /root/mission-control/repo/integrations/hermes/mission-control/align-agent-toolsets.sh --apply
```

> [!WARNING]
> **Do NOT run `hermes gateway restart`.** Reload only the `mc-*` profiles using the Hermes reload mechanism so the live `default` and `nash` bots stay uninterrupted.

### 2b. Deploy updated `worker.mjs` (30s idle poll) & recreate `mission-control-worker`

Sync the latest `integrations/hermes/mission-control/worker.mjs` (which sets `idleDelayMs = 30_000` so the worker never trips the widened 120s stale window), then recreate **only** the `mission-control-worker` container:

```bash
# Verify idleDelayMs is 30_000 in the deployed worker.mjs
grep -n "idleDelayMs" /root/mission-control/repo/integrations/hermes/mission-control/worker.mjs

# Recreate only mission-control-worker using your existing compose/run unit
docker compose -f /root/mission-control/docker-compose.yml up -d --force-recreate mission-control-worker
# (Or if run standalone, restart with the same --env-file /root/mission-control/worker.env flags)

# Confirm container is up and logs are clean
docker ps --filter name=mission-control-worker
docker logs --tail 30 mission-control-worker
```

### 2c. Run onboarding probe (`10/10` passed)

```bash
docker exec mission-control-worker node integrations/hermes/mission-control/worker.mjs --check --report
```

Confirm:
- Every one of the 10 `mc-*` profiles reports `"reachable": true`, `"toolsetsOk": true`, `"toolPolicyOk": true`, `"allowlistMatches": true`, and `"passed": true` (**10/10 passed**).
- `output.reported` confirms the check results were posted back to Mission Control (so Settings / topbar Hermes pill reflect real status, and failing profile count is `0`).

---

## Step 3 — n8n Setup (`https://n8n.ramonvallejera.com`)

### 3a. Verify n8n Variables & Outbound Header Auth

In n8n (**Settings → Variables** or process environment):
- `MISSION_CONTROL_BASE_URL` = `https://ramonvallejera.com` (no trailing slash)
- `SLACK_CHANNEL_ID` = target executive alerts channel ID (required for `outbox-dispatcher-v1`)
- Optional connector defaults if omitted per action: `QBO_REALM_ID`, `AIRTABLE_BASE_ID`, `AIRTABLE_TABLE_ID`, `GOOGLE_DRIVE_PARENT_FOLDER_ID`, `GOOGLE_SHEET_ID`

Verify the outbound Header Auth credential on all Mission Control outbound webhook nodes (`kickoff-v3`, `gmail-draft-v1`, `qbo-stripe-invoice-v1`, `airtable-apollo-crm-v1`, `google-drive-sheets-v1`, `slack-executive-alerts-v1`, `pandadoc-esign-v1`):
- **Credential Type:** Header Auth
- **Header Name:** `X-Portfolio-Key` *(exact match to `src/lib/n8n.ts`)*
- **Header Value:** exact value of `N8N_WEBHOOK_KEY` configured in Vercel

### 3b. Read VPS secrets locally & bind Agent Tools credentials

Inspect secrets in your own terminal without pasting them into chat:

```bash
ssh root@189.31.32.41 'cat /root/mission-control/secrets/tool-log.key'
ssh root@189.31.32.41 'cat /root/mission-control/secrets/agent-tools-mcp.token'
```

1. **Header Auth** credential named **`Mission Control Tool Log Key`**:
   - Header Name: `x-mc-tool-log-key`
   - Value: contents of `/root/mission-control/secrets/tool-log.key`
   - Import `integrations/n8n/mission-control/agent-tools-runner-v1.json` **first**, and bind this credential on both **Log tool call** and **Check capability** nodes. Save and note the runner workflow ID.
2. **Bearer Auth** credential named **`Mission Control Agent Tools Bearer`**:
   - Token: contents of `/root/mission-control/secrets/agent-tools-mcp.token`
   - Import `integrations/n8n/mission-control/agent-tools-mcp-v1.json`, set the runner workflow ID on all 10 tool nodes, and bind this Bearer Auth credential on the **Agent Tools MCP Server** trigger. Save.

### 3c. Create Intake Keys in Mission Control Integrations

In Mission Control → **Integrations → Intake keys**:
1. Create an **`outbox`** intake key (shown once). Save it in n8n as **Bearer Auth** credential **`Mission Control Outbox Intake Bearer`** and bind on `Claim urgent`, `Claim digest`, `Mark urgent`, `Mark digest` in `outbox-dispatcher-v1.json` (plus bind your Slack API credential on `Post urgent to Slack` and `Post digest to Slack`).
2. Create an **`incident`** intake key (shown once). Save it in n8n as **Bearer Auth** credential **`Mission Control Incident Intake Bearer`** and bind on `n8n-error-to-incident-v2.json`.
3. *(Optional)* Create a **`support`** intake key if enabling `client-email-to-inbox-v1.json`.

### 3d. Activate Workflows & Switch Tool Policy

1. In n8n, toggle **Active**:
   - `agent-tools-runner-v1` (sub-workflow; stays callable by MCP)
   - `agent-tools-mcp-v1` (endpoint: `https://n8n.ramonvallejera.com/mcp/mission-control-agent-tools`)
   - `outbox-dispatcher-v1` (turn on **Outbox** in Mission Control **Settings → Always-on** first)
   - `n8n-error-to-incident-v2` (turn on **Inbox** in Mission Control **Settings → Always-on** first; set as the **Error Workflow** on production workflows)
2. Back on the VPS, attach the MCP server to all `mc-*` profiles:

```bash
ssh root@189.31.32.41

# Dry run first
bash /root/mission-control/repo/integrations/hermes/mission-control/attach-agent-tools.sh --dry-run

# Apply (creates timestamped backups; reads /root/mission-control/secrets/agent-tools-mcp.token)
bash /root/mission-control/repo/integrations/hermes/mission-control/attach-agent-tools.sh
```

3. Update `MISSION_CONTROL_HERMES_TOOL_POLICY=read_safe_write` in `/root/mission-control/worker.env` (edit in place without printing the file), recreate **only** `mission-control-worker`, and re-run the check:

```bash
docker compose -f /root/mission-control/docker-compose.yml up -d --force-recreate mission-control-worker
docker exec mission-control-worker node integrations/hermes/mission-control/worker.mjs --check --report
```

Confirm all **10/10** profiles report `"passed": true` under `read_safe_write`.

---

## Step 4 — Vercel Environment Variables

Set these in **Vercel → Project Settings → Environment Variables** (Production), then trigger a redeploy:

```env
MISSION_CONTROL_MODE=live
MISSION_CONTROL_BASE_URL=https://ramonvallejera.com

# n8n connection & API telemetry (live /api/mission-control/n8n)
N8N_BASE_URL=https://n8n.ramonvallejera.com
N8N_WEBHOOK_KEY=<exact value matching X-Portfolio-Key Header Auth in n8n>
N8N_API_KEY=<n8n personal/service API key with read access to workflows & executions>

# Action dispatch & authorize callback
MISSION_CONTROL_MISSION_ACTIONS_ENABLED=true
MISSION_CONTROL_MULTI_APP_ACTIONS_ENABLED=true
MISSION_CONTROL_KICKOFF_CONTROL_KEY=<64-char hex key>
MISSION_CONTROL_CLICKUP_LIST_ID=<numeric ClickUp list id, if ClickUp kickoff enabled>

# Optional per-connector webhook slug overrides (setting one enables that connector when N8N_WEBHOOK_KEY is set)
MISSION_CONTROL_WEBHOOK_EMAIL_DRAFT=
MISSION_CONTROL_WEBHOOK_INVOICE_DRAFT=
MISSION_CONTROL_WEBHOOK_CRM_UPDATE=
MISSION_CONTROL_WEBHOOK_DRIVE_ARTIFACT=
MISSION_CONTROL_WEBHOOK_SHEET_ROW=
MISSION_CONTROL_WEBHOOK_SLACK_BRIEF=
MISSION_CONTROL_WEBHOOK_CONTRACT_SEND=
```

Also ensure the existing auth/database vars remain set:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `IDEA_OWNER_ID`

---

## Step 5 — 5-Minute Live Smoke Test Checklist

Run through all 11 checks on `https://ramonvallejera.com/dashboards/mission-control` after the Vercel deploy finishes:

- [ ] **1. Shell & Hermes Status:** Topbar pill and sidebar pulse footer read **Connected** (not Stale / Paused / Offline), and switching themes (`Paper`, `Dark`, `Obsidian`) keeps full readability.
- [ ] **2. Ask Hermes Q&A + Plan (`#conversations`):** Send a short `Quick Answer` (`direct_answer`) prompt and confirm live SSE streaming + completion; send a `Plan Mission` (`custom_mission`) prompt and verify the plan link opens in `#workflows`.
- [ ] **3. Governance Kill-Switch Dry Check (`#settings` / Governance):** Open Governance, inspect current policy & kill-switch state, and verify dry-check/toggle controls respond cleanly (restore to active/unpaused if tested).
- [ ] **4. Tool Switches (`#integrations` / Tools):** Verify agent tools show **Connected** (driven by `lastCheck === 'ready'` and `toolsOk !== false`). Toggle one harmless sandbox tool off and back on; verify persistence on reload.
- [ ] **5. Pipeline Kickoff + Deal Mission (`#pipeline`):** Confirm Pipeline loads leads/outreach/clients without duplicate network errors; open a deal-mission trigger (`Lead review` or `Pre-call brief`) and confirm the single shell `CreateMissionModal` opens pre-filled. Test `Start kickoff` navigates to the new mission ID cleanly.
- [ ] **6. Approvals Confirm-Code (`#conversations` → Approvals):** Confirm staged connector actions show channel icons, email preview card, and `Verify / Reconcile` for dispatching/needs-review items; verify high-risk actions (`invoice_draft`, `contract_send`) enforce the expiring 6-character confirm code.
- [ ] **7. Notifications Inline Triage (`#notifications`):** Verify waiting-on-you items render with inline actions and clear immediately when resolved or dismissed.
- [ ] **8. Batched Audit Log (`#audit`):** Confirm recent `mc_tool_calls` load in a single batched request (`GET /api/mission-control/tool-calls?limit=100`) with zero per-mission N+1 waterfall.
- [ ] **9. Workflows Swarm + Replay (`#workflows`):** Open a mission canvas, inspect consult edges (`mc-n8n-edge is-consult`), open the `Consults` inspector tab, and step through Replay playback controls.
- [ ] **10. Prompts `SOUL.md` Briefs (`#prompts`):** Confirm role briefs load from `GET /api/mission-control/roles` (no 404s or missing roles) and "Run in Ask Hermes" routes straight to `#conversations` → Ask Hermes with the prompt pre-filled.
- [ ] **11. Spend, Subscriptions & Live n8n Executions (`#analytics` & `#workflows` / `#integrations`):** Confirm run costs/tokens and subscriptions load, and live n8n workflows + last 20 sanitized executions appear via `GET /api/mission-control/n8n` (no credentials or raw payloads leaked).

### Quick Rollback

If anything fails critically during cutover:
1. Pause dispatch from **Settings → Always-on** (or flip `MISSION_CONTROL_MODE=sample` in Vercel to roll back UI reads without touching data).
2. In n8n, toggle `outbox-dispatcher-v1`, `n8n-error-to-incident-v2`, and `agent-tools-mcp-v1` inactive.
3. On the VPS, revert `MISSION_CONTROL_HERMES_TOOL_POLICY=inference_only` (or restore `*.bak-*` profile configs) and recreate **only** `mission-control-worker`.
