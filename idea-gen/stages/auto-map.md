# Outcome stage 2: Map (current process, baseline, leaks, economics)

Input: `00-intake.md` (business, size, `process` start and end, `outcome.kpis`, volumes, avg_job_value, handled_by, tools) and `01-research.md` (findings S1..Sn, each with a verified `quote`). Output: `02-map.md` with `stage: map`.

**Subagents:** one `thinker` writes `02-map.md` from the intake and the research. The orchestrator checks it against the rules below and fixes it; the worker validates it after your turn. The subagent writes only the file named in its task.

Map how the process in intake `process` runs TODAY, from `process.start` to `process.end`, as swimlanes (who does what). Then measure it: where each KPI stands now, where the process leaks, what the leaks cost, and what a realistic improvement would be. This file is the baseline that later stages and the report are measured against. **Do not propose solutions here.**

## The map
- `lanes`: non-empty list of the real people or roles at a business of the size in intake (for example Customer, Owner, Office person). Lanes are people, not systems or departments. A 1-5 person shop has no "Dispatch" or "Accounting" team; name who actually does the work, using `handled_by`. Typically 2-4 lanes.
- `steps`: **at most 10 steps (the validator rejects more); aim for 9 or fewer.** Merge trivial steps.
  - Include the trigger's failure path as its own step when the research shows it happens (the call that rings out, the voicemail nobody returns). Mark it `pain: true` if it loses customers.
  - `id`: `M1`, `M2`, ... unique. `lane`: one of `lanes`, exactly as written.
  - `label`: what happens today, at most 40 characters, plain words. **No solution words**: no AI, GPT, bot, chatbot, autoresponder, automate or automation, auto-reply, auto-respond, auto-text, auto-send, auto-schedule, Zapier, Make.com or n8n. The validator rejects them. Plain words such as "workflow", "automatic" or "auto body shop" are fine.
  - `tool`: what is used today (may be empty). Only tools from intake `tools` or the research; do not invent tools.
  - `minutes`: hands-on minutes per run (0 or more): time a person works, not waiting.
  - `wait_minutes` (optional, 0 or more): elapsed delay when nobody is working on it. Omit when there is no meaningful wait.
  - `pain`: `true` where time, money or customers are lost, else `false`. Mark 2 to 5 steps.
- `edges`: list of `[from, to]` pairs of existing step ids, in flow order.

## Baseline: where each KPI stands today
`baseline` has **exactly one entry per intake `outcome.kpis` string**, with `kpi` copied character for character. Each entry is `value: {low, high, unit}` (a range, `low` <= `high`) and `basis`.
- `unit: pct` (or `%`, `percent`) values are capped at 100.
- Copy the KPIs exactly as intake gives them. Give every baseline a `direction: increase` or `direction: decrease` based on the requested outcome. For example, answered leads % increases and quote turnaround days decreases.
- Base the range on the research (benchmarks and process findings). Widen it when sources disagree; keep both, do not average.
- With no research for a KPI, estimate from the intake volumes and `avg_job_value`, and say so: `basis: "assumption: <arithmetic and inputs>"`.

## Leaks: where the process loses the outcome
`leaks` is a list of **2 to 6** items, ids `L1`, `L2`, ...
- `steps`: existing `M#` ids. **Every step with `pain: true` must appear in at least one leak.**
- `what`: one plain sentence. `outcome_loss` `{low, high, unit}` in the unit the leak is counted in (leads_week, hours_week, no_shows_week). `usd_month` `{low, high}` in dollars a month.
- `calc`: show the arithmetic as a line a person can check, with numbers for low and high (it must contain a number). Use weeks x 4.33 for a month, and the `economics` inputs. Required for a numeric cost whenever `basis` cites an S# finding. If a needed input is unavailable, use `usd_month: null` with `value_unavailable_reason` and keep the non-financial loss estimate with its basis.
- `basis`: the S# findings the numbers rest on (`"S1, S4"`), or `"assumption: ..."` / `"intake: ..."` saying where the numbers come from. Every cited S# must exist in `01-research.md` and that finding must contain a digit (qualitative findings go in `what`, not in `basis`).
- `kpi` (optional): the intake KPI string this leak mainly drags down. Set it when a leak clearly hurts one KPI; the design stage must fix every leak whose KPI gets a target. Leave it out for a pure effort leak (re-typing, admin time).
- Never count one lost job in two leaks.

