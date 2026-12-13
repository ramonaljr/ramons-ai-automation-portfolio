# Mission Control: always-on build (phases 1 to 5)

This is the build of the "Always-on build plan: Mission Control and Client Desk". Every phase ships
behind a switch in `mc_always_on_settings`, and the old paths keep working until each switch is on.
Nothing here is applied to the live Supabase project, the live n8n instance or the Hermes worker on
the VPS by merging: see "Going live" at the end.

All database functions are `security definer set search_path = ''`, owner functions read
`auth.uid()`, worker functions take `p_key` (the Hermes worker key, checked by
`public.mc_worker_owner`), and intake functions take `p_owner` and `p_credential` (an intake key,
checked against `mc_event_credentials` exactly like `mc_ingest_business_event`). Every jsonb
response uses camelCase keys. Error codes follow the existing convention: `28000` bad credential,
`42501` outside scope / not allowed, `22023` invalid input, `P0002` not found, `MC409` conflict.

## Switches: `mc_always_on_settings`

One row per owner (defaults apply when there is no row).

| Column | Default | Phase | Meaning |
| --- | --- | --- | --- |
| `inbox_enabled` | false | 1 | Ask Hermes, new leads and Error to Incident go through the inbox |
| `hub_batch_seconds` | 20 | 2 | Ask Hermes messages this close together become one run (0 to 300) |
| `email_batch_seconds` | 120 | 2 | Client emails on one thread this close together become one run (0 to 900) |
| `dedup_hours` | 24 | 2 | A repeat of the same thing in this window is skipped (1 to 168) |
| `timers_enabled` | false | 2 | Schedules run from `mc_timers`; the old `mc_schedules` tick stops for this owner |
| `outbox_enabled` | false | 5 | Notifications are queued in `mc_outbox` for the dispatcher |
| `digest_time` | 20:30 | 5 | Daily digest time (local) |
| `timezone` | Asia/Manila | 5 | Time zone for digest and quiet hours |
| `quiet_start`, `quiet_end` | null | 5 | Quiet hours (local); urgent items are held, not dropped |
| `urgent_daily_cap` | 10 | 5 | Most urgent Slack messages per day (1 to 50); the rest go to the digest |
| `muted_until` | null | 5 | "Mute for 2 hours" |

Owner RPCs:

- `mc_always_on_settings()` returns `{inboxEnabled, hubBatchSeconds, emailBatchSeconds, dedupHours,
  timersEnabled, outboxEnabled, digestTime: "20:30", timezone, quietStart: "22:00"|null,
  quietEnd: "07:00"|null, urgentDailyCap, mutedUntil, lastDigestOn}`.
- `mc_always_on_settings_save(p_settings jsonb)` takes any subset of those keys (except
  `lastDigestOn`) and returns the full settings. Turning `timersEnabled` on copies the owner's
  enabled `mc_schedules` rows into `mc_timers` (once) and adds the weekly memory clean-up timer.

## Phase 1: event inbox

### Table `mc_inbox`

`id, owner, source, source_event_id, kind, session_key, summary, payload, status, attempts, note,
mission_id, fingerprint, not_before, batch_id, duplicate_of, received_at, done_at`.

- `source`: `hub | lead | client_email | n8n | incident | crm | support | timer | owner_answer | schedule`
- `kind`: `hub.question | hub.task | lead.received | client_email.received | n8n.failed | timer.fired | owner.answer`
- `status`: `pending | done | skipped | failed`
- `session_key`: `hub`, `engagement:<uuid>`, `lead:<key>`, `mission:<uuid>`, `workflow:<id>`, `thread:<id>`
- unique `(owner, source, source_event_id)`; payload is at most 8 KB; summary 1 to 1,200 characters.

### Intake: `mc_inbox_ingest(p_owner uuid, p_credential text, p_event jsonb) -> jsonb` (anon)

`p_event`: `{kind, eventId, occurredAt, summary, payload}` (payload optional, flat object of
strings of at most 300 characters each). The intake key's source decides which kinds it may send:

| Key source | Kind | Payload keys | Session |
| --- | --- | --- | --- |
| `incident` | `n8n.failed` | `workflowId` (required), `executionId`, `workflowName`, `node` | `workflow:<workflowId>` |
| `crm` | `lead.received` | `leadId`, `email`, `domain`, `company`, `name`, `channel` (one of email, domain, leadId required) | `lead:<domain or email domain or leadId>` |
| `support` | `client_email.received` | `messageId` (required), `threadId` (required), `from`, `subject` | `engagement:<key engagement>` or `thread:<threadId>` |

