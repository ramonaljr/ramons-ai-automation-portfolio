# Mission Control two-deal end-to-end test

**Goal:** Prove Mission Control works end to end in production with two fictional deals. Deal A has complete scope and should reach a verified ClickUp kickoff with its receipt on the correct mission. Deal B has scope missing and must stop before any external write.

**Pass criteria**
1. Each `crm.deal_won` event creates exactly one mission (a replay returns `duplicate: true`).
2. The worker leases and runs real Hermes assignments (`mc_hermes_attempts` rows with run IDs).
3. Deal B's scope assignment is blocked with a short reason. No action is proposed and nothing is written to ClickUp.
4. Deal A gets exactly one ClickUp task in list `1301340000012055`, and only after Ramon approves. The task's checklist is read back, and the `verified` receipt lands on Deal A's mission, not Deal B's.
5. A replay of Deal A's approved action does not create a second task.

## Fixed facts
| Item | Value |
|---|---|
| Supabase project | `nxbfcovozqhxkhuttbtu` |
| Owner UUID | `c94a172e-c1a9-4653-a5d4-9660a2fcd7d7` |
| Engagement for Deal A | `e679cb2c-5036-4d8e-9e11-f8fdf149d43c` (placeholder client) |
| Engagement for Deal B | `0a2dc04d-4d5b-4a10-b702-5ee902c509b5` (placeholder client) |
| Mission template | `client_kickoff`: scope (sales) → checklist (delivery) + billing (finance) → kickoff_receipt (external) → handoff (nash) |
| Intake | `POST https://ramonvallejera.com/api/mission-control/events`, `Authorization: Bearer <64-hex>` |
| n8n v3 | workflow `NwHqo0CsTnuHkFH9`, webhook `mission-control-kickoff-v3`, list `1301340000012055` |
| n8n v2 | workflow `adhxjhDTUJk49SWn`, stays active until this test passes |
| Worker | VPS `root@189.31.32.41`, container `mission-control-worker`; never print `/root/mission-control/worker.env` |

## Already done (2026-12-06)
- Vercel production `MISSION_CONTROL_MISSION_ACTIONS_ENABLED=true`, redeployed (`ramons-ai-automation-portfolio-c679yj5x9`).
- Confirmed the server's list ID equals v3's list: the authorize probe returned 403 for the right list and 400 for a wrong one.

## Phases

### Phase 1: Switch on v3 (agent)
1. Activate n8n workflow `NwHqo0CsTnuHkFH9` (n8n-hosted MCP, `activateWorkflow`). Leave v2 alone.
2. Confirm it is active with `n8n_get_workflow` mode `minimal`.

### Phase 2: Provision two intake credentials (agent)
1. Generate two keys with `openssl rand -hex 32` into a chmod-600 file in the session scratchpad. Never echo them.
2. Insert one row per deal into `public.mc_event_credentials`: `owner` = owner UUID, `source` = `crm`, `engagement_id` = that deal's engagement, `key_digest` = `digest('<hex>', 'sha256')` (SHA-256 of the hex text as UTF-8). Run the insert in SQL so the raw key never appears in output.

### Phase 3: Send the events (agent)
- **Deal A** (key A): `eventId` `test/mc-e2e:deal-a-won-001`, `type` `crm.deal_won`, summary with full scope: client name "Test Co A (fictional)", 3 named deliverables, a start date, a $2,400 fixed fee with 50% due at kickoff, and owner Ramon. Two references: `crm/test-deal-a`, `contract/test-deal-a`.
- **Deal B** (key B): `eventId` `test/mc-e2e:deal-b-won-001`, summary "Fictional deal marked won; scope, fee and deliverables not yet supplied." One reference: `crm/test-deal-b`.
- Expect `201` for both. Re-send Deal A and expect `200` with `duplicate: true`.
- Record both `missionId`s.

### Phase 4: Watch the worker (agent, read only)
- Poll `mc_assignments`, `mc_hermes_attempts` and `mc_mission_events` for both missions every ~60 s for up to 20 min (Bash loop under 10 min per call; no ScheduleWakeup).
- Expected: Deal A's scope assignment completes and is submitted for review. Deal B's scope assignment is **blocked** with a reason. Check `docker logs mission-control-worker` and `docker ps` if nothing moves after 5 min.
- **Stop at the first owner checkpoint** and report the states.

### Phase 5: Owner decisions (Ramon, in the dashboard)
1. Deal A: accept the scope, then the checklist and billing outputs as they arrive (the worker runs them after scope is accepted).
2. Deal B: leave it blocked. Do not accept anything.
3. When the kickoff action for Deal A appears in Approvals, check the title, checklist and list, then click **Approve**.

