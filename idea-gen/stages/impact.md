# Automation stage 5 — Impact

Input: `00-intake.md`, `01-check.md`, `03-problems.md`, `04-design.md`. Output: `05-impact.md`.

**Subagents:** one `thinker` writes `05-impact.md` with one entry per automation in `04-design.md` (no automation skipped, none invented). Then a **fresh `thinker`** (not the author) reads the draft and challenges the estimates: which numbers are too optimistic, which basis does not support the claim, whether effort is under-counted. The orchestrator applies the justified corrections itself (Edit). Do NOT write a `selected` field; it is added at Gate 2.

## Fields and rules
- One item per automation: `id` is the automation id (`A1`...), exactly the ids in `04-design.md`.
- `metrics`: non-empty list of what improves: `{name, low, high, unit, basis}`.
  - **Honest ranges**: `low` and `high` numbers >= 0 with `low <= high`; never a single figure. Be conservative: the low end should be what happens if it half-works.
  - `unit`: a short string (`hours_week`, `usd_month`, `leads_month`, `pct` or similar).
  - `basis`: an `S#` that exists in `01-check.md` and actually supports the number, or `assumption`. When unsure, use `assumption`.
- `effort_hours`: `{low, high}` build hours for **a solo builder using n8n and Claude** (includes testing and handover). Typical: 8 to 14 hours for a single-trigger flow, 16 to 40 for one needing an external API integration.
- `payback_weeks`: `{low, high}` weeks until the time or money saved covers the build effort (and a reasonable build price). Say in the body how you derived it.
- `impact`: integer 1 to 5 (5 = large, frequent, measurable gain).
- `effort`: integer 1 to 5 (5 = heavy build; 1 = quick). Consistent with `effort_hours`.
- **Scale legend: `impact` 5 = large gain, `effort` 5 = HEAVY build, 1 = quick.** Do not confuse this with the business-pipeline Judge stage, where `effort` 5 means very low effort.
- Use the full range of scores; do not give every automation a 4.

## Output file format

    ---
    stage: impact
    items:
      - id: A1
        metrics:
          - {name: Leads saved, low: 3, high: 6, unit: leads_month, basis: S1}
          - {name: Office time saved, low: 3, high: 5, unit: hours_week, basis: assumption}
        effort_hours: {low: 8, high: 14}
        payback_weeks: {low: 4, high: 10}
        # impact: 5 = large gain. effort: 5 = HEAVY build, 1 = quick.
        impact: 4
        effort: 2
      - id: A2
        metrics:
          - {name: Quote writing time saved, low: 4, high: 7, unit: hours_week, basis: S2}
        effort_hours: {low: 16, high: 28}
        payback_weeks: {low: 8, high: 16}
        impact: 3
        effort: 4
    ---
    # Impact

    One short paragraph per automation: the main numbers, what the estimates rest on, and what the challenger changed.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