Returns `{inboxId, status: "pending"|"skipped", duplicate: boolean, duplicateOf: uuid|null}`.
The same `eventId` again returns the first row with `duplicate: true` (`MC409` if its facts differ).

Route: `POST /api/mission-control/inbox` with `Authorization: Bearer <intake key>` and the event as
the body. Answers `202` with the result (`200` when `duplicate`), never calls a model.

### Owner RPCs

- `mc_inbox_snapshot(p_limit integer default 50)` -> `{settings: {...as above}, counts: {pending,
  done, skipped, failed}, items: [{id, source, kind, sessionKey, summary, status, note, attempts,
  missionId, missionTitle, batchId, batchSize, duplicateOf, receivedAt, notBefore, doneAt}]}`
- `mc_inbox_retry(p_id uuid)` -> the item (a `failed` row goes back to `pending`).
- `mc_inbox_item(p_id uuid)` -> `{id, status, missionId, note}` (Ask Hermes polls this).
- `mc_inbox_submit_hub(p_prompt text, p_mode text)` -> `{inboxId, notBefore}`. `p_mode` is
  `answer` (kind `hub.question`) or `plan` (kind `hub.task`). Requires `inbox_enabled`
  (`42501` otherwise).

Route `GET /api/mission-control/inbox` returns the snapshot; `POST` with `{action: "retry", id}`.

### Ask Hermes

`POST /api/mission-control/hub` takes `{action: "ask", prompt, mode?: "answer"|"plan"}`
(default `answer`).

- Inbox off: `answer` creates a mission from the new one-step `direct_answer` template (Nash answers,
  the answer is accepted automatically, the run completes); `plan` keeps today's `custom_mission`
  (Nash brief, Miku plan). Response as today: `201 {run}`.
- Inbox on: the prompt is written with `mc_inbox_submit_hub` and the route answers
  `202 {queued: {inboxId, notBefore}}`. The panel then polls `GET /api/mission-control/hub?inbox=<id>`,
  which returns `{inbox: {id, status, missionId, note}, run?: RunView}` (run once a mission exists).

### Worker: `mc_worker_process_inbox(p_key text, p_limit integer default 10) -> jsonb`

Called by the worker every cycle before it leases steps (a missing function is ignored). It claims
due rows with `for update skip locked` and routes them in one transaction, so a stopped worker loses
nothing: pending rows wait. Returns `{processed, missions: [uuid], joined, skipped, failed}`.

Routing, per group of due rows that share `session_key` and `kind`:

| Kind | Open mission for the session? | Otherwise |
| --- | --- | --- |
| `hub.question` | never joins | one `direct_answer` mission for the whole batch |
| `hub.task` | never joins | one `custom_mission` for the whole batch |
| `n8n.failed` | joins it (`repeat_failure` event) | new `automation_recovery` mission |
| `lead.received` | joins it | new `lead_triage` mission (drafts first outreach, never sends) |
| `client_email.received` | joins it | new `client_reply` mission (drafts a reply, never sends) |
| `timer.fired` | follow-up: new `follow_up` mission; schedule: new mission from the timer's template |
| `owner.answer` | resumes the waiting step (Phase 3) |

"Joins" means a mission event (`event_joined`, or `repeat_failure` for n8n) plus a line appended to
the mission's source context, so its next step sees it. If a step of that mission is leased at that
moment the row's note says "Arrived during a run; added for the next step".

A row that cannot be routed is retried up to 3 times, then `failed` with a note.

New leads: when `inbox_enabled`, a trigger on `cd_leads` (insert, not samples) also writes a
`lead.received` row with `payload.leadId`.

`mc_lead_states()` (owner) -> `{leads: [{leadId, state: "queued"|"drafting"|"draft_ready"|"done"|
"failed", missionId, followUpDue}]}` for the Leads & Pipeline page.

## Phase 2: dedup, batching and follow-up timers

- Dedup: intake rows get a fingerprint (`n8n.failed`: workflow + execution, `lead.received`:
  session, `client_email.received`: message id). A row whose fingerprint matches a `pending` or
  `done` row from the last `dedup_hours` is stored as `skipped` with `duplicate_of`. Hub rows are
  never deduplicated.
- Batching: `not_before` is `received_at + hub_batch_seconds` for hub rows, `+ email_batch_seconds`
  for client emails, and `received_at` for everything else. A group is due when its oldest row's
  `not_before` has passed, and it takes every pending row of the same session and kind. All rows of a
  group share one `batch_id`; the snapshot reports `batchSize` ("merged 4 events").

