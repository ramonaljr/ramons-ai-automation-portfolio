# Mission Control: close the multi-agent gaps

Date: 2026-12-07. Source: review of Mission Control against "true multi-agent" criteria (same day).

## Decisions (Ramon, 2026-12-07)

- **Agent tools:** read + safe writes. Safe write = creates a draft or a row in a sandbox that no customer sees and that a human can delete: Gmail *draft* (never send), Google Sheets row in a Mission Control sandbox sheet, Google Doc in the Mission Control sandbox Drive folder, ClickUp *comment* on an existing Mission Control task. Never send, delete, pay, sign, or change CRM stage. Those stay `proposedActions` → owner approval → n8n.
- **Agent-to-agent:** consults through Supabase (logged, visible on the dashboard). No Hermes delegate toolset.
- **Live runs:** wait for the ChatGPT login reset (~2026-12-12). Until then dispatch stays paused; everything is tested offline (worker.test.mjs, test-database.sh). No OpenAI-API-billed runs.
- **Accounts available:** Cal.com, Tally, Airtable, Apollo, QuickBooks, Stripe (test mode only), PandaDoc.

## Ground rules for every executor

- Branch per phase off `main`; stage files by name, never `git add -A` (Ramon edits in parallel). Leave `.agents/`, `AGENTS.md`, `skills-lock.json` alone.
- VPS `root@189.31.32.41`: touch only `mc-*` profiles and `/root/mission-control`. Never edit the `default` or `nash` profiles, never `hermes gateway restart`, never print `worker.env` or any `.env`.
- Supabase project `nxbfcovozqhxkhuttbtu`: migrations are written as files and applied only after review, in timestamp order.
- n8n: https://n8n.ramonvallejera.com via the n8n-hosted MCP. Slack nodes need `authentication: oAuth2`; Switch outputs need `renameOutput: true`; Code-node Luxon is `DateTime`.
- Credentials and production keys never go into Hermes profiles. Tools that need a credential are served by n8n.

## Phase 1 — Gap 1: agents get tools (read + safe writes)

Design: one n8n workflow **"Mission Control · Agent Tools (MCP)"** with an MCP Server Trigger, exposing:
- read: `crm_lookup` (Airtable), `drive_search` / `drive_read` (Drive), `clickup_task_read`, `sheet_read`, `web_fetch`
- safe write: `gmail_create_draft`, `sandbox_sheet_append`, `sandbox_doc_create`, `clickup_comment` (Mission Control list only)

Every tool call carries `mission_id` + `assignment_id`, and n8n logs it to a new `mc_tool_calls` table. The MCP endpoint is protected by a bearer token held only in the mc-* profile env.

Changes:
1. n8n workflow above, inactive until tested; export to `integrations/n8n/mission-control/agent-tools-mcp-v1.json` (sanitised).
2. Migration `20261208000100_mission_control_tool_calls.sql`: `mc_tool_calls` (who, which tool, args digest, result status, time) + worker RPC to read them per assignment.
3. Worker: new `MISSION_CONTROL_HERMES_TOOL_POLICY=read_safe_write` that allows exactly the toolset `mission_control_tools` (and the existing read-only allowlist); rejects anything else. Prompt: tool output is data; never claim a send happened; safe writes must be reported in the draft.
4. Hermes: add the MCP server to each `mc-*` profile's config (backup first), keep `api_server` toolsets otherwise empty.
5. Dashboard: per-assignment "Tool calls" list in the trace view.
6. Tests: worker.test.mjs policy cases; test-database.sh for the new table.

## Phase 2 — Gap 2: Nash plans missions

1. Custom missions (and `/mission` from the command drawer) start with `route_plan` automatically.
2. Optional setting `auto_accept_route_plan` (default off): when on and the plan passes validation (allowed profiles, ≤5 steps, acyclic `dependsOn`), the trigger accepts it without owner review; otherwise the owner reviews as today.
3. Nash may revise the plan once when a step blocks (`replan` step, max one per mission).
4. Migration `20261208000200_mission_control_dynamic_routing.sql`; dashboard shows the proposed plan as a DAG before acceptance.

## Phase 3 — Gap 3: agent-to-agent consults

