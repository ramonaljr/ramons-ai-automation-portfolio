# Automation v3 (outcome-based) Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Implementers and reviewers run on Sonnet (Haiku for mechanical tasks); Opus only orchestrates.

**Goal:** Give the Automation tab its own outcome-based pipeline (own intake, process research, baseline → target KPIs, outcome-ranked automations, optional pricing), leaving Business ideas and old Automation runs unchanged.

**Architecture:** A new flow `outcome` inside `pipeline: automation`. `00-intake.md` gets `flow: outcome`; runs without it stay on the v2 automation flow. New stage prompts, validators and a scoring script live in `idea-gen/`; the worker gets a third stage list and a `targets` gate kind; the dashboard renders `idea-gen/auto@2` with a scoreboard and a targets gate card; the Word report gains an auto@2 layout with optional pricing.

**Tech Stack:** Python 3 + PyYAML (idea-gen scripts, pytest via `uv run`), Node ESM (worker, `node --test`), vanilla JS dashboard sealed into `public/dashboard/index.html` (scratch tests t10/t11), Supabase PostgREST (no schema change).

**Design:** `docs/plans/2026-11-30-automation-v3-outcomes-design.md`

---

## Ground rules for every task

- **Branch:** `feat/automation-v3`, cut from `main` after `feat/idea-runs-live` is merged.
- **Never** read `.env*`, print the `rv-payload` line, commit `dashboard-src/`, or `git add -A`.
- **Tests:**
  - Python: `cd idea-gen && uv run -q --with pyyaml --with pytest pytest -q` (baseline 325 pass).
  - Node: `node --test scripts/` (baseline 111 pass).
  - Dashboard: scratch tests `node t10.js <repo> auto/run.json` and `node t11.js <repo> auto/run.json` in the session scratchpad.
- **Commits:** every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Compatibility:** old runs must keep working. That means v2 automation runs (no `flow`), `auto@1` run.json files, and Business runs. Each task adds a regression test for this when it touches shared code.

---

### Task 1: Pipeline routing for `flow: outcome`

**Files:**
- Modify: `idea-gen/scripts/next_stage.py` (lists at lines 17-24, `pipeline_of` at 27)
- Test: `idea-gen/tests/test_next_stage.py`

**Step 1: Write failing tests.**
- A run folder whose `00-intake.md` has `pipeline: automation` and `flow: outcome` gets this stage sequence: `research` (`01-research.md`), `map` (`02-map.md`), `targets` (gate, done when `02-map.md` front matter has `targets`), `design` (`04-design.md`), `impact` (`05-impact.md`), `build` (gate, done when `05-impact.md` has `selected`), `briefs` (`06-briefs.md`), `exports` (`exports/.done`), then `report`.
- `pipeline_of` returns `outcome` for it, `automation` for v2 runs and `business` otherwise.
- The existing v2 and business tests are unchanged.

**Step 2:** Run `pytest tests/test_next_stage.py -v` and expect FAIL.

**Step 3: Implement.** Add an `OUTCOME` list, mirroring how `AUTO` marks gates with `None` files and a `selected` check. The `targets` gate checks for a `targets` key in `02-map.md`.

**Step 4:** Run the tests and expect PASS. Run the full pytest suite.

**Step 5:** Commit: `feat(idea-gen): outcome flow stage routing`.

### Task 2: Intake for outcome runs

**Files:**
- Modify: `idea-gen/scripts/intake.py` (the `--json` path)
- Modify: `idea-gen/scripts/validate_stage.py` (`_validate_intake`, line 44)
- Test: `idea-gen/tests/test_validate_stage.py` (or the intake test file if separate)

**Schema (front matter):**
- `pipeline: automation`
- `flow: outcome`
- `business` (str): niche or client name
- `size` (str): e.g. "1-5 people"
- `process: {start: str, end: str}`
- `outcome: {statement: str, kpis: [str, 1-3 items]}`
- `volumes: str` (may be "unknown")
- `avg_job_value: str`
- `handled_by: str`
- `tools: str`
- `budget: str`, default `"under $200 a month in software, solo builder, no custom code"`
- `region: str`
- optional `engagement_id` (uuid string)
- optional `engagement: {client, project, notes}`: worker-supplied, length-capped at 2,000 chars

**Tests:**
- valid full intake
- missing `outcome.kpis` gives an error
- more than 3 KPIs gives an error
- bad `engagement_id` gives an error
- `flow: outcome` with `mode: idea` gives an error
- `intake.py --json` applies the budget default
- v2 automation intake still validates

