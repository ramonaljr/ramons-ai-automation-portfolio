# Finish the Ideas tab and bring Mission Control live

Reviewed 2026-12-06 against the repo, production Supabase (`nxbfcovozqhxkhuttbtu`), hosted n8n, the VPS (`srv2153036`), Vercel and the live site. This plan sets the order of work for both projects. The design stays in the earlier plans: the Ideas plans of 2026-11-30 and [2026-12-04-mission-control.md](2026-12-04-mission-control.md).

## Where things stand

### Ideas tab

| Area | State |
| --- | --- |
| Features | Largely built: runs list, chat and gate cards, outcome flow with targets gate and scoreboard, reports, pilot results, finalists and decisions, exports. |
| Pause switch, research reuse, token log | Built, reviewed (no serious bugs), 132 worker tests pass. SQL applied to production 2026-12-06. Committed on `ideas/pause-queue`, not merged. |
| Worker | Not running. Last seen 2026-12-02 on version 1. The launch agent (`pnpm ideas:worker:install`) was never installed. |
| Open run | `2026-12-01-get-supplier-invoices-approved-within-2…` waits for a reply at intake since 2026-12-01. |
| Testing | No record of the end-to-end live tests promised by the live-runs, v2 and v3 plans. The dashboard UI has no committed tests (its source is git-ignored), and no CI runs the worker or `idea-gen` tests. The v1 acceptance list in `2026-11-30-idea-generator.md` is unticked. |

### Mission Control

| Area | State |
| --- | --- |
| Code | Merged, deployed, CI green. Signed-out APIs return 401. |
| Database | Dec 4 kickoff migrations applied. All nine Dec 5 migrations pass on a local Postgres and were applied on 2026-12-06: 16 `mc_` tables and 40 `mc_` functions. Supabase stamps its own version numbers, not the file prefixes. |
| n8n | Kickoff v2 is active, calls the site's authorize endpoint before writing, and creates one fixed sample task in list `1301340000012055`. It keeps no execution history. v1 is inactive and must stay off (no authorize step). v3 (24 nodes, dynamic payloads, native checklists, read-back) is not imported. |
| Hermes | VPS runs Hermes 0.23.3 with profiles `default` (Miku) and `nash`, `multiplex_profiles: true`, API server on loopback `8642`. Missing: the three department profiles, the `ramon-mission-control` board, per-profile API keys, the worker and the board bridge. The Mac copy is unconfirmed (Docker stopped). |
| Vercel | 4 of about 20 settings set: `MISSION_CONTROL_CLICKUP_LIST_ID`, `MISSION_CONTROL_KICKOFF_CONTROL_KEY`, `MISSION_CONTROL_CLICKUP_KICKOFF_ENABLED`, `IDEA_OWNER_ID`. |
| Security | The Supabase advisor flags `mc_kickoff_consume_v2` as callable by `anon`. This is by design: the site's authorize route calls it with the public key, and the function requires the secret control key. |

## What the earlier plans missed

1. **Schema before code.** The Dec 5 code shipped without its migrations. A change that needs SQL is now applied and verified on Supabase before its code deploys or its worker restarts. The version 2 Ideas worker idles while looking healthy if started without its SQL.
2. **A check and a rollback for every step.** Listed below.
3. **One Hermes host.** Nash and Miku already run on the VPS. A worker on the Mac stops when the Mac sleeps, so schedules would miss. Recommended: the VPS, with the worker as a small container beside `hermes` (the host has no Node; the container has Node 26).
4. **Evidence of live tests.** Each project gets a short test log in `docs/` so "done" is checkable.
5. **Stale status.** The old status section says v2 still needs enabling; it is active.

## Order of work

### Ideas tab

1. ~~Review the uncommitted work~~ — done; no serious bugs.
2. ~~Apply the SQL~~ — done. Check: `paused` column exists, `claim_idea_run` runs as `service_role` only, the pause switch only touches the caller's own row.
3. ~~Commit on a branch~~ — `ideas/pause-queue`. **Ramon:** merge when ready.
4. **Start the worker** (Ramon): `pnpm ideas:worker:install` so it starts at login. Check: `idea_worker.version` is `2` and `seen_at` updates every few seconds. Rollback: `pnpm ideas:worker:uninstall`.
5. **Answer or cancel** the run waiting since 2026-12-01.
6. **Run the live test list** once and record it in `docs/ideas-live-test-log.md`: a niche outcome run, a client-engagement run, edit a target, report with and without pricing, cancel then retry, pause then resume, n8n import, "my idea" mode.
7. **Add CI** for `pnpm test:worker` and the `idea-gen` Python tests, matching the Mission Control workflow.
8. Optional: show "Queue paused" only when the worker is version 2; skip saved-research reuse after a lost session (token cost only).