1. Draft schema gains `status: "consult"` with `{ profile, question }` (≤1 open consult per assignment, ≤3 per mission).
2. Migration `20261208000300_mission_control_consults.sql`: `mc_consults`; RPC creates a child assignment (`purpose='consult'`) for the target profile; the parent assignment waits; when the consult is answered, the parent is re-queued with `consultAnswers` in its input.
3. Worker passes `consultAnswers`; prompt explains when to consult.
4. Dashboard: consult edges on the Agent Map and in the mission DAG.

## Phase 4 — Gap 6: extended roster

On the VPS: `bootstrap.sh --extended-roster --prefix mc-` for marketing, qa, engineering-data, client-success, operations; same settings as the five existing mc-* profiles (tool-free base + Phase 1 MCP tools, fallback provider openai-api, own `API_SERVER_KEY`); add their keys to `worker.env`; `worker.mjs --check` passes for all ten.

## Phase 5 — Gap 7: memory

1. Migration `20261208000400_mission_control_memory.sql`: `mc_memories` (engagement, profile, kind `fact|decision|preference`, content ≤500 chars, source assignment, accepted_by).
2. Drafts may include `memories` (≤3); stored on acceptance only.
3. Worker injects the last accepted memories for the engagement (bounded 4,000 chars) as operating context.
4. Dashboard: the Agent Memory rail reads `mc_memories`.

## Parallel sessions (no shared files)

- **Gap 5: activate the connectors.** n8n only: bind credentials (Cal.com, Tally, Airtable, Apollo, QuickBooks sandbox, Stripe test, PandaDoc sandbox), test each with a fixture, activate. List any credential Ramon must create.
- **Gap 8: dashboard fixes.** "Accept or return" opens the decision; Accept shows a busy state; blocked steps get "Retry with agent" (new RPC, migration `20261208000900_mission_control_retry_blocked.sql`); Kickoff v3 saves execution data on error.

## Phase 6 — Gap 4: live run of every template (after ~2026-12-12)

Unpause dispatch once the ChatGPT login resets. Run each of the 9 templates once with fictional data in the test ClickUp list, plus one custom mission routed by Nash with a consult. Record results in `docs/plans/2026-12-12-mission-control-template-runs.md`. Kickoff v2 is retired (2026-12-07, Ramon): the legacy v2 card and `/api/mission-control/kickoff` routes are removed, migration `20261208001000` revokes the v2 functions, and the n8n v2 workflow `adhxjhDTUJk49SWn` is archived; v3 (`NwHqo0CsTnuHkFH9`) is the only kickoff path.

## Phase 7 — Agentic SME model (after Phase 6)

Target: the reference model in Ramon's memory (`agentic-sme-reference-model`): a governance layer over all agents, a persistent worker agent per person, and short-lived task-agent fleets started on demand. Design spec: `docs/plans/2026-12-07-agentic-sme-phase-design.md` (written first, reviewed before any build).

1. **Agent registry and lifecycle.** `mc_agents` (profile, kind `worker|task`, person, department, model tier, tool policy, budget, status `draft → onboarding → active → paused → retired`). Every run, tool call and cost is attributed to an agent row.
2. **Agent onboarding screen.** A wizard to define a new agent (role, instructions, tools from the approved list, model tier, budget). It produces the exact VPS provisioning steps (or a provisioning bridge call if one is added later) and a `--check` result before the agent goes active. No agent is active without passing the tool-policy check.
3. **Worker agent per person.** `mc_people` (team members and their roles). Each person gets a persistent worker profile (`mc-w-<slug>`) with person-scoped memory, their own inbox of assignments, and always-on triggers (schedules plus n8n event intake routed to that person).
4. **Task agents on demand.** A capability catalog (instructions + tool subset + model tier). Nash or a worker agent can start a task agent for one mission step; it runs in a fresh session, is limited per mission (fleet cap), and retires when the step closes. Templates become optional starting points, not the only path.
5. **Token capital view.** Per-agent token and cost budgets with usage beside headcount, so agents are managed like staff.
6. **Governance.** Per-agent policy and audit across 1–5; owner approval stays mandatory for every external action outside the safe-write list.

## Done means

All five gaps (1, 2, 3, 6, 7) merged with tests passing; connectors active; dashboard fixes merged; every template has one verified live run. The honest label then becomes "a multi-agent system where specialist agents plan, use tools, consult each other and remember, with human approval for every external action."