## Economics
`economics` has three entries, each `{low, high, basis}` or `{unavailable_reason: "<missing input>"}` if intake and evidence do not support a range:
- `avg_ticket_usd`: dollars per job, from intake `avg_job_value`, widened to a range.
- `close_rate`: a fraction between 0 and 1 (0.3, not 30). The validator rejects anything above 1.
- `owner_hour_usd`: what an hour of the owner's or worker's time is worth. Use a wage finding as the floor when one exists.

## Proposed targets
`proposed_targets` is optional; when you include it, it has **one entry per intake KPI**, `{kpi, target: {low, high}}`, in the baseline's unit. Aim for a realistic improvement: **close about half to two-thirds of the gap between the baseline and the best benchmark** in the research (a baseline of 67-70 pct against a best case of 95 gives a target of about 83-88). Move the target in the KPI's direction. A pct target is capped at 100, and `low` <= `high`. With no benchmark, size the target from what fixing the leaks would recover, and leave the whole block out if you cannot defend a number for every KPI (the targets script then proposes a default). Targets must be realistic for this size.

## Rules
- Every number is a range with a basis. Use an `assumption:` basis only when you can explain an estimate from known input or comparable evidence. Mark unsupported dollar estimates unavailable. No market-size or growth figures.
- Write `label`, `tool`, `what` as short values; quote any value containing a colon, and write `calc` and `basis` as double-quoted one-liners.

## Output
Write `02-map.md` starting at column 0 with `---`. After the front matter, add `# Current process` and a short paragraph in plain words, no jargon, that walks through the flow and names the pain steps. The example below is trimmed and indented only for display.

    ---
    stage: map
    lanes: [Customer, Owner, Office person]
    steps:
      - {id: M1, lane: Customer, label: Calls or fills in the web form, tool: Phone / website form, minutes: 3, pain: false}
      - {id: M2, lane: Owner, label: Call rings out while on a job, tool: Mobile phone, minutes: 0, wait_minutes: 240, pain: true}
      - {id: M3, lane: Owner, label: Plays voicemail and jots a note, tool: Phone + notepad, minutes: 5, pain: true}
      - {id: M4, lane: Office person, label: Calls back and offers a slot, tool: Google Calendar, minutes: 16, pain: false}
      - {id: M5, lane: Office person, label: Types the job into Jobber again, tool: Jobber, minutes: 8, pain: true}
    edges: [[M1, M2], [M2, M3], [M3, M4], [M4, M5]]
    baseline:
      - kpi: answered leads %
        direction: increase
        value: {low: 67, high: 70, unit: pct}
        basis: "S1, S4"
      - kpi: booked jobs per week
        direction: increase
        value: {low: 11, high: 15, unit: jobs_week}
        basis: "assumption: about 70 leads a week, 67-70% answered, 25-30% of answered leads booked"
    leaks:
      - id: L1
        kpi: answered leads %
        steps: [M2, M3]
        what: Calls that ring out on a job are returned hours later, and some callers have already called another firm
        outcome_loss: {low: 18, high: 20, unit: leads_week}
        usd_month: {low: 3870, high: 7525}
        calc: "low: 18 leads/wk x 4.3 x 0.25 close x $400 x 0.5 never call back = $3,870; high: 20 x 4.3 x 0.35 x $500 x 0.5 = $7,525"
        basis: "S1, S4"
      - id: L2
        steps: [M5]
        what: Every booked job is typed into Jobber a second time from the phone note
        outcome_loss: {low: 1.6, high: 2.7, unit: hours_week}
        usd_month: {low: 275, high: 697}
        calc: "low: 12 jobs x 8 min = 1.6 h x 4.3 x $40 = $275; high: 20 jobs x 8 min = 2.7 h x 4.3 x $60 = $697"
        basis: "assumption: 8 minutes of re-typing per booked job, 12 to 20 jobs a week"
    economics:
      avg_ticket_usd: {low: 400, high: 500, basis: "intake: average job value is $450"}
      close_rate: {low: 0.25, high: 0.35, basis: "assumption: share of answered leads that book, owner estimate"}
      owner_hour_usd: {low: 40, high: 60, basis: "S3: median plumber wage of $61,550 a year, about $30 an hour"}
    proposed_targets:
      - {kpi: answered leads %, target: {low: 85, high: 92}}
      - {kpi: booked jobs per week, target: {low: 14, high: 18}}
    ---
    # Current process

    A customer calls or fills in the web form. If the owner is on a job the call rings out, and the voicemail is played hours later. The office person then calls back, offers a slot, and types the job into Jobber a second time. The pain points are the unanswered call, the slow voicemail and the double entry.