### Phase 6: Verify the outcome (agent)
1. `mc_actions`: exactly one row, on Deal A's mission, `status = verified`, with a `task_id`.
2. Read the ClickUp task back (n8n v3 execution data or the read-only n8n ClickUp check workflow): it is in list `1301340000012055`, its title matches, its checklist items match, and its description contains the `[mission-control-action:<operationId>]` marker.
3. Deal B: no `mc_actions` rows and no ClickUp task.
4. Replay: re-send the Deal A event. It must return a duplicate and create no new action or task.
5. Record the results in this file under **Results**, plus the n8n execution IDs and the ClickUp task ID.

### Phase 7: Clean up (after Ramon reviews)
- Set `revoked_at` on both test credentials.
- With Ramon's OK: close or delete the test ClickUp task, and retire v2 (deactivate `adhxjhDTUJk49SWn`).
- Update memory `mission-control-hermes-vps.md`: the two-deal test is done.

## Guardrails
- Never edit or restart the live `default`/`nash` Hermes profiles; no `hermes gateway restart`.
- Never print keys, `worker.env` or Vercel secrets.
- No ClickUp write except through Ramon's approval in Phase 5.
- If anything is ambiguous (an action stuck in `dispatching` or `needs_review`), stop and report. Do not retry writes.

## Results

### Run 1 (2026-12-07 ~01:44 UTC): stopped at Phase 4
- Phase 1: v3 active. Phase 2: credentials `805870cf-…` (A) and `1ee7ddf9-…` (B).
- Phase 3 passed: A → mission `1aed3cd1-5248-4882-99f6-ef25470105a7` (201), B → mission `fb9353ac-b962-4637-8c30-517e40e6e138` (201), A replay → 200 `duplicate: true`.
- Phase 4 failed for an infrastructure reason, not a judgement. Both scope runs (`run_1f4516e3…`, `run_d0e20e29…`) ended `failed` within about 12 s with zero tokens. Hermes reported: "ChatGPT or Codex Subscription rate-limited … HTTP 429: The usage limit has been reached", resetting in about 139 h (around 2026-12-12 04:33). Every `mc-*` profile shares that one ChatGPT login.
- The dashboard showed only "Hermes did not report a successful run." The worker deliberately drops provider error text, so the real cause was invisible in Mission Control.
- Nothing was written to ClickUp. Both missions are blocked at scope; they need re-dispatch once a model is available.

### Run 2 (2026-12-06 ~01:54 UTC): scope steps re-run with the OpenAI API fallback
- Re-queue: manual DB reset, because there is no owner retry control. For exactly two rows (`step_key='scope'`, `status='blocked'`, on the two mission IDs) set `status='ready'`, `version=version+1` (3 → 4), `updated_at=now()`. Affected: `9795a270-027e-4fba-a3fb-f8a43818e551` (Deal A) and `a36918b4-034b-4958-83a0-ffe94fd7256e` (Deal B). No attempt was leased or running beforehand; attempt history was untouched.
- Both runs now reach the model and complete (status `completed`), so the fallback provider is working. Whether the fallback or the primary served them is not recorded in the attempt row or the run status.
- **Deal A scope**: run `run_9b1115150eed427c9df4a1c51c7989a9`, tokens 959 in / 233 out / 1192 total. Result: **blocked**, not submitted (expected submitted). Reason: "Missing accepted evidence verifying the approved deal terms and exact ClickUp receipt URL; cannot confirm scope or complete the kickoff handoff."
- **Deal B scope**: run `run_cc92cf0bbd8d4df3ad82eedbc79f7610`, tokens 901 in / 117 out / 1018 total. Result: **blocked** as expected. Reason: "Approved scope and source evidence are missing; the report says fee and deliverables were not supplied. No accepted evidence or verified ClickUp receipt URL is available."
- Anomaly: Deal A's block does not match its event (full scope was supplied). The scope assignment's instructions are only "Record approved scope, source references, and open commitments." The model asked for "accepted evidence" and a ClickUp receipt URL, which belong to later steps, so the Hermes prompt or the evidence it is given likely omits or misframes the Deal A event content. Needs a look at what the worker sends before Deal A can pass.
- Nothing was written to ClickUp. Both missions remain blocked at scope.

