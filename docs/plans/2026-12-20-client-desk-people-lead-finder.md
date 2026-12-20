# Client Desk · People Lead Finder Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A daily n8n workflow finds owner/COO decision-makers at 11–50 person firms in four countries through Monid's Free People API, filters them with TypeSafe Jev, and adds them to Client Desk → Leads & Pipeline → Leads inbox, grouped by country.

**Architecture:** One scheduled n8n workflow calls Monid (`/v1/run`) for search → Jev filter → enrich, then reuses the existing sink sub-workflow to POST to `/api/client-desk/leads`. A new nullable `country` column on `cd_leads` flows through the ingest RPC, the snapshot, the Zod schemas and the Leads inbox, which gets country filter chips.

**Tech Stack:** Supabase Postgres (plpgsql RPCs), Next.js App Router + Zod, React (React Compiler: no manual `useCallback`/memo), n8n (Code + HTTP Request nodes, data table), `node --test`.

**Design:** `docs/plans/2026-12-15-client-desk-people-lead-finder-design.md`

**House rules:** work on a branch (`client-desk/people-lead-finder`), stage files by name (never `git add -A`), commit only when Ramon says so; verify UI in the browser before calling it done; reuse Ramon's running dev server.

---

### Task 0: Ramon's prerequisite (blocking Tasks 5–8)

1. Ramon creates a free account at https://app.monid.ai, makes a key at https://app.monid.ai/access/api-keys.
2. In n8n (n8n.ramonvallejera.com) → Credentials → New → **Header Auth**: name `Monid API`, header `Authorization`, value `Bearer <key>`.
3. Ramon confirms; the key never goes through chat.

Tasks 1–4 do not need the key and can start now.

---

### Task 1: `country` column through the database

**Files:**
- Create: `supabase/migrations/20261220000100_client_desk_lead_country.sql`
- Create: `supabase/tests/client_desk_lead_country.sql`
- Modify: `integrations/hermes/mission-control/test-database.sh` (run the new migration *after* `20261214000100_desk_mc_audit_fixes.sql`, which redefines the same functions; run the new test file)

**Step 1: Write the failing DB test** (`supabase/tests/client_desk_lead_country.sql`, rolled back, modelled on `supabase/tests/desk_mc_audit_fixes.sql`):
- create an owner + ingest key (`insert into public.cd_ingest_keys(owner, key_digest) values (v_owner, sha256(convert_to(repeat('3',64),'UTF8')))`).
- `cd_lead_ingest(repeat('3',64), '{"leadKey":"linkedin:jane","name":"Jane","country":"UK_IE"}')` → row has `country = 'UK_IE'`.
- ingest with `"country":"XX"` → row stored with `country is null` (bad values are dropped, not rejected, so a source never loses a lead).
- ingest without `country` → `country is null`.
- as the owner (`set local request.jwt.claim.sub`), `cd_snapshot()->'leads'->0->>'country'` returns the value.
- `cd_apply('{"action":"lead_add","name":"Bo","country":"PH"}')` and `lead_edit` with `country` set/cleared work.

**Step 2: Run to verify it fails**

```bash
LC_ALL=en_US.UTF-8 TMPDIR=/tmp npm run test:mission-control:db
```
Expected: FAIL on the new test (column `country` does not exist).

**Step 3: Write the migration**
```sql
alter table public.cd_leads
  add column if not exists country text
  check (country is null or country in ('US', 'UK_IE', 'AU_NZ', 'PH'));
create index if not exists cd_leads_owner_country_idx on public.cd_leads(owner, country);
```
Then `create or replace` the three functions, copying their current bodies from `20261214000100_desk_mc_audit_fixes.sql` (`cd_snapshot` line 1183, `cd_apply` line 1237, `cd_lead_ingest` line 1475) and changing only:
- `cd_snapshot`: add `'country', l.country` to the lead object.
- `cd_lead_ingest`: add `country` to the insert, value
  `case when p_lead->>'country' in ('US','UK_IE','AU_NZ','PH') then p_lead->>'country' end`.
- `cd_apply` `lead_add` / `lead_edit`: same expression on `p_command` (`lead_edit` sets it, null clears it).
Re-issue the same `revoke`/`grant` lines (1505–1510) at the end.

**Step 4: Run to verify it passes** (same command). Expected: every `Passed …` line, including `client_desk_lead_country.sql`.

**Step 5: Commit**
```bash
git add supabase/migrations/20261220000100_client_desk_lead_country.sql supabase/tests/client_desk_lead_country.sql integrations/hermes/mission-control/test-database.sh
git commit -m "feat(client-desk): country on leads (US, UK_IE, AU_NZ, PH)"
```

---

### Task 2: country in the app schemas and types

