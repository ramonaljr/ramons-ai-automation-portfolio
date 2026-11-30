# Automation v3: outcome-based pipeline — Design

**Date:** 2026-11-30
**Status:** Approved
**Builds on:** `2026-11-30-idea-runs-v2-design.md` (worker, chat, Opus orchestration, exports)

## Purpose

Today the Automation tab shares its intake and research with Business ideas and reads like a Business run with extra stages. v3 gives Automation its own pipeline from the first message, built around a **business outcome**: what the client gets (more booked jobs, every lead answered in 5 minutes), measured from a baseline to a target, with an optional pricing offer tied to that outcome. Business ideas does not change.

## Decisions

| Topic | Decision |
|---|---|
| Outcome | Always outcome-first: baseline → target KPIs, dollars, hours. The pricing offer is an optional section in briefs and the report |
| Start | Either a niche + outcome typed in the composer, or a client engagement picked from a dropdown plus the outcome |
| Stops | Stop 1 "Your targets" after the process map (confirm or edit the targets). Stop 2 "Your build" (pick automations). Problems are shown, not picked |
| Ranking | Automations ranked by outcome gained per build hour |
| Shared with Business | Only infrastructure: worker, chat, lockdown, validator framework, exports, Word report builder |
| Old runs | `auto@1` runs keep rendering with the v2 view. New runs are `auto@2` |
| Database | No SQL change. New fields live in `idea_runs.input`/`data` (jsonb). The targets stop is a new gate kind in `idea_messages` |

## Pipeline

`intake → research → map → targets (stop 1) → design → impact → build (stop 2) → briefs → exports → report`

| Stage | File | Content |
|---|---|---|
| intake (chat) | `stages/auto-intake.md` → `00-intake.md` | `pipeline: automation`, `business`, `size`, `process {start, end}`, `outcome {statement, kpis[]}`, `volumes`, `avg_job_value`, `handled_by`, `tools`, `budget`, `region`, optional `engagement_id`. At most 4 questions; volume and job value first, except that a missing `process` start/end is asked before them (both are required) |
| research | `stages/auto-research.md` → `research-<angle>.yaml` → `01-research.md` | Angles `process`, `tools` (incl. compliance), `failures`, `benchmarks`. Each finding: `id S#`, `angle`, `finding`, `quote` (verbatim, ≤ 25 words), `source` (https), `kind` (vendor/forum/review/gov/survey/job_post/secondary), `size` (business size the number applies to). A Haiku checker verifies each quote against its page; failures are dropped |
| map | `02-map.md` | Lanes = real people at this size; steps with `minutes`, optional `wait_minutes`, `pain`; `baseline: [{kpi, value {low, high}, basis}]`; `leaks: [{id L#, steps [M#], what, outcome_loss {low, high, unit}, usd_month {low, high}, calc, basis}]`; `economics {avg_ticket_usd, close_rate, owner_hour_usd}` each `{low, high, basis}` |
| targets (stop 1) | `02-map.md` gains `targets` | Worker posts a `targets` gate: proposed `{kpi, baseline, target {low, high}}`, editable. Answer is written by a script |
| design | `04-design.md` | Automations: `fixes [L#]`, `moves [{kpi, delta {low, high}, basis}]`, future steps with `spec_steps`, `human_steps`, `tools`, `new_tools [{name, usd_month}]`, `spec` (unchanged spec format and v2 design rules) |
| impact | `05-impact.md` | For each A#: outcome delta, `usd_month {low, high}` from `economics`, `effort_hours`, `run_cost_usd_month`; `challenge {changes[] or no_change_reason}`. **Payback and outcome-per-hour are computed by `score_auto.py`**, not the model |
| build (stop 2) | `05-impact.md` gains `selected` | Pick automations from the ranking |
| briefs | `06-briefs.md` | For each pick: `promise`, `kpis [{kpi, baseline, target, measure, check_at [week1, week4, week12]}]`, `risks`, `build_outline`, `client_inputs` (FILL_INs), `pilot`, optional `pricing {setup_usd, monthly_usd, outcome_fee {per, usd} or share_pct, math, assumptions}` |
| exports | `exports/` | Unchanged, plus `A#.checklist.md` included in run.json and the report zip |
| report | `run.json` | `format: idea-gen/auto@2` |

## Dashboard (Automation tab only)

- **Composer:** text box plus an optional "For client: [engagement]" select. The run's input stores `engagement_id`.
- **Stage bar:** Research · Map · Your targets · Design · Impact · Your build · Briefs.
- **Wording:** no "pains" or "ideas" anywhere in Automation.
- **Output, top to bottom:**
  1. Outcome scoreboard: per KPI, baseline → your target → projected with the picked automations.
  2. Process map with leaks marked.
  3. Leaks with dollars per month and calculation.
  4. Automation cards ("moves answered leads +40–50 pts").
  5. Outcome vs build hours chart.
  6. Briefs, with a collapsible "Pricing offer (optional)".
  7. Exports and checklist downloads.
- **Targets gate card:** one row per KPI with baseline and editable low/high target fields; "Use these targets".
- **Download report:** "Include pricing" checkbox. If the run came from a client, Add to engagement defaults to that client.
- `auto@1` runs render with the existing v2 view.

## Errors

- **Quote not found on a page:** the finding is dropped. If an angle falls under 4 findings, the coverage warning appears in chat.
- **Economics missing:** impact cannot compute dollars and says "not enough data" per KPI instead of inventing numbers.
- **Targets answer invalid** (low > high, non-numeric): the dashboard blocks it, and the script rejects it and reposts the gate.

## Testing

- pytest: intake (both start modes), research schema + quote check, map baseline/leaks/economics, targets answer script, design `moves`/`fixes` coverage, `score_auto.py` maths, briefs schema, `build_run_json` auto@2, auto@1 unchanged.
- node: worker pipeline list for automation v3, targets gate post/answer/repost.
- Dashboard: t10/t11 extended for the scoreboard, targets gate card, auto@2 report (with and without pricing).
- Live: one Automation run from a niche and one from an engagement, through both stops, Word report with and without pricing, n8n import.

## Out of scope

Changing Business ideas; pushing workflows to n8n/Make/Zapier directly; tracking real KPI results after delivery.
