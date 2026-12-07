# Mission Control Phase 7: Agentic SME model (design spec)

Date: 2026-12-07. Status: design for review. Documentation only; nothing here is built, migrated or provisioned.
Parent plan: `docs/plans/2026-12-07-mission-control-close-gaps.md` (Phase 7, after Phase 6 live runs, ~2026-12-12 onward).

## 0. Target model and how this spec reads it

The reference model (a CLaaS slide Ramon adopted) has four layers:

1. **Manage Intelligence** (governance over every agent): agent onboarding, security and governance, token optimization, lifecycle management. Agents are managed like headcount: "human capital + token capital".
2. **Worker agents**: every employee gets a proactive, always-on, persistent agent.
3. **Task agents**: orchestrated fleets of short-lived capabilities, started by humans or worker agents, acting on business functions (Sales, Marketing, ERP, Finance, HR, Workforce, Systems, Security).
4. **Business functions** the task agents act on.

Mapping to Mission Control today:

| Slide layer | Today | Phase 7 adds |
|---|---|---|
| Manage Intelligence | `mc_worker_keys` dispatch limits, `mc_tool_calls`, owner approval, Runtime Limits panel | registry, onboarding, per-agent budgets, policy and audit views |
| Worker agent | `nash` (Chief of Staff) and `miku` (Executive Partner) are de facto Ramon's persistent agents, but they are shared specialists, not person-scoped | `mc-w-<slug>` per person, person-scoped memory and inbox |
| Task agent | the 8 other fixed role profiles; custom missions route steps to them | capability catalog, ephemeral task-agent sessions with a fleet cap |
| Business functions | `department` text on `mc_assignments`, templates, n8n connectors | department as a first-class, filterable dimension (extend to HR, Workforce, Systems, Security) |

Assumptions to confirm (flagged throughout as **[assumed]**):

- A1 [assumed]. The plan cites a memory note `agentic-sme-reference-model`; it is not in the MEMORY.md index I was given, so this spec works from the task brief alone.
- A2 [assumed]. The deployment stays single-owner (every owner check is `auth.uid() = IDEA_OWNER_ID`; see `src/lib/mission-control/owner.ts`). "Person" therefore does not mean a second login in v1 (see section 3 and the open questions).
- A3 [assumed]. The Hermes Runs API per-profile routing (`/p/<profile>`) and `GET /v1/toolsets` behave as documented in `integrations/hermes/mission-control/README.md`. I have not been able to test against the VPS.

## 1. Cross-cutting findings that shape the design

1. **The roster is hardcoded in four places.** Adding any agent today means a code and migration change, not a data change:
   - `worker.mjs` lines 4-15: the `profiles` map (assignee to profile name), and key lookup `MISSION_CONTROL_HERMES_API_KEY_<NAME>` in `readConfiguration`.
   - `20261206000100_mission_control_reliability_and_retry.sql` ~line 427: `mc_hermes_runtime_snapshot` iterates a literal array of the 10 profiles.
   - `20261207000100_mission_control_agentic_os.sql` lines ~119, ~215, ~283: `mc_mission_apply` validates `departments` against the same literal list; `mc_publish_assignment_library_entry` and `mc_build_swarm_steps` repeat it; `mc_worker_reviewer` hardcodes reviewer pairs.
   - `agent-map-graph.tsx` (`AGENT_ORDER`, `DEPT_CONNECTORS`) and `agents-view.tsx`.
   Phase 7 slice 1 must turn the roster into data (`mc_agents`) and replace every literal list with a lookup. This is the single largest piece of mechanical work and the prerequisite for everything else.
2. **Identity is a text column.** `mc_assignments.assignee` and `mc_hermes_attempts.profile` are free `text`; there is no foreign key. That makes a gentle migration possible: keep the text, add `agent_id uuid` nullable, backfill from the 10 seeds, then validate against the registry.
3. **Budgets are owner-level only.** `mc_worker_keys` holds one `daily_token_budget` and one `daily_cost_budget_usd` for the whole owner; usage is read from `mc_hermes_attempts.usage` (`total_tokens` or input+output, `cost_usd`). A configured budget serializes work and halts dispatch when a settled run lacks usage (migration `20261205000200`, ~lines 255-261). Per-agent budgets must reuse that exact usage accounting.
4. **Leases are per-profile and capped.** One live lease per profile, `max_concurrent` per owner (1-5). Task-agent fleets must respect both; an ephemeral task agent still occupies a lease slot, which is the natural fleet cap.
5. **Safety boundary is already well defined** and Phase 7 must not widen it (see section 8).

## 2. Item 1: Agent registry and lifecycle

