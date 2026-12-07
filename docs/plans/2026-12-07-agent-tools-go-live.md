# Agent tools go-live (Gap 1)

Date: 2026-12-07. Status: built and imported, **inactive**. Waiting on two credentials from Ramon.

## What is live already

- Supabase: `mc_tool_calls`, `mc_tool_log_insert`, and the header-path wrapper `mc_tool_log_record` (migration `20261208000500`). A tool-log key for the owner is registered (digest only).
- n8n, folder "Mission Control - Private", both inactive and validated (0 errors):
  - `j6uuEsrbovoLI6Mi` **Mission Control · Agent Tools Runner v1**: Supabase URL, anon key, owner, sandbox sheet, sandbox Drive folder and ClickUp list are filled in. Built from dedicated n8n nodes (Airtable, Google Drive, Google Sheets, Gmail, ClickUp, Extract From File); only `web_fetch` (no dedicated node for arbitrary pages) and the Supabase tool log (the Supabase node cannot call an RPC with a custom header) stay on HTTP Request. Bound to the existing Google Drive, Google Sheets, Gmail and ClickUp credentials (the same ones serve reads and safe writes; swap narrower ones in later if wanted). `sandbox_doc_create` uses the Drive node's *Create from text → Google Document*, so no separate Google Docs credential is needed.
  - `y8oQ9gIMpOa0B2hq` **Mission Control · Agent Tools (MCP) v1**: ten tool nodes point at the runner. Endpoint once active: `https://n8n.ramonvallejera.com/mcp/mission-control-agent-tools`.
- VPS: `/root/mission-control/attach-agent-tools.sh` (source in `integrations/hermes/mission-control/`). Dry run passed for all ten mc-* profiles; it has **not** been run for real.
- Secrets on the VPS in `/root/mission-control/secrets/` (dir 700, files 600): `tool-log.key`, `agent-tools-mcp.token`.

## Ramon's steps (n8n UI)

View a secret on the VPS yourself, without it entering any chat: `ssh root@189.31.32.41 'cat /root/mission-control/secrets/<file>'`.

1. **Tool-log key** — create a *Header Auth* credential named `Mission Control Tool Log Key`. Name: `x-mc-tool-log-key`. Value: contents of `tool-log.key`. Bind it on the runner's **Log tool call** node.
2. **MCP bearer** — create a *Bearer Auth* credential named `Mission Control Agent Tools Bearer`. Token: contents of `agent-tools-mcp.token`. Bind it on the MCP workflow's **Agent Tools MCP Server** trigger.
3. Optional: **Airtable** — bind an Airtable token on **Airtable CRM search** and fill `MISSION_CONTROL_AIRTABLE_BASE_ID` (app…) / `_CRM_TABLE` (table id tbl… or name) in the **Validate call** config block. Until then `crm_lookup` refuses with "not configured".
4. Save both workflows; activate the **MCP** workflow only (the runner is called as a sub-workflow and stays inactive).

## Then (Claude, after Ramon says done)

1. `/root/mission-control/attach-agent-tools.sh` (real run; backups `*.bak-<stamp>`).
2. Set `MISSION_CONTROL_HERMES_TOOL_POLICY=read_safe_write` in `worker.env`; restart only `mission-control-worker`.
3. `worker.mjs --check` for all ten profiles.
4. One manual tool call per class (a read, a Gmail draft, a sandbox sheet row, a sandbox doc; the sandbox tab gets headers Time, Mission, Assignment, C1…) against a fixture assignment; confirm rows in `mc_tool_calls`.
5. Dispatch stays paused until the Gap 4 template runs (after the 2026-12-12 reset). Before unpausing, remove or cap the `openai-api` fallback on the original five mc-* profiles.

## Rollback

Deactivate the MCP workflow; restore each profile's `config.yaml.bak-<stamp>` and `.env.bak-<stamp>`; set the tool policy back to `inference_only`; revoke the key with `update public.mc_tool_log_keys set revoked_at = now() where owner = '<owner>'`.