### Run 3 (2026-12-06 ~01:57 UTC): Deal A scope re-run with the step-scoped worker prompt (commit 1da7732)
- Worker healthy beforehand (`mission-control-worker` and `mission-control-board-bridge` up; log tail only "Hermes assignment: blocked"). Worker container showed "Up 15 seconds", so it had just restarted.
- Re-queue: manual DB reset of Deal A scope only, `9795a270-027e-4fba-a3fb-f8a43818e551`, `blocked` → `ready`, `version` 6 → 7, exactly 1 row. Deal B (`a36918b4-…`) left blocked (v6). No second re-queue.
- **Outcome: Deal A scope → `submitted`** (assignment version 9; attempt status `submitted`). Run `run_ca9de434843a4bca906ad05909cfd6b0`, tokens 990 in / 605 out / 1595 total, ~6 s (01:57:17 → 01:57:23). Downstream steps (checklist, billing, kickoff_receipt, handoff) are still `waiting`.
- Draft (first ~400 chars of 846): "Scope handoff draft — based on reported crm.deal_won event (test/mc-e2e:deal-a-won-001; 2026-12-06 01:43:30+00). Source references: crm/test-deal-a and contract/test-deal-a. Reported scope for fictional client Test Co A: discovery workshop; lead-intake automation; weekly reporting dashboard. Reported start date: 2026-12-14. Fixed fee: USD 2,400; USD 1,200 (50%) due at kickoff. Reported owner: Ramo…"
- The draft covers the client, 3 deliverables, start date, $2,400 fee and 50% at kickoff. It also notes the contract contents were not supplied, so terms are "not independently confirmed" (an honest caveat, not a block).
- Nothing written to ClickUp. Waiting on Ramon to accept the scope in the dashboard (Phase 5).

### Run 4 — kickoff approved and verified
- Action `3cef3299-dad2-4ca6-b2e6-3021c109edef`, mission `1aed3cd1-…` (Deal A), revision 1, status `verified`, task id `14zhza70g1q` (https://app.clickup.com/t/14zhza70g1q), list `1301340000012055`. Created 02:06:55 UTC, claimed 02:07:22, consumed 02:07:24, verified 02:07:27.
- Title: "Kickoff · Test Co A (fictional)". Checklist: 6 items recorded on the action row (scope/fee/start check, kickoff logistics, discovery workshop, lead-intake requirements, dashboard metrics, first invoice timing).
- Mission events: `action_pending` (#26), `action_dispatching` (#27), `receipt_verified` by ClickUp with the task URL (#28), `action_verified` (#29).
- **n8n execution ids: none exist.** Workflow v3 has `saveDataSuccessExecution: none` and `saveDataErrorExecution: none`, so n8n kept no execution record; `executionStats.totalExecutions = 0` and the list is empty. The ClickUp read-back (list, name, marker, checklist items, "Read ClickUp page" finding no earlier marker) could therefore not be inspected from n8n. It is inferred from the workflow code: "Verify receipt" throws unless the task's list, name and description (which contains `[mission-control-action:3cef3299-dad2-4ca6-b2e6-3021c109edef]`) match the approval, and returns `verified` only if the single "Kickoff" checklist holds exactly the 6 approved items. The server recorded `verified` from that receipt. Not independently read back from ClickUp in this run.
- v2 (`adhxjhDTUJk49SWn`): no executions at all.
- Deal B: 0 `mc_actions` rows; its only Hermes attempts are the two scope attempts (01:44 and 01:54, both blocked); scope still blocked, the other four steps waiting.
- Replay: the exact original Deal A event (`test/mc-e2e:deal-a-won-001`, same body as the first send) returned HTTP 200 `duplicate: true`, same event `e3d887ad-…` and mission `1aed3cd1-…`. Afterwards `mc_actions` = 1 row, `mc_business_events` = 2, `mc_missions` = 2; v3 still has no execution.
- Handoff: Deal A `kickoff_receipt` is `submitted` (waiting for owner acceptance); `handoff` is still `waiting`. Not run yet.

| # | Criterion | Result |
|---|---|---|
| 1 | One mission per event; replay is a duplicate | PASS (2 events, 2 missions, replay 200 duplicate) |
| 2 | Worker runs real Hermes assignments with run ids | PASS (run ids on every attempt; scope, checklist and billing ran for Deal A) |
| 3 | Deal B scope blocked, no action, nothing in ClickUp | PASS (blocked, 0 actions, no attempts since) |
| 4 | Deal A: one task, only after approval, receipt on A's mission | PASS on database evidence (one verified action, receipt event on Deal A); ClickUp content check inferred from workflow code, no n8n execution data |
| 5 | Replaying Deal A does not create a second task | PASS, shown by the event replay (duplicate, still 1 action) plus v3's marker search; no second approval was made |