### Mission Control

9. ~~Apply the nine migrations~~ — done 2026-12-06. Checked: 16 `mc_` tables and 40 `mc_` functions exist, signed-out APIs still return 401, and the v2 kickoff endpoint still answers.
10. **Hermes on the VPS** (agent can do with Ramon's yes; Ramon does sign-ins):
    - Run `bootstrap.sh` in the `hermes` container to add the three department profiles and the `ramon-mission-control` board.
    - Give each profile its model sign-in and its own `API_SERVER_KEY`, with all API tools disabled.
    - Run the worker and board bridge as a container on loopback. Route the site to the bridge over HTTPS with the session token.
    - Check: `worker.mjs --check` passes; Activity shows a fresh heartbeat.
11. **Keys and settings** (Ramon holds the secrets): add the worker key digest to `mc_worker_keys`; set `HERMES_BASE_URL`, `HERMES_DASHBOARD_SESSION_TOKEN` and `HERMES_KANBAN_BOARD` in Vercel; worker-side variables stay on the VPS.
12. **n8n v3** (Ramon signs in): import inactive; bind Header Auth on "Mission action" and ClickUp on its five HTTP nodes; set the allowed list in "Validate action"; keep payload retention off but turn on error-execution saving for an audit trail.
13. **Two fictional deals** in a test ClickUp list, per [the operations guide](../mission-control-operations.md). Record them in `docs/mission-control-live-test-log.md`. Then set `MISSION_CONTROL_MISSION_ACTIONS_ENABLED`, deactivate v2 and archive v1.

## Progress on 2026-12-06 (later)

- **Ideas:** the version 2 worker runs as a login service and checks in every few seconds. Pause and Resume were tested in the live dashboard. The Dec 1 run is cancelled. CI for the 504 `idea-gen` tests and 132 worker tests is in PR #6, which also fixes `test:worker` on Node 22.
- **Hermes (step 10):** done on the VPS, with Ramon's choice of separate tool-free profiles. `mc-nash`, `mc-miku`, `mc-sales-revenue-ops`, `mc-delivery-client-ops` and `mc-finance-back-office` share the root ChatGPT login, have every tool and plugin off, and each has its own API key. The live `default` and `nash` bots are unchanged. The board `ramon-mission-control` exists. The worker runs as container `mission-control-worker`, its key digest is in `mc_worker_keys`, and all five profiles report `ready`. Supporting code: the profile prefix (PR #7) and Hermes 0.23 toolset parsing (PR #8).
- **n8n (step 12):** v3 is imported inactive as `NwHqo0CsTnuHkFH9`, with "Portfolio Webhook Key" and "ClickUp account" bound and the Kickoffs list `1301340000012055` allowed. Payload retention stays off, as designed.
- **Still open:** the board bridge and the `HERMES_*` Vercel settings need the Hermes Dashboard restarted with a fixed `HERMES_DASHBOARD_SESSION_TOKEN`, which is a separate approved change. Ramon will run the live tests later; after them, activate v3, set `MISSION_CONTROL_MISSION_ACTIONS_ENABLED`, and retire v2 and v1.

## Agent Board live (2026-12-06)

- The Hermes Dashboard gates every API route, so the board bridge now sends a dashboard-only token in `X-Hermes-Session-Token` (PR #9). The Dashboard reads it as `HERMES_DASHBOARD_SESSION_TOKEN=file:/opt/data/secrets/dashboard-session-token` from `/opt/data/.env`; only the `dashboard` s6 service was restarted. Gateways and bots were untouched (same PIDs before and after). Rollback: remove that line, `/command/s6-svc -r /run/service/dashboard`; the old `.env` is at `/root/mission-control/hermes-dotenv.bak`.
- Bridge: container `mission-control-board-bridge` (node:22-alpine, `--network container:hermes`, listens on 0.0.0.0:9130 inside the hermes network only; 9120 is the Webapp's). Config in `/root/mission-control/board-bridge.env` (chmod 600). Traefik routes `https://mc-bridge.ramonvallejera.com` to it; DNS A record added in Vercel.
- Checked: no token or a wrong token gives 401, another board gives 404, the dashboard token is refused at the bridge, the bridge token gives 200.
- Vercel production has `HERMES_BASE_URL`, `HERMES_DASHBOARD_SESSION_TOKEN` (the bridge token, sensitive) and `HERMES_KANBAN_BOARD=ramon-mission-control`. After a redeploy the Agent Board shows a live read-only snapshot (empty until tasks are assigned).
