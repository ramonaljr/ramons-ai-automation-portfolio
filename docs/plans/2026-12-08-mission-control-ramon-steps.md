# Mission Control: what is left for Ramon

Date: 2026-12-08. Everything Claude could build without you is merged to `main`: Kickoff v2 retired, agent tools on dedicated n8n nodes, and Phase 7 (agent registry, onboarding, worker agents, task-agent pool, token capital, governance). What remains needs your accounts, your secrets or a date.

## 0. Database migrations (once)

Eight migrations (`20261208001000`, `20261209000100` … `20261209000600`) must be applied to the live Supabase project before the new dashboard sections and worker work. From the repo root: `supabase db push --linked`. Claude then deploys the new `worker.mjs` (dispatch stays paused) and re-imports the agent-tools runner with its new **Check capability** node.

Rule for every secret below: view it on the VPS yourself, so it never enters a chat:

```bash
ssh root@189.31.32.41 'cat /root/mission-control/secrets/<file>'
```

## 1. Agent tools (Gap 1): two credentials, then activate (about 10 minutes)

In n8n (https://n8n.ramonvallejera.com, folder "Mission Control - Private"):

1. **Tool-log key.** Credentials → New → *Header Auth*. Name it `Mission Control Tool Log Key`. Header name `x-mc-tool-log-key`; value = contents of `tool-log.key`. Open **Mission Control · Agent Tools Runner v1** and pick this credential on two nodes: **Log tool call** and **Check capability**. Save.
2. **MCP bearer.** Credentials → New → *Bearer Auth*. Name it `Mission Control Agent Tools Bearer`; token = contents of `agent-tools-mcp.token`. Open **Mission Control · Agent Tools (MCP) v1**, pick it on the **Agent Tools MCP Server** trigger. Save.
3. Optional, **Airtable CRM**: bind an Airtable token on **Airtable CRM search** and fill `MISSION_CONTROL_AIRTABLE_BASE_ID` (`app…`) and `MISSION_CONTROL_AIRTABLE_CRM_TABLE` in the **Validate call** config block. Until then `crm_lookup` answers "not configured"; the other nine tools work.
4. Activate the **MCP** workflow only. The runner stays inactive (it is called as a sub-workflow).
5. Tell Claude "agent tools credentials done". Claude then attaches the MCP server to the ten mc-* profiles (`attach-agent-tools.sh`), switches the worker to `read_safe_write`, runs `--check`, and makes one test call per tool class. Details and rollback: `docs/plans/2026-12-07-agent-tools-go-live.md`.

## 2. Connector credentials (Gap 5)

For each connector you want missions to use, create the credential in n8n and bind it on the matching connector node: Cal.com, Tally, Airtable, Apollo, QuickBooks (**sandbox** company), Stripe (**test** key), PandaDoc (**sandbox**). Leave the workflows inactive and tell Claude which ones are bound; Claude tests each with a fixture, then activates it.

## 3. Vercel clean-up (2 minutes)

Kickoff v2 is retired (the v3 per-mission action flow replaces it). In Vercel → project → Settings → Environment Variables, delete `MISSION_CONTROL_CLICKUP_KICKOFF_ENABLED` from every environment. Nothing reads it any more. The v2 n8n workflow is archived, not deleted, and can be restored from the n8n archive.

## 4. After the ChatGPT reset on 2026-12-12

Dispatch is **paused** and stays paused until then, so no runs can spend.

1. In the dashboard: Mission Control → Settings → **Hermes dispatch limits** → Dispatch = *Accept new leases* → Save.
2. Run each of the 9 templates once with fictional data in the test ClickUp list, plus one custom mission routed by Nash with a consult. Tell Claude when they finish; Claude checks outputs, tool-call logs and capital, and records them in `docs/plans/2026-12-12-mission-control-template-runs.md`.
3. **S8, task-agent pool.** The pool `mc-t-1` … `mc-t-4` exists in the database as *draft*. To bring each one online:
   - Agents → Onboarding: open the pool agent, generate its provisioning pack, and run the pack's command on the VPS (it only creates the missing profile; it never touches `default` or `nash`).
   - Add `MISSION_CONTROL_HERMES_API_KEY_T_1` … `_T_4` to `/root/mission-control/worker.env` yourself (one Hermes API key per pool profile).
   - Tell Claude; Claude restarts only `mission-control-worker`, runs `--check`, and you press **Activate** for each (activation needs a passing check from the last 24 hours).
4. Capabilities: approve each capability you want worker agents (Nash, Miku) to be able to spawn. Auto-accept per capability exists but is off by default; leave it off until you have seen a few spawns.

## 5. Notes

- **Billing label.** The mc-* profiles run on OpenRouter's free tier, so the worker records their billing source as `other` (`MISSION_CONTROL_HERMES_BILLING=other` in `worker.env`). If a profile is ever moved to the ChatGPT login, set `MISSION_CONTROL_HERMES_BILLING_<SLUG>=chatgpt_login`; `openai_api` is the only metered source and is refused for any agent whose *Allow API fallback* switch is off.
- **Paid fallback removed.** The `openai-api` fallback and `OPENAI_API_KEY` were removed from the five original mc-* profiles (backups `*.bak-nofallback-*`), so a free-tier failure blocks the step instead of spending.
- **Governance.** Agents with repeated policy violations (refused tool calls, budget breaches, metered runs) auto-pause; the Agents view has kill switches by kind and department, and a review date per agent. Reviews never retire an agent automatically.