### Builds on
- `mc_assignments.assignee`, `mc_hermes_attempts.profile` (attribution already exists as text).
- `mc_worker_keys.profile_status jsonb` (per-profile readiness the worker reports) and `mc_hermes_runtime_snapshot`.
- `mc_tool_calls.profile` (already attributes every tool call to a profile).
- `agents-view.tsx` and `agent-map-graph.tsx` (static roster today).

### Data model
Two tables plus a status log. Sketch:

```sql
create table public.mc_agents (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 40),
  kind text not null check (kind in ('worker','task','specialist')),   -- 'specialist' = today's 10 fixed roles
  display_name text not null,
  department text not null,              -- sales|marketing|erp|finance|hr|workforce|systems|security|executive|ops...
  person_id uuid references public.mc_people(id),   -- required when kind='worker'
  capability_id uuid references public.mc_capabilities(id), -- set for kind='task'
  hermes_profile text not null,          -- full name incl. prefix, e.g. mc-w-ramon
  model_tier text not null check (model_tier in ('fast','reasoning')),
  tool_policy text not null check (tool_policy in ('inference_only','read_only_tools','read_safe_write')),
  tool_allowlist text[] not null default '{}',   -- subset of the ten approved tools
  daily_token_budget bigint check (daily_token_budget > 0),
  daily_cost_budget_usd numeric check (daily_cost_budget_usd > 0),
  max_concurrent smallint not null default 1 check (max_concurrent between 1 and 3),
  status text not null default 'draft'
    check (status in ('draft','onboarding','active','paused','retired')),
  check_result jsonb,                    -- last --check outcome, see section 3
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner, slug), unique (owner, hermes_profile)
);

create table public.mc_agent_events (      -- append-only lifecycle + governance audit
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.mc_agents(id) on delete cascade,
  owner uuid not null,
  event text not null,                   -- status_change|policy_change|budget_change|check_passed|check_failed|...
  from_status text, to_status text,
  detail jsonb not null default '{}' check (pg_column_size(detail) <= 2000),
  created_at timestamptz not null default clock_timestamp()
);
```

`mc_assignments` gains `agent_id uuid null references mc_agents(id)`; `mc_hermes_attempts` and `mc_tool_calls` gain the same. The text `assignee`/`profile` stay (compat, and `mc_worker_reviewer` keeps working during migration).

### State machine
`draft -> onboarding -> active <-> paused -> retired` (retired is terminal; a retired slug cannot be reused for 30 days to keep audit unambiguous).

- `draft -> onboarding`: owner submits the wizard (section 3).
- `onboarding -> active`: only via `mc_agent_activate`, which requires `check_result.passed = true` newer than the last config edit, `tool_policy` consistent with `tool_allowlist`, and owner session (not worker key).
- `active -> paused`: owner, or automatic when a budget is breached or `profile_status` reports `tools_enabled` (a tool-policy violation). Paused agents are skipped by the lease RPC; existing leases finish (same semantics as the global pause).
- `any -> retired`: owner; refuses while the agent has leased or running attempts; queued `ready` assignments for the agent are returned to the owner as `blocked` with a note.
- Every transition writes `mc_agent_events`.

### RLS and owner rules
- Both tables: `enable row level security`, `revoke all ... from public, anon, authenticated`, owner `select` policy `owner = (select auth.uid())`. No insert/update/delete policies; all writes go through `security definer` RPCs (`mc_agent_save`, `mc_agent_transition`, `mc_agent_check_report`), each checking `auth.uid()` as existing RPCs do. This mirrors `mc_tool_calls` and `mc_library_*`.
- The worker credential gets read-only RPCs (`mc_worker_agent_roster(p_key)`) and one write RPC to report a `--check` result (`mc_worker_agent_check(p_key, p_agent, p_result)`). It can never change status, policy or budget.

### Worker and Hermes changes
- `readConfiguration` builds `targets` from `mc_worker_agent_roster` (fetched each cycle, cached for 60 s) instead of the `profiles` constant. Key lookup rule stays: `MISSION_CONTROL_HERMES_API_KEY_<SLUG_UPPER>` in `worker.env`. An active agent whose key is missing is reported `unconfigured` and not leased.
- The 10 seed rows (`kind='specialist'`, status `active`) are inserted by the migration so behaviour is unchanged on day one.
- `mc_hermes_runtime_snapshot` joins `mc_agents` instead of the literal array.