**Files:**
- Modify: `src/lib/client-desk/pipeline.ts` (`lead_add`/`lead_edit` ~line 51–70, `leadIngestSchema` ~141, `Lead` type ~155)
- Test: `tests/client-desk-pipeline.test.mjs`

**Step 1: Failing test** in `tests/client-desk-pipeline.test.mjs`, following its existing style:
- `leadIngestSchema` accepts `{leadKey:'linkedin:a', name:'A', country:'AU_NZ'}`.
- rejects `country: 'XX'` (the API answers 400; the DB guard in Task 1 is the second line of defence).
- `clientDeskCommandSchema` accepts `lead_add` with `country: 'PH'`.

**Step 2:** `node --test tests/client-desk-pipeline.test.mjs` → FAIL (`.strict()` rejects the unknown key).

**Step 3: Implement**
```ts
export const leadCountries = ['US', 'UK_IE', 'AU_NZ', 'PH'] as const
export const leadCountryLabels: Record<(typeof leadCountries)[number], string> = {
  US: 'US', UK_IE: 'UK & IE', AU_NZ: 'AU & NZ', PH: 'PH'
}
const optionalCountry = z.enum(leadCountries).nullable().optional()
```
Add `country: optionalCountry` to `lead_add`, `lead_edit` and `leadIngestSchema`; add `country: (typeof leadCountries)[number] | null` to `Lead`.

**Step 4:** same command → PASS; `npx tsc --noEmit` → no errors.

**Step 5: Commit** `src/lib/client-desk/pipeline.ts tests/client-desk-pipeline.test.mjs` — `feat(client-desk): country in lead schemas`.

---

### Task 3: country chips and column in the Leads inbox

**Files:**
- Modify: `src/app/(dashboard)/dashboards/pipeline/client-pipeline.tsx` (`LeadsTab`, table at ~line 650; `LeadEditRow` ~433; "Add a lead" form ~765)
- Modify: `src/app/(dashboard)/dashboards/pipeline/pipeline.css` (chip styles using existing `cdp-` tokens)
- Test: `tests/client-desk-leads-tab.test.mjs`