### Table `mc_timers`

`id, owner, kind (follow_up|schedule), due_at, recurrence (none|daily|weekly), session_key,
template, title, note, payload, status (pending|fired|canceled), created_by (agent|owner|system),
mission_id, fired_count, last_fired_at, created_at, updated_at`.

- `mc_worker_tick_timers(p_key)` -> integer. A due timer writes one `timer.fired` inbox row with
  `source_event_id = <timer id>:<fired_count>` and is updated in the same transaction, so it fires
  once even across a worker restart. Follow-ups become `fired`; schedules move to their next time
  after now. Schedule timers are only ticked when `timers_enabled`; follow-ups always.
- `mc_worker_follow_up(p_key, p_attempt, p_follow_up jsonb {inDays 1..14, note 10..500})` ->
  `{timerId, dueAt}`. At most 3 pending follow-ups per mission.
- Owner: `mc_timers_snapshot()` -> `{timers: [{id, kind, title, note, dueAt, recurrence, status,
  createdBy, missionId, missionTitle, template, firedCount, lastFiredAt}]}`,
  `mc_timer_cancel(p_id)` -> the timer.
- Route `GET /api/mission-control/timers`, `POST {action: "cancel", id}`.

Worker draft: an optional `followUp: {inDays, note}` on a `submitted` draft (not for answer-only,
task, planning or review runs) creates a timer after the step is saved (best effort).

## Phase 3: approvals that pause and resume

- New assignment status `waiting_owner` (never leased; counts as in progress).
- Table `mc_owner_requests`: `id, owner, mission_id, assignment_id, attempt_id, kind
  (question|choose|approve_action), question (<= 500), options (<= 4, each <= 120), context (<= 1,500),
  action_id, status (open|answered|expired|canceled), answer (<= 1,000), answered_at, expires_at
  (7 days), created_at`.
- `mc_worker_ask_owner(p_key, p_attempt, p_request jsonb {question, options?, context?, draft?})`
  ends the current attempt (`submitted`), puts the step in `waiting_owner`, keeps `draft` as the step's
  saved artifact and opens a request. Returns `{requestId}`; refuses when the step already asked 2
  questions (`MC409`).
- `mc_owner_answer(p_request uuid, p_answer text)` (owner) saves the answer and writes an
  `owner.answer` inbox row (session `mission:<id>`). Processing it moves the step to `returned` with
  a `return` event whose note carries the question and answer, so the next attempt receives the saved
  draft as `previousDraft` and the answer as `reviewFeedback`. Works with the inbox switch off too
  (the row is written regardless; the worker routes it).
- A decision on an `mc_actions` row (verified, rejected, revision requested) closes its open
  `approve_action` request and writes a done `owner.answer` row to the inbox for the record. The
  existing action path is unchanged; n8n still runs actions with its own credentials.
- `mc_waiting_on_you()` (owner) -> `{count, items: [{kind: "question"|"action"|"review", id,
  missionId, missionTitle, engagementId, client, title, question, options, context, assignee,
  actionType, createdAt, expiresAt}]}`: open requests, pending actions and submitted steps waiting for
  review, oldest first.
- Routes: `GET /api/mission-control/waiting`, `POST {action: "answer", requestId, answer}`.

Worker draft: `{"status":"ask_owner","ask":{"question":"...","options":["...","..."],"context":"..."},"text":"<draft so far, optional>"}`
on ordinary steps (not answer-only, task, planning, consult or review runs). The run ends with outcome
`waiting_owner`.

## Phase 4: memory in layers

- `mc_owner_rules`: `id, owner, content (1..500), position, enabled, created_at, updated_at`. Only
  the owner edits them: `mc_owner_rule_apply(p_command jsonb)` with `{action: "add", content}`,
  `{action: "update", id, content?, enabled?}`, `{action: "delete", id}`, `{action: "move", id,
  position}`; returns the layers snapshot.
- `mc_reported`: `id, owner, session_key, fingerprint, summary (<= 200), channel, mission_id,
  reported_at`, kept 14 days. Written when an outbox row is sent.
- `mc_mission_progress`: `mission_id (pk), owner, done, remaining, next_step, assignment_id,
  attempt_id, updated_at`.
- `mc_worker_layered_context(p_key, p_attempt)` -> `{rules: [string], index: [{client, project,
  engagementId, notes}], reported: [{summary, channel, at}], memories: [{kind, content, scope}],
  progress: {done, remaining, nextStep, updatedAt}|null}` or null. Order and budgets: rules 2,000
  characters, index 800, reported 1,500, memories 4,000, progress 1,500. Rules, index and reported come
  first and do not depend on the step, so the prompt prefix stays identical between runs.
