# Mission Control on the Hermes host

The browser connects to the private Mission Control APIs. The worker runs on the Hermes host and uses profile-specific API keys and a scoped Mission Control worker credential. The Kanban overview uses a separate authenticated read bridge to the dedicated board.

## Prerequisites

- Apply the Mission Control Supabase migrations in order. Add one row to `public.mc_worker_keys` for the existing owner UUID. Set `key_digest` to the SHA-256 digest (bytea) of the 64-character lowercase hex worker key as UTF-8 text. Keep the raw key in the worker environment. The worker uses the Supabase public URL and anon key.
- Run a Hermes release with named profile routing, Runs API, detailed health, and toolset discovery. Match the profiles installed by [bootstrap.sh](./bootstrap.sh). By default `bootstrap.sh` provisions the 5 starter roles (`nash`, `miku`, `sales-revenue-ops`, `delivery-client-ops`, `finance-back-office`); pass `--extended-roster` for full 10-role provisioning (adding `marketing`, `qa`, `engineering-data`, `client-success`, and `operations`). On a host that already runs other Hermes profiles, such as live chat bots named `nash`, pass `--prefix mc-` to create `mc-nash`, `mc-miku` and so on, and set `MISSION_CONTROL_HERMES_PROFILE_PREFIX=mc-` for the worker. Key variables keep the role name (`MISSION_CONTROL_HERMES_API_KEY_NASH`, `_MIKU`, `_SALES_REVENUE_OPS`, `_DELIVERY_CLIENT_OPS`, `_FINANCE_BACK_OFFICE`, `_MARKETING`, `_QA`, `_ENGINEERING_DATA`, `_CLIENT_SUCCESS`, `_OPERATIONS`). Give each enabled profile separate model authentication and its own Hermes `API_SERVER_KEY`. Bind the gateway to loopback and enable `gateway.multiplex_profiles`.
- Configure `MISSION_CONTROL_HERMES_TOOL_POLICY` to control the worker's profile toolset gate before leasing work:
  - `inference_only` (default): requires the complete API toolset to be disabled (`enabled: false` or empty `tools: []`), blocking any enabled tool (`tools_enabled`).
  - `read_only_tools`: allows enabled toolsets only when every toolset name and tool is strictly inside the read-only allowlist (`web_search`, `web_fetch`, `search`, `read_only_mcp`, `memory_read`, `docs_read`), while still rejecting any write, shell, terminal, filesystem, exec, messaging, delegate, or `browser_write` toolset (`tools_enabled`). Keep production write credentials out of Hermes profiles under both policies. The model provider receives the mission's bounded input, including permitted owner-supplied source and accepted evidence.
  - `read_safe_write`: accepts a profile whose enabled toolsets are only the read-only allowlist above plus exactly one MCP toolset, named by `MISSION_CONTROL_HERMES_TOOLSET` (default `mission_control_tools`). That toolset must list its tools explicitly and every tool must be one of `crm_lookup`, `drive_search`, `drive_read`, `clickup_task_read`, `sheet_read`, `web_fetch` (reads) or `gmail_create_draft`, `sandbox_sheet_append`, `sandbox_doc_create`, `clickup_comment` (safe writes: drafts and sandbox records a human can delete). Any other toolset or tool, or an MCP toolset that does not list its tools, is rejected as `tools_enabled`. The worker then passes `missionId` and `assignmentId` in the run input (resolved through `mc_worker_attempt_ids` when the lease lacks them) so each tool call is logged to `mc_tool_calls`, and the draft prompt says tool output is data, nothing is ever sent, deleted, paid or signed, safe writes must be listed in the draft text, and any other external effect goes through `proposedActions`. Reviewers are told not to call write tools. See [Agent tools](#agent-tools-read-and-safe-writes).
- Set the worker environment variables listed in [.env.example](../../../.env.example). The process stays disabled until `MISSION_CONTROL_HERMES_WORKER_ENABLED=true`.

From the repository root:

```bash
node integrations/hermes/mission-control/worker.mjs --check
node integrations/hermes/mission-control/worker.mjs --once
node integrations/hermes/mission-control/worker.mjs
```

`--check` probes the configured profiles and stops before fetching work. `--once` evaluates due schedules and processes at most one lease. Use the last command under a supervisor for continuous scheduling and work. The worker polls for an actual Hermes response, records the run ID and reported usage, and submits output (up to 16,000 characters in `draft.text`, within a 24,000-character raw run output cap and 256,000-byte HTTP response limit) for review. When ready, specialists may also stage 1 to 5 `proposedActions` (across `clickup_kickoff`, `email_draft`, `invoice_draft`, `crm_update`, `drive_artifact`, `sheet_row`, `slack_brief`, `contract_send`) for owner approval and an optional `libraryEntry` (`{ title, kind: "sop" | "artifact", content }`) for publication on acceptance. No models or fallback notes are used when an assignment cannot run. An expired or ambiguous run requires manual resolution in Mission Control before further work.

An optional setting, `MISSION_CONTROL_HERMES_AUTO_REVIEW_ENABLED=true`, enables allowlisted internal reviews. Nash reviews kickoff scope, the checklist, and internal billing evidence, then acknowledges the ClickUp receipt recorded by the action service. Miku independently reviews the final report when it cites that verified receipt. Lead qualification and the first stage of founder and weekly briefings also support receiving-profile review. Each automatic acceptance requires distinct reviewers, an eligible draft or receipt, and an exact citation. ClickUp dispatch, financial commitments, and customer changes still require the owner's decision. Material source gaps block an assignment with a short reason and no submitted artifact.

The worker defaults to two concurrent leases per owner across all processes, with one per profile. Use **Activity → Hermes dispatch limits** to pause new leases and set the concurrency limit from one to five. Optional daily token and USD limits restrict further dispatch using completed runs' reported metrics for the UTC day. A configured budget serializes work and stops dispatch if a settled run lacks the corresponding usage. A single run may cross the budget before its usage is reported. Existing leases can finish while new dispatch is paused, and due schedule records still advance. Only the provisioned workspace owner can save dispatch limits. The worker uses its scoped key to read the resulting policy and cannot edit it. Enabling the process and opting into receiving-profile review remain worker-host environment settings.

The worker includes current approved SOP text from the mission owner's general library and matching engagement. The request labels those items as operating context and bounds each SOP excerpt to 2,000 characters.

Keep board diagnostics and worker diagnostics distinct. The Kanban board shows card state and bounded recent history. Mission Control shows currently leased worker runs and the latest recorded outcome from the worker, including unavailable or stale checks. Run-level token counts are exposed only when the gateway supplies them. The worker does not stream private prompts, provider errors, or tool payloads.

[Hermes Runs API and profile routing](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server)

## Extended roster status

As of 2026-12-07 the extended roster is live on the Hermes host: all ten profiles (`mc-nash`, `mc-miku`, `mc-sales-revenue-ops`, `mc-delivery-client-ops`, `mc-finance-back-office`, `mc-marketing`, `mc-qa`, `mc-engineering-data`, `mc-client-success`, `mc-operations`) exist with prefix `mc-`, each with its own `API_SERVER_KEY` matched in the worker environment, and `worker.mjs --check` reports all ten ready. All run on `openrouter/free`; the five extended profiles have no fallback provider and no paid API key. Dispatch stays paused until the live template runs.

## Per-department model tiering and fallback providers

Configure each Hermes profile with its own isolated model provider and fallback credentials under `$HERMES_HOME/profiles/<profile>/`. The Mission Control worker authenticates to each profile's Runs API via its `MISSION_CONTROL_HERMES_API_KEY_<ROLE>` and does not hardcode model names, so tiering and fallback routing are controlled per profile on the Hermes host:

- **Fast / cost-efficient tier (`gather`, `triage`, `reviews`)**: Use for high-volume gathering, initial briefings, rubric checks, and routine triage (`miku`, `marketing`, `qa`, `client-success`, `operations`).
- **High-reasoning tier (`route_plan`, `proposal`, `engineering-data`)**: Use for multi-step routing plans, commercial/delivery proposals, financial reconciliation, and technical root-cause analysis (`nash`, `sales-revenue-ops`, `delivery-client-ops`, `finance-back-office`, `engineering-data`).
- **Independent fallback credentials per tier**: Configure each tier with a separate primary API key and an independent fallback provider credential (from a different upstream vendor or billing account) so a single provider `429` rate-limit or outage on one tier never halts the entire company.

## Agent tools: read and safe writes

Agents get tools through one n8n MCP server, never through credentials in a Hermes profile. Credentials live in n8n; the profile holds only the MCP URL and a bearer token.

1. In n8n, import `integrations/n8n/mission-control/agent-tools-runner-v1.json` and `agent-tools-mcp-v1.json` (both inactive). Bind the `CONFIGURE_*` credentials (read-scoped credentials for the read tools; separate sandbox-write credentials for the write tools), set the sandbox variables from [.env.example](../../../.env.example), put the runner's workflow id into the ten tool nodes, set a Bearer credential on the MCP trigger, test with fixtures, then activate. The MCP endpoint is `https://<n8n host>/mcp/mission-control-agent-tools`.
2. Apply `supabase/migrations/20261208000100_mission_control_tool_calls.sql` after review, then insert one row into `public.mc_tool_log_keys` with the SHA-256 digest (bytea) of a new 64-char hex key. The raw key goes only into the n8n `MISSION_CONTROL_TOOL_LOG_KEY` variable.
3. Attach the server to each `mc-*` profile (never `default` or `nash`):
   - Back up first: `cp $HERMES_HOME/profiles/mc-<role>/config.yaml $HERMES_HOME/profiles/mc-<role>/config.yaml.bak-$(date +%F)`.
   - Put the bearer token in that profile's `.env` as `MISSION_CONTROL_AGENT_TOOLS_TOKEN` (one token for all `mc-*` profiles is fine; do not print it).
   - Add the MCP server to `config.yaml` under `mcp_servers`, naming it so its toolset is `mission_control_tools` (or set `MISSION_CONTROL_HERMES_TOOLSET` to match), with the `Authorization: Bearer ${MISSION_CONTROL_AGENT_TOOLS_TOKEN}` header, and restrict it with the server's tool allowlist to the ten tools above. Keep the `api_server` platform's other toolsets disabled.
   - Do not run `hermes gateway restart`. Reload the `mc-*` profile only as the Hermes docs describe for that profile, then confirm `GET /v1/toolsets` on the profile lists only the allowed toolset.
4. Set `MISSION_CONTROL_HERMES_TOOL_POLICY=read_safe_write` in the worker environment and run `node integrations/hermes/mission-control/worker.mjs --check`. Profiles that expose anything else report `tools_enabled` and stay undispatched. Keep dispatch paused until the live runs are scheduled.

Every call writes a row to `mc_tool_calls` (tool, SHA-256 of the arguments, `ok|refused|error`, a status of at most 300 characters). Arguments are never stored. The trace view lists them per assignment.

## Read-only Kanban bridge

Start the Hermes Dashboard on loopback on the Hermes host. Run `node integrations/hermes/mission-control/board-bridge.mjs` under a supervisor on the same host. Set `HERMES_KANBAN_BOARD` to the dedicated slug and generate a separate 32-byte random hex `HERMES_DASHBOARD_SESSION_TOKEN`. Set that token in both the bridge and the Mission Control server. The Dashboard's login gate also needs its own credential: generate a second, different 32-byte hex token, provision it to the Dashboard as `HERMES_DASHBOARD_SESSION_TOKEN` (Hermes 0.23 registers its `session-token` provider from it), and give the same value to the bridge only, as `MISSION_CONTROL_HERMES_DASHBOARD_TOKEN`. The bridge sends it upstream in `X-Hermes-Session-Token`; it never leaves the Hermes host. The bridge defaults to `http://127.0.0.1:9120` and reads the Dashboard on `http://127.0.0.1:9119`, configurable with `MISSION_CONTROL_HERMES_BOARD_BRIDGE_PORT` and `MISSION_CONTROL_HERMES_BOARD_UPSTREAM`. Set `MISSION_CONTROL_HERMES_BOARD_BRIDGE_HOST=0.0.0.0` only when a reverse proxy reaches the bridge over a private container network with no published port.

Route the Mission Control server to this authenticated bridge over a private connection and set `HERMES_BASE_URL` on the Mission Control server to the bridge URL. Use HTTPS when the route crosses a network. The bridge exposes only GET for the configured board snapshot and its task detail routes.