### Dashboard and API
- Agents view gets a "Roster" tab: table of agents with kind, department, person, status, policy, budget use today, last check. Agent Map reads the roster instead of `AGENT_ORDER`.
- Routes: `GET /api/mission-control/agents` (list + today's usage), `POST .../agents` (save draft), `POST .../agents/transition`. All via `getMissionOwner`, `privateJson`, as existing routes do.

## 3. Item 2: Onboarding screen

### Builds on
`bootstrap.sh` (`--dry-run` default, `--apply` creates only missing profiles, SOUL.md from `roles/*.md`, `--prefix`, `--extended-roster`); `worker.mjs --check` and `inspect()`; the README procedure for attaching the MCP server to a profile (backup, `.env` token, `mcp_servers`, no gateway restart).

### Wizard (dashboard)
Steps: (1) Role and department; (2) Instructions (SOUL.md text, with the safety footer appended automatically: "This identity file grants no write tools or external access."); (3) Tools, chosen only from the ten approved (`crm_lookup`, `drive_search`, `drive_read`, `clickup_task_read`, `sheet_read`, `web_fetch`, `gmail_create_draft`, `sandbox_sheet_append`, `sandbox_doc_create`, `clickup_comment`) which determines `tool_policy`; (4) Model tier and budget; (5) Review: shows the generated provisioning pack.

### Provisioning pack (the artifact the wizard produces)
A single downloadable text bundle, generated server-side, containing:
1. `roles/<slug>.md` content.
2. A bootstrap invocation, e.g. `bootstrap.sh --dry-run --prefix mc- --agent <slug>` (new flag; reads a role file from a path instead of the built-in roster, same create-missing-only semantics).
3. The `config.yaml` MCP fragment with the per-agent tool allowlist (no secrets; token comes from the profile `.env`).
4. The `worker.env` line to add (`MISSION_CONTROL_HERMES_API_KEY_<SLUG>=<owner generates 64 hex>`), named but never filled in.
5. The verification commands: `worker.mjs --check` and a `GET /v1/toolsets` expectation.

### Check gate
`worker.mjs --check` already probes each profile; extend it to emit, per agent, `{ reachable, toolsetsOk, toolPolicyOk, allowlistMatches, model }` and report it through `mc_worker_agent_check`. `mc_agent_activate` refuses unless `passed`. A profile reporting an enabled toolset outside its row's allowlist reports `tools_enabled` and the agent stays in `onboarding` (or goes `paused` if it was active), consistent with the current policy gate.

### Dashboard and API
- Onboarding screen under Agents; a stepper with save-as-draft at each step (`mc_agent_save`).
- Routes: `POST /api/mission-control/agents/pack` (returns the provisioning pack text; no side effects), `GET .../agents/[id]/check` (latest result), `POST .../agents/transition` with `to=active`.

### Automated provisioning: recommendation
**Keep it a generated script the owner runs, in v1 and probably forever.** Reasons: provisioning writes to `~/.hermes/profiles/` and `worker.env` on the VPS where `default` and `nash` live and `hermes gateway restart` is forbidden; a bug in a bridge could touch them; and `worker.env` holds the secrets we never want a web app to see. A possible later step, only if Ramon wants it, is a **provisioning bridge** modelled on `board-bridge.mjs`: a small loopback-only service on the VPS that accepts one signed request type ("create profile `<slug>` from pack id N"), and enforces in code that: the name matches `^mc-(w|t)-[a-z0-9-]+$` or an approved specialist slug; it refuses any name equal to `default`/`nash` or lacking the prefix; it only ever runs `bootstrap.sh --apply --agent <slug>` (create-missing-only, `env -i` Hermes CLI); it never reads or writes `.env` or `worker.env` (keys are added by the owner); it never calls `gateway restart`; every request is logged to `mc_agent_events`; and requests require an owner-approved row (`status='onboarding'`, pack hash matches) rather than a bare API call. Even with the bridge, the API keys, the MCP bearer token and the first reload stay manual. I recommend deferring the bridge until at least five agents exist; before that the script is cheaper than the bridge and safer.

## 4. Item 3: Worker agent per person

### Builds on
`nash`/`miku` (SOUL files, `roles/nash.md`, `roles/miku.md`); `mc_schedules` and `mc_business_events` (event intake with `mc_ingest_business_event`, `mc_event_credentials`); `mc_library_items` (operating context injection, 2,000 chars per SOP); the Phase 5 `mc_memories` design (engagement-scoped). "Persistent" today is only a stable profile; there is no person memory and no per-person inbox.

### What "a person" is (decision needed, see open questions)
Ramon runs the business largely solo. Three readings of "employee":
- **Option A, Ramon only.** One worker agent (`mc-w-ramon`). Replaces the informal nash/miku split with a named person-scoped agent; nash and miku remain specialists. Cheapest; demonstrates the model.
- **Option B, Ramon plus future hires.** The registry and `mc_people` table support N people, but only Ramon's worker is provisioned now. Adding a person is an onboarding wizard run. Recommended.
- **Option C, client team members.** Workers per client contact (for example a client's ops manager) operating inside an engagement. This needs per-person identity, scoped data access and probably a second login, which conflicts with A2 and with owner-only RLS. Treat as a separate project, not Phase 7.

**Recommendation: B**, built so that A is the shipped state. It adds no cost for people who do not exist, and the data model does not have to change when the first hire arrives.

### Data model
```sql
create table public.mc_people (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  slug text not null,                    -- ramon, later e.g. maria
  display_name text not null,
  role_title text not null,
  kind text not null default 'staff' check (kind in ('owner','staff','contractor','client_contact')),
  engagement_id uuid references public.engagements(id),   -- client_contact only
  contact jsonb not null default '{}',   -- slack user id, timezone, working hours; no secrets
  active boolean not null default true,
  unique (owner, slug)
);

create table public.mc_agent_memories (    -- extends Phase 5 mc_memories with a person scope
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  agent_id uuid not null references public.mc_agents(id),
  person_id uuid references public.mc_people(id),
  kind text not null check (kind in ('fact','decision','preference')),
  content text not null check (char_length(content) <= 500),
  source_assignment uuid references public.mc_assignments(id),
  accepted_by text not null,             -- owner accepts; never auto-stored
  created_at timestamptz not null default now()
);

alter table public.mc_assignments add column for_person_id uuid references public.mc_people(id);
alter table public.mc_schedules add column person_id uuid references public.mc_people(id);
alter table public.mc_business_events add column person_id uuid references public.mc_people(id);
```
Recommendation: rather than a second memory table, fold the person scope into Phase 5's `mc_memories` by adding nullable `agent_id` and `person_id` when Phase 5 migration `20261208000400` is written, if that has not shipped yet. If it has, add the columns in a Phase 7 migration. Same RLS pattern: owner select, RPC-only writes, memories stored on acceptance only.

### Worker and Hermes
- **Provision**: `mc-w-<slug>` via the section 3 pack, `kind='worker'`, tier `reasoning`, tool policy `read_safe_write` with the same ten tools. Its SOUL.md is generated from a `roles/worker.md` template with `{{person}}`, `{{role_title}}` and working-hours placeholders; the template carries the same footer as other roles.
- **Persistent, not stateful on the VPS.** Persistence comes from Supabase (`mc_agent_memories`, the person's inbox, library) injected as bounded context by the worker, not from long Hermes sessions. This keeps the profile restartable, auditable and cheap, and matches how SOPs are injected today. Cap: last 4,000 chars of accepted memories, as in Phase 5.
- **Always-on** means "has triggers", not "holds a process open": (a) person-scoped schedules (`mc_schedules.person_id`) such as a morning brief for that person, (b) event intake routed by rule to a person (`mc_business_events.person_id`, set by `mc_ingest_business_event` from the event's routing key), (c) inbound `for_person_id` assignments. The worker leases these like any assignment, so dispatch limits, pause and budgets apply unchanged.
- **Lease/attempt flow**: no change to `mc_hermes_attempts`; attempts get `agent_id`. A worker agent is one more profile with its own one-lease-per-profile limit.
- **Proactive** behaviour is limited to producing drafts, briefs and `proposedActions`; it never acts externally. The proactive loop is a schedule that creates a mission for the worker ("review my open items") whose output is a brief and, if useful, staged proposals.

### Dashboard and API
- People page (list and add person), per-person inbox (assignments with `for_person_id`), per-person schedule and memory rail, and the worker agent's own card with budget.
- Routes: `GET/POST /api/mission-control/people`, `GET .../people/[id]/inbox`, plus memory accept/reject extending the Phase 5 routes.

## 5. Item 4: Task agents on demand

### Builds on
`mc_mission_templates` (steps JSON with key/department/assignee/mode/instructions/requires); `mc_build_swarm_steps` (swarm topologies); `route_plan` (Nash's step plan, Phase 2 validation: allowed profiles, at most 5 steps, acyclic `dependsOn`); the Phase 3 consult flow (child assignment `purpose='consult'`); `mc_hermes_attempts.purpose`.

### Concept
A **capability** is a reusable, versioned definition: instructions, a tool subset, a model tier, a default budget and a department. A **task agent** is one instantiation of a capability for one mission step, existing only while that step is open.

```sql
create table public.mc_capabilities (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users(id) on delete cascade,
  slug text not null,
  version integer not null default 1,
  department text not null,
  title text not null,
  instructions text not null check (char_length(instructions) between 1 and 6000),
  tool_allowlist text[] not null default '{}',
  model_tier text not null check (model_tier in ('fast','reasoning')),
  default_token_budget bigint,
  status text not null default 'draft' check (status in ('draft','approved','retired')),
  unique (owner, slug, version)
);

create table public.mc_task_agent_runs (    -- one row per ephemeral instantiation
  id uuid primary key default gen_random_uuid(),
  owner uuid not null,
  mission_id uuid not null references public.mc_missions(id) on delete cascade,
  assignment_id uuid not null references public.mc_assignments(id) on delete cascade,
  capability_id uuid not null references public.mc_capabilities(id),
  started_by text not null check (started_by in ('owner','worker_agent','nash')),
  started_by_agent uuid references public.mc_agents(id),
  pool_agent_id uuid not null references public.mc_agents(id),   -- see below
  status text not null default 'open' check (status in ('open','closed','failed','canceled')),
  token_budget bigint,
  created_at timestamptz not null default now(), closed_at timestamptz
);
```
Capabilities must be `approved` by the owner before any agent can start them; this is the governance gate for "what can a task agent do".

### How a task-agent session is provisioned (key design choice)
Options:
- **Option P1: one Hermes profile per task.** Create `mc-t-<n>` on demand and delete after. Rejected: it needs automated VPS provisioning per task, profile churn, and a per-profile API key per task. High blast radius, and it violates the "owner runs provisioning" stance.
- **Option P2: a fixed pool of generic task profiles** (`mc-t-1` ... `mc-t-4`, tool-free base plus the MCP server with the safe-write allowlist), provisioned once by the owner. A task agent is **a pool profile plus an injected capability**: the worker puts the capability's instructions and allowed tool list in the run input and a fresh Runs API session is used per step. The pool is the fleet cap and the VPS state never changes per task. **Recommended.**
- **Option P3: reuse the 10 specialists** and only add a capability prompt. Simplest and a good stepping stone, but conflates a specialist's long-lived identity with a short-lived capability, and gives no per-capability tool restriction.

Tool restriction caveat **[assumed]**: the MCP server's allowlist is per profile (Hermes config), so a pool profile exposes the union of tools it was configured with. To enforce a capability's narrower subset, the Agent Tools n8n workflow must check the call's `assignment_id` against `mc_task_agent_runs`/`mc_capabilities.tool_allowlist` and respond `refused` for tools outside it (it already logs `refused` outcomes). The worker also prompt-states the subset. Enforcement is therefore in n8n (server side), not the prompt. This needs a small addition to the n8n workflow and a new RPC, `mc_tool_allowed(p_owner, p_credential, p_assignment, p_tool)`.

### Lease, run, retire
1. A step is created for a capability (by owner, Nash `route_plan`, or a worker agent proposal). `mc_assignments.assignee` is set to the capability slug and `agent_id` is resolved at lease time.
2. `mc_worker_lease` picks a free pool profile (one lease per profile; `max_concurrent` caps the fleet), inserts `mc_task_agent_runs` (`open`), and returns capability instructions with the lease.
3. Worker runs it as a normal assignment attempt (fresh run, no session reuse), `purpose='assignment'`.
4. On `accepted`, `blocked` (after retry budget) or `canceled`, `mc_task_agent_runs.status` closes and the pool slot is free. Nothing persists on the VPS.
5. **Fleet cap** per mission: default 4 task agents open at once, 8 per mission total (setting on the mission or a global default); beyond that the RPC refuses with a clear reason. Combined with `max_concurrent` this bounds spend.
6. **Who may start one**: owner (dashboard "Start task agent"), Nash (via `route_plan` steps, existing validation extended to capability slugs), and a worker agent (by emitting a `spawn` request in its draft: `{ capability, instruction }`, at most 2 per assignment). A worker-agent spawn **never starts the run directly**; it creates a proposed step that the owner accepts, unless `auto_accept_route_plan`-style auto-accept is enabled for that capability and agent (default off).
7. Task agents cannot start task agents (depth 1), keeping the fleet a flat orchestrated set.

Templates remain: a template step may name either a specialist or a capability; templates become optional starting points, as the parent plan intends.

### Dashboard and API
- Capability catalog (list, edit draft, approve, version); "Start task agent" action on a mission and in the command drawer; fleet panel in the mission DAG showing open/closed task agents and cost per step.
- Routes: `GET/POST /api/mission-control/capabilities`, `POST .../capabilities/approve`, `POST .../missions/task-agent` (owner start).

## 6. Item 5: Token capital view

### Builds on
`mc_hermes_attempts.usage` (jsonb `total_tokens` or `input_tokens`+`output_tokens`, `cost_usd`, capped at 512 bytes); `mc_worker_keys.daily_token_budget` and `daily_cost_budget_usd`; `runtime-limits.tsx` and `mc_hermes_set_dispatch_settings`; `agentos-metrics.ts`.

### Data model
```sql
alter table public.mc_hermes_attempts
  add column agent_id uuid references public.mc_agents(id),
  add column billing_source text check (billing_source in ('chatgpt_login','openai_api','other')),
  add column tokens_total bigint generated always as (...) stored,   -- derived from usage, for fast rollups
  add column cost_usd numeric generated always as ((usage->>'cost_usd')::numeric) stored;

create view public.mc_agent_usage_daily with (security_invoker = on) as
  select a.owner, r.agent_id, (r.started_at at time zone 'utc')::date as day,
         count(*) as runs, sum(r.tokens_total) as tokens, sum(r.cost_usd) as cost_usd,
         bool_or(r.run_id is not null and r.status not in ('leased','running') and r.usage is null) as missing_usage
  from public.mc_hermes_attempts r join public.mc_agents a on a.id = r.agent_id group by 1,2,3;
```
(Generated columns require immutable expressions; if the usage cast is not accepted in a generated column, use a trigger or compute in the view. Flagged as an implementation detail for the slice.)

### Budget semantics
- Per-agent `daily_token_budget` and `daily_cost_budget_usd` on `mc_agents` (section 2), enforced in `mc_worker_lease` with the same rules as the owner-level budget: the day is UTC; a run may cross the budget before usage is reported; a configured budget serializes that agent's work; a settled run missing the corresponding metric stops dispatch **for that agent** (not the owner), shown as `usage_unknown`.
- The owner-level limit stays as the outer ceiling; per-agent budgets must sum to at most the owner ceiling or the UI warns (not enforced as a constraint).
- Also add a **monthly** rollup in the view for "token capital" reporting, but enforce daily only in v1.
- Headcount framing: the view shows, per agent, "FTE-style" cost: tokens/day, USD/day, runs/day, accepted-outputs per 1,000 tokens (accepted assignments from `mc_assignments.status='accepted'`), blocked rate. Optimization levers are visible: model tier, retry rate, long-running agents.

### ChatGPT-login versus OpenAI-API fallback **[assumed]**
Current state per the plan: dispatch is paused until the ChatGPT login resets (~2026-12-12), and OpenAI-API-billed runs are not allowed. Consequences for budgets:
- Under ChatGPT-login auth, the gateway may report tokens but **not `cost_usd`** (I could not verify; the README says token counts are exposed "only when the gateway supplies them"). USD budgets would then be unenforceable, and the existing "missing metric stops dispatch" rule would halt the agent. Mitigation: a per-agent `budget_basis` of `tokens` (default), `usd`, or `runs`; for ChatGPT-login runs the dashboard shows tokens and a run count, and USD as "n/a (subscription)".
- `billing_source` on each attempt is set by the worker from a profile-level setting (`MISSION_CONTROL_HERMES_BILLING_<SLUG>` or per-agent column) so the view can separate subscription-covered from metered spend. The `mc-*` profiles' fallback to the OpenAI API (noted after the two-deal test) means a metered run can happen unexpectedly; the view flags any `openai_api` run on an agent whose primary is `chatgpt_login`, and a per-agent switch `allow_api_fallback` (default false) is read by the worker, which refuses to lease when the profile's active provider is `openai_api` and the flag is false. This directly encodes the "no OpenAI-API-billed runs" decision.
- Credits are tight (memory: OpenAI credits exhausted and topped up 2026-11-15), so the same switch is the circuit breaker.

### Dashboard and API
- "Token capital" tab beside Runtime Limits: headcount table (agents by kind and status) next to a capital table (budget, used, remaining, projected monthly), per-department roll-up, a 14-day sparkline, and the fallback-spend flag.
- Routes: `GET /api/mission-control/capital?days=14`, `POST .../agents/budget` (owner).

## 7. Item 6: Governance (Manage Intelligence)

### Builds on
`mc_tool_calls` (digest-only audit, `ok|refused|error`), `mc_actions` and proposed-action owner approval, `mc_mission_events`, `mc_worker_keys.dispatch_paused`, the worker tool-policy gate and its `tools_enabled` rejection.

### Policy model
Policy lives on the agent (`tool_policy`, `tool_allowlist`, budget, `allow_api_fallback`) and on the capability (`tool_allowlist`). A **policy** is evaluated in three places, always server side:
1. **Lease time** (`mc_worker_lease`): agent `active`, not budget-paused, key present, `profile_status` clean.
2. **Tool time** (n8n Agent Tools workflow): tool within the agent/capability allowlist; logs `refused` otherwise.
3. **Action time** (existing): every external action beyond the safe-write list remains a `proposedAction` requiring owner approval; no new action types are added by Phase 7.

New objects: `mc_agent_events` (section 2) is the audit log for lifecycle and policy; a `mc_policy_violations` view unions `mc_tool_calls.outcome='refused'`, `tools_enabled` check failures, API-fallback runs and budget breaches. An agent with N violations in 24 h auto-pauses (N default 3, owner-configurable). "Kill switch": one RPC pauses all agents of a kind or department at once (superset of the existing global `dispatch_paused`).

### Lifecycle management
Review cadence: each active agent has `review_due_at` (default 30 days); overdue agents show in Today triage and are never auto-retired. Retiring writes an event and archives memory (kept, not deleted). Version history of instructions: `mc_agent_instruction_versions` (append-only, like `mc_library_versions`), so a change in SOUL.md text is traceable and the pack always reflects the active version.

### Dashboard and API
- Governance tab: policy matrix (agent by tool), violation feed, lifecycle timeline, pending reviews, kill switches, approvals summary (reusing the existing approval gate summary on the Overview).
- Routes: `GET /api/mission-control/governance`, `POST .../governance/kill-switch`, `POST .../agents/review`.

## 8. Security: rules kept, and what Phase 7 must not weaken

Kept verbatim from the plan's ground rules:
1. **No credentials in Hermes profiles.** Profiles hold the MCP URL, the bearer token and their own `API_SERVER_KEY` only. Pool and worker profiles are created with `--no-credentials` exactly like `bootstrap.sh` does today.
2. **Safe writes only via the n8n Agent Tools server** and only the four safe-write tools (Gmail draft, sandbox sheet row, sandbox doc, ClickUp comment on a Mission Control task). No capability or agent can widen this list; the list is a constant in code and a `check` on `mc_tool_calls.tool`, not a row an admin can edit in the UI. Adding a tool is a migration plus an n8n change.
3. **Owner approval for every external action** beyond safe writes (send, delete, pay, sign, CRM stage). Task agents and worker agents only produce `proposedActions`.
4. **Never touch `default` or `nash`.** The registry's seed rows for the existing specialists have `hermes_profile` with the `mc-` prefix on this VPS; the bootstrap `--agent` mode and any bridge refuse unprefixed names. `mc_agents` must have a check that `hermes_profile like 'mc-%'`.
5. **Never `hermes gateway restart`.** Provisioning packs list "reload profile per Hermes docs" only; nothing in Phase 7 adds a restart.
6. **Keys and `.env` are never printed or stored in Supabase.** The registry stores the name of the environment variable, never a value.

New Phase 7 risks and controls:
- **Prompt injection through a person's or capability's text**: instructions are owner-authored and versioned; a worker agent's `spawn` request can only name an approved capability, never supply instructions.
- **Cost runaway through spawning**: fleet cap, depth 1, per-agent and owner budgets, API-fallback circuit breaker.
- **Person data**: `mc_people.contact` holds no secrets; client-contact kind is out of scope pending the open question.
- **Registry as an attack surface**: registry writes are owner-session RPCs only; the worker key is read-only plus check reports.

## 9. Cost summary

| Item | Mechanism |
|---|---|
| Per-agent budgets | `mc_agents` daily tokens/USD, enforced in lease with the existing usage rules |
| Owner ceiling | existing `mc_worker_keys` limits remain |
| Subscription vs metered | `billing_source` and `allow_api_fallback`; tokens-first budgets while on ChatGPT login |
| Always-on cost | triggers (schedules/events), not open sessions; idle cost is zero |
| Fleet cost | pool size, mission fleet cap, depth 1 |

## 10. Migration order

All files only, applied after review in timestamp order, continuing the existing numbering (after `20261208000900`). Proposed:

1. `20261209000100_mission_control_agent_registry.sql`: `mc_agents`, `mc_agent_events`, seed 10 specialists, nullable `agent_id` on assignments/attempts/tool calls, backfill, roster RPCs, lease and snapshot refactor to read the registry (replaces the four literal lists).
2. `20261209000200_mission_control_agent_onboarding.sql`: check-report and activate RPCs, instruction versions.
3. `20261209000300_mission_control_people_and_worker_agents.sql`: `mc_people`, person columns on assignments/schedules/events, memory scope columns (or `mc_agent_memories`).
4. `20261209000400_mission_control_capabilities_task_agents.sql`: `mc_capabilities`, `mc_task_agent_runs`, pool-aware lease, `mc_tool_allowed`.
5. `20261209000500_mission_control_token_capital.sql`: attempt columns, usage view, per-agent budget enforcement in lease.
6. `20261209000600_mission_control_governance.sql`: violations view, auto-pause, kill-switch RPC, review dates.

Sequencing rule: slice 1 must be a pure refactor; with the 10 seeds the worker and dashboard behave identically (verified by the existing tests passing unchanged).

## 11. Build slices (one subagent each) and tests

Each slice is a branch off the previous merged state; stage by name; no live changes.

| # | Slice | Scope | Tests |
|---|---|---|---|
| S1 | Registry as data | migration 1; worker reads roster; replace the four literal lists; Agent Map and Agents view read roster | `supabase/tests/mission_control_agent_registry.sql` (seed present, RLS owner-only, worker key cannot write, assignee validation by registry); `worker.test.mjs` roster cases (unknown agent not leased, missing key reported); existing suites unchanged and green |
| S2 | Lifecycle API and Roster tab | transitions RPC and events, `GET/POST /agents`, Roster tab | SQL test of the state machine (illegal transitions rejected, retired terminal, retire blocked by active lease); route tests; component test for the Roster table |
| S3 | Onboarding wizard and pack | wizard UI, `agents/pack` route, `bootstrap.sh --agent`, `--check` per-agent result, activate gate | `test-bootstrap.sh` cases (refuses unprefixed and `default`/`nash`, create-missing-only, dry-run default); worker `--check` JSON shape test; SQL test that activation fails without a fresh passing check |
| S4 | People and worker agent | migration 3, `roles/worker.md`, people page and inbox, schedule/event person routing, memory scope | SQL tests (person-scoped RLS, events routed to person, memories stored only on acceptance); worker test that person memory is injected and bounded to 4,000 chars |
| S5 | Capabilities and task agents | migration 4, catalog UI, pool lease, `mc_tool_allowed`, n8n workflow check, fleet caps | SQL tests (approved-only, fleet cap, depth 1, slot freed on close); worker tests (capability instructions in prompt, pool profile selection); n8n fixture test: out-of-subset tool returns `refused` and logs it |
| S6 | Token capital | migration 5, usage view, per-agent budget enforcement, billing source and fallback breaker, capital tab | SQL tests (budget crossing, missing usage pauses only that agent, UTC day boundary); worker test that `allow_api_fallback=false` refuses a lease; chart/table component test |
| S7 | Governance | migration 6, violations view, auto-pause, kill-switch, review cadence, Governance tab | SQL tests (auto-pause after N, kill-switch by kind/department, audit rows written); UI test for the policy matrix |
| S8 | Live verification (after ~2026-12-12, with Ramon) | provision `mc-w-ramon` and the task pool, one worker-started task-agent mission, record outcomes in `docs/plans/` | manual checklist; `worker.mjs --check` all agents green |

Dependencies: S1 before all; S2 before S3; S3 before S4 and S5; S4 and S5 independent of each other; S6 needs S1 only (can run in parallel with S4/S5); S7 last. If Phase 5 (`mc_memories`) is not merged when S4 starts, S4 owns the person-scope columns.

## 12. Open questions for Ramon

1. **Who is an "employee"?** Option A (Ramon only), B (Ramon plus future hires, recommended), or C (client team members, a separate project because it needs per-person identity and access)? This decides whether `mc_people` ships with one row or a UI for many.
2. **Does a worker agent replace Nash/Miku or sit above them?** Recommendation: `mc-w-ramon` is new and Nash/Miku stay specialists (Chief of Staff, Executive Partner), so nothing existing changes. Alternative: promote Nash to Ramon's worker.
3. **Task-agent provisioning**: pool of generic profiles (P2, recommended), reuse of the ten specialists with capability prompts (P3, simplest), or per-task profiles (rejected)? And how large a pool (recommend 4)?
4. **Provisioning bridge**: stay with an owner-run generated script (recommended), or build the loopback bridge once more than about five agents exist?
5. **Auto-accept for spawns**: may a worker agent's request to start a task agent be auto-accepted for approved capabilities, or must you accept each? Recommendation: manual at first, auto per capability later.
6. **Budget basis while on ChatGPT login**: tokens only, or also track an estimated USD for planning? And should `allow_api_fallback` default to false for all agents?
7. **Departments**: add HR, Workforce, Systems and Security now (as department labels and capability families), or only when a capability exists for them? Recommendation: add the labels now, capabilities when needed.
8. **Reference note**: the parent plan mentions a memory `agentic-sme-reference-model` that I could not see; if it contains constraints beyond the slide, they should be folded into this spec before review.
9. **Dashboard scope**: new tabs under existing Mission Control (Roster, Onboarding, People, Capabilities, Capital, Governance) or fold into the existing Agents and Settings views to avoid more tabs?

## Decisions (Ramon, 2026-12-07)

1. **Employees: only Ramon.** No `mc_people` table for now; the worker-agent layer serves Ramon alone.
2. **Ramon's worker agents: promote Nash and Miku.** No new `mc-w-ramon` profile. `mc-nash` and `mc-miku` become Ramon's persistent worker agents (`kind = 'worker'`, person Ramon): Nash keeps planning/chief-of-staff work, Miku keeps briefs and final reports, and both gain Ramon-scoped memory, inbox and always-on triggers. The live chat bots (`default`, `nash`) stay untouched.
3. **Task agents: a pool of 4 generic profiles** (`mc-t-1` … `mc-t-4`); pool size is the fleet cap.
4. **Spawn approval: Ramon approves each spawn request at first**; auto-accept can be switched on per capability later (default off).
5. **Other open questions take this spec's recommendations:** provisioning stays an owner-run generated script; budgets are tokens-first while on the ChatGPT login, and `allow_api_fallback` defaults to false for new agents; HR, Workforce, Systems and Security are added as department labels only; the new screens fold into the existing Agents and Settings views. The `agentic-sme-reference-model` memory note adds no constraints beyond the slide.