- `mc_worker_progress(p_key, p_attempt, p_progress jsonb {done, remaining, nextStep})` -> boolean.
- `mc_memory_layers()` (owner) -> `{rules: [{id, content, position, enabled, updatedAt}], index,
  reported: [{summary, channel, sessionKey, missionId, at}], progress: [{missionId, missionTitle,
  done, remaining, nextStep, updatedAt}]}`.
- Weekly clean-up: turning timers on adds a Sunday timer for the `memory_cleanup` template (Erwin
  reviews memories and proposes merges or archives as a draft for review; nothing is edited).
- Routes: `GET /api/mission-control/memory-layers`, `POST` with a rule command.

Worker: calls `layered_context` and falls back to `memory_context` when the function is missing.
An optional `progress: {done, remaining, nextStep}` on a submitted or blocked draft is saved with
`mc_worker_progress` (best effort).

## Phase 5: outbox and pacing

- `mc_outbox`: `id, owner, audience (owner|client), channel (dashboard|slack|email_draft),
  session_key, mission_id, action_id, priority (urgent|normal|low), title (<= 160), body (<= 2,000),
  dedupe_key, day, status (queued|sent|held|failed|canceled), send_after, attempts, claim_token,
  claimed_at, sent_at, error, created_at`. Unique `(owner, dedupe_key, day)`: the same item queued
  twice in a day is one row.
- Rows are only written when `outbox_enabled`. Sources: a routed `n8n.failed` (urgent), a new owner
  request (normal; urgent when it expires within 24 hours), a mission whose last step is submitted
  for review (normal), a worker `notify` block, and an approved `email_draft` action (audience
  client, channel email_draft, recorded as sent: the Gmail draft workflow already made the draft).
  Low items are dashboard only and are recorded as sent at once.
- Dispatcher RPCs (anon, intake key with source `outbox`):
  - `mc_outbox_claim(p_owner, p_credential, p_mode text)`: `urgent` returns queued urgent rows that
    are due, outside quiet hours, not muted and under the daily cap (over the cap they become `held`
    for the digest). `digest` returns every queued normal and held row once the local time has passed
    `digest_time` and no digest went out today. Returns `{claimToken, mode, items: [{id, priority,
    title, body, missionId, createdAt}]}`.
  - `mc_outbox_mark(p_owner, p_credential, p_claim uuid, p_ids uuid[], p_status text, p_error text)`:
    `sent` (writes `mc_reported`; a digest also sets `last_digest_on`) or `failed` (retry; the third
    failure marks the row `failed` and writes an `n8n.failed` inbox row for the dispatcher).
  - Route: `POST /api/mission-control/outbox/dispatch` with the bearer key and
    `{action: "claim", mode}` or `{action: "mark", claimToken, ids, status, error?}`.
- Owner: `mc_outbox_snapshot()` -> `{settings, today: {queued, held, sent, failed}, items: [...today
  and failed], week: {sent, actedOn}}`, `mc_outbox_mute(p_minutes integer)` (0 unmutes),
  `mc_outbox_cancel(p_id)`. Routes: `GET /api/mission-control/outbox`, `POST {action: "mute",
  minutes}` or `{action: "cancel", id}`; settings through `/api/mission-control/always-on`.
- Worker: an optional `notify: {priority: "urgent"|"normal"|"low", title, body}` on a submitted
  draft calls `mc_worker_outbox(p_key, p_attempt, p_item)`. A final step (`final_report` or `answer`)
  without `notify` calls it with `null`, which logs "nothing to send" on the mission. Every run then
  ends in an outbox row, a logged "nothing to send" or a Waiting on you card.
- n8n: `integrations/n8n/mission-control/outbox-dispatcher-v1.json`, every 5 minutes: claim urgent,
  post each to Slack, mark sent or failed; then claim digest and post one message. Imported
  inactive; it needs the outbox intake key and the Slack credential.

## Going live (Ramon's yes needed for each)

1. Apply the migrations in timestamp order to the live Supabase project.
2. Recreate the Hermes worker container on the VPS with the new `worker.mjs`.
3. Create an intake key with source `outbox` (Mission Control, Settings, Intake keys).
4. Import and switch on the n8n Outbox dispatcher; point Error to Incident at
   `/api/mission-control/inbox` with `kind: "n8n.failed"` (file `n8n-error-to-incident-v2.json`).
5. Turn the switches on one at a time in Mission Control, Settings, Always-on, and run each phase's
   done-check from the plan.