**Commit:** `feat(idea-gen): outcome intake schema`.

### Task 3: Research stage (process angles, quoted evidence)

**Files:**
- Create: `idea-gen/stages/auto-research.md`
- Modify: `idea-gen/scripts/merge_check.py` (generalise: angles and output name as parameters; default behaviour unchanged)
- Modify: `idea-gen/scripts/validate_stage.py` (new `research` stage rules)
- Test: `idea-gen/tests/test_merge_check.py`, `idea-gen/tests/test_validate_stage.py`
- Fixture: `idea-gen/tests/fixtures/outcome/01-research.md` plus the four `research-*.yaml` files

**Item schema:**
- `id` (S#)
- `angle` (one of `process`, `tools`, `failures`, `benchmarks`)
- `finding` (str)
- `quote` (str, at most 25 words, verbatim)
- `source` (https URL; not example.*, not localhost)
- `kind` (one of `vendor`, `forum`, `review`, `gov`, `survey`, `job_post`, `secondary`)
- `size` (str)
- optional `retrieved` (date)

**Validator rules:**
- every number token in `finding` appears in `quote`
- 4–12 items per angle
- at most 3 items per domain
- ids are contiguous S1..Sn
- the COVERAGE WARNING count matches the item count

**Prompt** (`auto-research.md`):
- angles as in the design doc
- `kind: vendor` is never the only basis for a number
- when sources disagree, keep both
- `size` says whether a finding applies to the intake size
- compliance (texting consent, A2P 10DLC, call recording) goes under `tools`
- what agencies charge to build this goes under `benchmarks`
- the orchestrator runs a Haiku `checker` that opens each source and drops findings whose quote isn't on the page; it records dropped ids in `research-dropped.yaml`

**Tests:** good fixture passes; number-not-in-quote fails; http source fails; 4 findings from one domain fails; merge with the outcome angles writes `01-research.md` with stage `research`.

**Commit:** `feat(idea-gen): outcome research stage with quoted evidence`.

### Task 4: Map with baseline, leaks and economics

**Files:**
- Modify: `idea-gen/scripts/validate_stage.py` (`_validate_map` at 168 becomes flow-aware: outcome maps need the new blocks, v2 maps unchanged)
- Create: `idea-gen/stages/auto-map.md` (outcome version; leave `map.md` for v2)
- Fixture: `idea-gen/tests/fixtures/outcome/02-map.md`

**New keys:**
- `baseline: [{kpi, value {low, high, unit}, basis}]`: one entry per intake KPI
- `leaks: [{id L#, steps [M#], what, outcome_loss {low, high, unit}, usd_month {low, high}, calc, basis}]`: 2–6 leaks; `calc` required when basis is S#; every `pain: true` step is in at least one leak
- `economics: {avg_ticket_usd, close_rate, owner_hour_usd}`: each `{low, high, basis}`; `close_rate` between 0 and 1

**Map rules:**
- at most 10 steps (warn above 9)
- lanes are people
- no solution words in labels
- optional `wait_minutes`

**Cross-check:** every S# cited exists in `01-research.md`, and the cited finding contains a digit when the basis supports a number.

**Tests:** fixture passes; missing a baseline for a KPI fails; a leak without `calc` on an S# basis fails; `close_rate` 1.5 fails; a v2 map still passes.

**Commit:** `feat(idea-gen): outcome map with baseline, leaks, economics`.

### Task 5: Targets gate (proposal and answer)

**Files:**
- Create: `idea-gen/scripts/targets.py`
  - `propose <run>` prints JSON items `[{kpi, unit, baseline {low, high}, target {low, high}}]` from `02-map.md`.
  - The default target rule is defined in the stage prompt as `proposed_targets` in the map. If that is absent, `propose` falls back to baseline × 1.5, capped at 100 for pct units.
  - `apply <run> <json>` validates the answer and writes `targets:` into `02-map.md` front matter. Validation: same KPIs, numbers, low ≤ high, pct ≤ 100.
- Modify: `auto-map.md` so the map writes `proposed_targets`.
- Test: `idea-gen/tests/test_targets.py`

**Tests:** propose from fixture; apply with good values writes `targets`; apply with low > high exits 1 with `ERROR`; apply with an unknown KPI exits 1; apply is idempotent.

**Commit:** `feat(idea-gen): targets gate script`.

### Task 6: Design for outcome runs

**Files:**
- Create: `idea-gen/stages/auto-design.md`, derived from `design.md`, keeping all v2 design rules (`json_keys`, approval path, tool limits)
- Modify: `idea-gen/scripts/validate_stage.py` (`_validate_design`, 206): add outcome-only keys
- Modify: `idea-gen/scripts/spec.py` `design_errs` so selected-problem coverage becomes leak coverage for outcome runs

**New keys per automation:**
- `fixes: [L#]`: every leak behind a KPI with a target is fixed by some automation
- `moves: [{kpi, delta {low, high, unit}, basis}]`
- `future_steps[].spec_steps: [s#]` for automated steps, each referencing an existing spec step
- `new_tools: [{name, usd_month}]`: at most 2

**Tests:** fixture passes; an unfixed leak fails; a `moves` KPI not in intake fails; a bad `spec_steps` ref fails; a v2 design still validates.

**Commit:** `feat(idea-gen): outcome design stage`.

### Task 7: Impact scoring by script

**Files:**
- Create: `idea-gen/stages/auto-impact.md`
- Create: `idea-gen/scripts/score_auto.py`
- Modify: `idea-gen/scripts/validate_stage.py` (`_validate_impact`, 227): outcome keys
- Test: `idea-gen/tests/test_score_auto.py`

**Model writes, per A#:**
- `usd_month {low, high, calc, basis}` (from `economics` and `moves`)
- `effort_hours {low, high}`
- `run_cost_usd_month {low, high}`
- `challenge: {changes: [str]}` or `{no_change_reason: str}` (required)

**`score_auto.py <run>` computes and writes:**
- `payback_weeks = (build_price + 0) / ((usd_month - run_cost) / 4.33)`, as a low/high pair. Here `build_price = effort_hours × owner_hour_usd`, using the economics low with effort high for the pessimistic bound, and the reverse for the optimistic bound.
- `outcome_per_hour = usd_month.mid / effort_hours.mid`
- `rank`: by `outcome_per_hour`, descending

It is idempotent, and it preserves other keys (same approach as `score.py`).

**Tests:** maths on fixture numbers (hand-computed expected values in the test); zero or negative net value gives payback `null` with a reason; rank order; idempotent; missing `challenge` fails validation.

**Commit:** `feat(idea-gen): outcome impact scoring script`.

### Task 8: Briefs with outcome KPIs and optional pricing

**Files:**
- Create: `idea-gen/stages/auto-briefs.md`
- Modify: `idea-gen/scripts/validate_stage.py` (`_validate_auto_briefs`, 252): outcome keys

**Per pick:**
- `promise`
- `kpis: [{kpi, baseline, target, measure, check_at: {week1, week4, week12}}]`
- `risks`
- `build_outline`
- `client_inputs`: list; must include every FILL_IN label in that automation's spec (cross-check)
- `pilot`
- optional `pricing: {setup_usd {low, high}, monthly_usd {low, high}, outcome_fee: {per: str, usd} | {share_pct}, math, assumptions [str]}`

**Tests:** fixture passes; a missing client input for a FILL_IN fails; pricing is optional; malformed pricing fails.

**Commit:** `feat(idea-gen): outcome briefs with optional pricing`.

### Task 9: run.json `idea-gen/auto@2`

**Files:**
- Modify: `idea-gen/scripts/build_run_json.py` (`_build_auto`, line 49): branch on flow
- Test: `idea-gen/tests/test_build_run_json.py`

**auto@2 contents:**
- `format: idea-gen/auto@2`
- `intake`, `findings` (with quote, kind and size)
- `map` (with `baseline`, `leaks`, `economics`, `targets`)
- `automations`, `impact` (with the computed fields and rank)
- `selected_automations`, `briefs`
- `exports` (including `checklist` text per A# when `exports/A#.checklist.md` exists)

`--partial` works at each stage. auto@1 output stays byte-identical for the v2 fixture.

**Commit:** `feat(idea-gen): run.json auto@2`.

### Task 10: Worker support for the outcome flow

**Files:**
- Modify: `scripts/idea-worker/lib.mjs`:
  - pipeline lists around lines 199-206
  - `gateFor` at 619: add kind `targets` for `targets` and `automations` for `build`
  - `gateItems` at 221
  - the stage loop around 516-575
- Modify: `idea-gen/stages/orchestrator.md`: outcome stage files map
- Test: `scripts/idea-worker/*.test.mjs` (stub claude)

**Behaviour:**
- The pipeline is chosen from `intake.json`'s `flow`.
- The `research` stage runs four angles and merges with outcome angles.
- **Targets gate:** after `map`, run `targets.py propose`, then post a `gate` message with `kind: targets` and items from propose, and set `waiting_gate1`. On answer, run `targets.py apply`. On an ERROR, repost the gate (reuse the v2 repost path) with the error text.
- After `impact`, run `score_auto.py`, then the `build` gate (kind `automations`, items ranked by `rank`).
- The prompt passes the `engagement` block from `row.input` (capped) to intake.

**Tests (stub claude writing the outcome fixtures):**
- full run through both gates
- targets reject then repost then accept
- cancel while `waiting_gate1`
- v2 automation and business runs unaffected

**Commit:** `feat(worker): outcome flow with targets gate`.

### Task 11: Dashboard: composer, targets gate, auto@2 output

**Files:**
- Modify: `dashboard-src/app.js` (git-ignored; seal at the end)
- Modify: `public/dashboard/index.html` (CSS and adapter): use targeted edits only
- Tests: scratch `t10.js` and `t11.js` plus a new fixture `scratchpad/auto2/run.json`, copied from Task 9's output on the outcome fixture

**Changes:**
- **Automation composer:** optional `<select>` "For client" listing engagements. The run input includes `flow: "outcome"`, plus `engagement_id` and a capped `engagement {client, project, notes}` when picked.
- **Stage bar for auto@2/outcome:** Research · Map · Your targets · Design · Impact · Your build · Briefs.
- **Targets gate card** (`kind: targets`): a row per KPI with the baseline, editable low/high number inputs, and "Use these targets". Validation runs client-side (low ≤ high, numbers). It answers through the existing `answerGate` with `{targets: [...]}`. The worker passes `answer.targets` to `targets.py apply`; if the existing adapter only sends `{ids}`, extend it.
- **auto@2 output:**
  - scoreboard (per KPI: baseline → target → projected = baseline + sum of picked `moves` deltas, clamped)
  - map with leaks marked
  - leaks list (usd/month, calc, basis chip)
  - automation cards with "moves …" lines
  - outcome vs build-hours chart (reuse `svgQuadrant` with new axis labels)
  - briefs with a collapsible "Pricing offer (optional)"
  - checklist download beside the exports
- **Add to engagement** defaults to `engagement_id`.
- auto@1 runs keep the v2 view (t10 must still pass on `auto/run.json`).

**Commit:** dashboard source is git-ignored, so commit only the sealed page: `feat(dashboard): outcome automation runs (composer, targets gate, scoreboard)`.

### Task 12: Word report for auto@2

**Files:**
- Modify: `dashboard-src/app.js` (`autoReport` region around line 890 in the report pure block)
- Test: scratch `t11.js`, extended with auto2

**Report order:**
1. cover (business, outcome, region, date, client if any)
2. outcome scoreboard table
3. current process map image
4. leaks table
5. per picked automation: future map, moves, impact (usd, effort, run cost, payback, outcome per hour), brief (promise, KPI table with check_at, risks, build outline, client inputs, pilot), pricing when included
6. outcome vs effort chart image
7. assumptions
8. sources (with kind)

The "Include pricing" checkbox next to Download report passes `{pricing: true|false}`. The zip adds `A#-<slug>.checklist.md`.

**Tests:** auto2 docx well-formed; pricing absent when off and present when on; checklist in the zip; auto@1 report unchanged (all 23 existing checks pass).

**Commit:** seal, then commit the sealed page: `feat(dashboard): Word report for outcome runs`.

### Task 13: Docs, final review, live test

**Steps:**
1. Update `README.md` (Idea runs section) and `idea-gen/SKILL.md` for the outcome flow.
2. Run a Sonnet whole-branch review covering: worker state machine for the new gate, validator strictness versus prompt instructions, auto@1 and v2 compatibility, escaping in the new dashboard views. Fix its findings.
3. Live test in Chrome, with Ramon signed in:
   - Run (a) from a niche + outcome, and run (b) from a client engagement.
   - Answer the questions, edit one target, and pick at Your build.
   - Download the report with and without pricing.
   - Import one n8n file into n8n as an inactive workflow, only after asking Ramon.
4. Use superpowers:finishing-a-development-branch.
