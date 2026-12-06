# Outcome stage 5: Impact (value, build hours and run cost per automation)

Input: `00-intake.md`, `01-research.md` (findings S1..Sn), `02-map.md` (baseline, leaks, `economics`, `targets`), `04-design.md` (automations A1.., each with `fixes` and `moves`). Output: `05-impact.md` with `stage: impact`.

**Subagents:** one `thinker` writes `05-impact.md` with one item per automation in `04-design.md` (none skipped, none invented). Then a **fresh `thinker`** (not the author) reads the draft and challenges it: which numbers are too optimistic, which basis does not support the claim, whether build hours are under-counted, whether two automations count the same job twice. The orchestrator applies the justified corrections itself (Edit) and records them in `challenge`. The subagent writes only the file named in its task. Do NOT write `selected`; it is added at the "Your build" stop.

**You do not compute payback, value per hour or rank.** The script `score_auto.py <run folder>` adds `net_usd_month`, `payback_weeks`, `outcome_per_hour`, `rank_basis` and `rank` after this stage. Never write those keys yourself.

## Fields per automation
- `id`: the automation id (`A1`...), exactly the ids in `04-design.md`.
- `usd_month`: `{low, high, calc, basis}`, dollars a month this automation gains, **after it works as designed**. Treat a decrease in a lower-is-better KPI as a gain (e.g. 20 minutes saved for a -20 minute change). Build the value from the automation's `moves` and the `economics` in `02-map.md` (avg ticket, close rate, owner hour). Never more than the leaks it `fixes` cost in `02-map.md`, and never count a job that another automation already recovers.
  - `low` and `high` are numbers of 0 or more, `low` <= `high`. The low end is what happens if it half-works.
  - `calc`: the arithmetic as a line a person can check, with numbers for low and high (it must contain a number).
  - `basis`: S# findings from `01-research.md` that actually back the number (each cited finding must exist and contain a digit), or `"assumption: ..."` / `"intake: ..."` saying where the numbers come from. When unsure, use `assumption`.
  - When required inputs such as volume, job value, or a conversion rate are unavailable, set `usd_month: null` and write `value_unavailable_reason` naming the missing input. Keep measurable KPI changes in the design. Use zero only for an estimate supported as zero.
- `effort_hours`: `{low, high}` build hours for **a solo builder using n8n and Claude** (includes testing and handover), `high` above 0. Typical: 8 to 14 hours for a single-trigger flow, 16 to 40 for one needing an external API integration.
- `run_cost_usd_month`: `{low, high}` dollars a month to run it (tools from `new_tools` and `tools` in the design, plus AI usage). 0 or more, `low` <= `high`. If usage or pricing is unknown, set `run_cost_usd_month: null` and give a `cost_unavailable_reason`.
- `challenge`: **required**, exactly one of `changes` (a non-empty list of strings: what the challenger changed) or `no_change_reason` (one sentence: why nothing needed changing).

## What the script computes
Build price is `effort_hours` times `builder_hour_usd` (default $125-$150/hr); net per month is `usd_month` minus `run_cost_usd_month`; payback weeks is price divided by (net / 4.33), worst case with the high price and low net, best case the reverse. When the net is zero or negative, `payback_weeks` is null with a `payback_note`. Rank orders automations by net dollars per month per build hour. Show unavailable net estimates separately and place automations with no positive net even in the best case at the end.

## Output
Write `05-impact.md` starting at column 0 with `---`. After the front matter, add `# Impact` and one short paragraph in plain words: the main numbers, what they rest on, and what the challenger changed. The example is trimmed (one automation) and indented only for display.

    ---
    stage: impact
    items:
      - id: A1
        usd_month: {low: 3440, high: 7525, calc: "low: 8 recovered leads/wk x 4.33 wk x 0.25 close x $400 ticket = $3,464; high: 10 x 4.33 x 0.35 x $500 = $7,577", basis: "S1, S4"}
        effort_hours: {low: 8, high: 14}
        run_cost_usd_month: {low: 20, high: 30}
        challenge:
          changes:
            - Cut the low case from 10 to 8 recovered leads a week, because the owner already picks up about two calls a day
    ---
    # Impact

    A1 recovers the calls that ring out while the owner is on a job. The reviewer lowered the low case.