**Step 1: Failing test** (source assertions, like the file's existing tests): the tab renders a chip group with `aria-label="Filter leads by country"`, uses `leadCountryLabels`, has a `<th>Country</th>`, and the add/edit forms have a `country` select.

**Step 2:** `node --test tests/client-desk-leads-tab.test.mjs` → FAIL.

**Step 3: Implement**
- `const [country, setCountry] = useState<'all' | LeadCountry>('all')`; derive `shown = country === 'all' ? snapshot.leads : snapshot.leads.filter(l => l.country === country)` and per-country counts inline (no `useMemo`/`useCallback`, React Compiler).
- Chips: `All n · US n · UK & IE n · AU & NZ n · PH n` as `<button aria-pressed>` in a `role="group"`.
- Table: add `Country` column after Company (`leadCountryLabels[lead.country] ?? '—'`); map over `shown`.
- Add/Edit forms: optional `country` select (blank = none), sent with `lead_add`/`lead_edit`.
- Header count `· {fresh} new` stays based on all leads.

**Step 4:** test → PASS; `npm run lint` clean. Then verify in the browser on Ramon's running dev server: open `/dashboard#leads`, add a sample lead with country PH, click the PH chip, screenshot. (Turbopack: if CSS looks stale, `rm -rf .next` per memory.)

**Step 5: Commit** the three files — `feat(client-desk): country filter on Leads inbox`.

---

### Task 4: sink passes country through

**Files:**
- Modify: `integrations/n8n/mission-control/lead-finder-to-client-desk-v1.json` (Code node "Normalize discovered leads")
- Test: `integrations/n8n/mission-control/people-lead-finder.test.mjs` (new; reuse the `runCode` helper pattern from `connectors-wave2.test.mjs`)

**Step 1: Failing test:** running the normalize code on `{name:'Jane', leadKey:'linkedin:jane', country:'UK_IE'}` returns `country: 'UK_IE'`; `country:'XX'` is dropped; existing OpenStreetMap-shaped input is unchanged.

**Step 2:** `node --test integrations/n8n/mission-control/people-lead-finder.test.mjs` → FAIL.

**Step 3:** in the code node, add
`const country = ['US','UK_IE','AU_NZ','PH'].includes(d.country) ? d.country : undefined;` and include `country` in the returned object.

**Step 4:** PASS. **Step 5:** commit both files — `feat(n8n): lead sink forwards country`.

---

### Task 5: pin Monid's real endpoint contract (needs Task 0)

1. In n8n, a throwaway workflow with HTTP Request nodes using the `Monid API` credential:
   - `POST https://api.monid.ai/v1/discover` `{ "query": "free people search by description" }` (repeat for linkedin search, linkedin enrich, people enrich, Jev filter).
   - `POST https://api.monid.ai/v1/inspect` `{ provider, endpoint }` for each result.
2. Record exact `provider`, `endpoint`, input fields, output fields, and whether each run is sync or 202+poll, in a new section "Monid contract (inspected <date>)" of the design doc.
3. One real search for `US` with the smallest limit to capture a sample output; save it (names removed) as `integrations/n8n/mission-control/fixtures/monid-search-sample.json` for Task 6 tests.
4. Delete the throwaway workflow.

---

### Task 6: the People Lead Finder workflow

**Files:**
- Create: `integrations/n8n/mission-control/people-lead-finder-v1.json`
- Test: `integrations/n8n/mission-control/people-lead-finder.test.mjs`
- Modify: `integrations/n8n/mission-control/README.md` (one entry)

**Nodes:**
1. `Daily 09:00 Manila` — Schedule Trigger, cron `0 9 * * *`, workflow timezone `Asia/Manila`.
2. `Load quota` — n8n data table `people_lead_finder_quota` (`date`, `endpoint`, `calls`); a Code node resets counts when `date` ≠ today.
3. `Countries` — Code node emitting 4 items `{country, place, query}` (US → "United States", UK_IE → "the United Kingdom or Ireland", AU_NZ → "Australia or New Zealand", PH → "the Philippines"); query text from the design doc.
4. `Monid people search` — HTTP Request `POST /v1/run` with the Task 5 contract; retry once (`retryOnFail`, 1 try, 5 s); on error continue.
5. `Shape people` — Code: map output to `{name, company, title, linkedinUrl, staff, country}`; `leadKey = 'linkedin:' + slug` (cleaned to `[A-Za-z0-9._:@+-]`); drop items without a LinkedIn URL.
6. `Jev filter` — HTTP Request to the Jev tool (Task 5 contract) with criteria:
   "Keep only a real owner, founder, CEO, COO or head of operations at an 11–50 person professional services, trades/construction, e-commerce/retail or real estate firm, who would plausibly buy operations automation. Answer keep or drop with one short reason."
7. `Keep + budget` — Code: keep `keep` items, then cap at `floor((28 - calls_used) / 4)` per country so enrich calls never pass 28/endpoint/day.
8. `LinkedIn enrich` and `Work email` — HTTP Requests (`/v1/run`), poll `GET /v1/runs/:runId` when 202 (Wait 5 s → check, max 6 loops).
9. `Build lead` — Code: `{leadKey, name, company, email, country, source:'Monid · Jev', channel:'linkedin', note}` where note = `title · staff · industry · LinkedIn URL · email verified yes/no · Jev: reason`, ≤ 2000 chars.
10. `Send to Client Desk` — Execute Workflow → `Client Desk · Lead Finder to Client Desk v1`.
11. `Save quota` — data table upsert of calls used.
12. Workflow setting `errorWorkflow` = the n8n-error-to-incident v2 workflow id.

**Tests** (`people-lead-finder.test.mjs`, run each Code node with `runCode`):
- Countries emits exactly 4 items with the 4 codes.
- Shape people, on the fixture, produces valid `leadKey`s and drops rows without LinkedIn.
- Keep + budget never lets total enrich calls exceed 28 (case: 26 used → 0 per country).
- Build lead keeps note ≤ 2000 chars and email only when present.
- Workflow JSON: schedule cron `0 9 * * *`, timezone `Asia/Manila`, every Monid node uses credential type `httpHeaderAuth`, no literal `monid_live_` string anywhere.

Run: `node --test integrations/n8n/mission-control/people-lead-finder.test.mjs` → FAIL first, then PASS after building. Then `npm run test:mission-control` → all pass.

**Commit:** the JSON, test, fixture and README — `feat(n8n): Client Desk People Lead Finder v1`.

---

### Task 7: check Hermes load from ~28 leads a day

1. Read `supabase/migrations/20261213100200_mission_control_always_on_batching_timers.sql`: does it batch `lead.received` inbox items per session?
2. If yes: note it in the design doc and move on.
3. If no: stop and ask Ramon before changing anything (options: one daily batched inbox item for `source = 'Monid · Jev'`, or draft only when a lead is moved to Outreach).

---

### Task 8: go live

1. Import `people-lead-finder-v1.json` inside the n8n container (`n8n import:workflow`, chown to `node` first, per memory), inactive; attach the `Monid API` and Client Desk inbox credentials in the editor.
2. Manual run with the Countries node limited to `PH` and budget 3. Check: execution green; Leads inbox shows the leads under the PH chip; a re-run adds none (duplicates ignored); quota table counts match.
3. Ask Ramon to approve: activate the schedule, and deactivate (not delete) `PiP3LN9SMw9KixWu`.
4. After the first two daily runs: check executions, counts per country, quota ≤ 28, no incident.
5. Save a project memory: workflow id, credential names, quota table, old finder deactivated.
