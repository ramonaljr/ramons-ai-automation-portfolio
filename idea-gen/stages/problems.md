# Automation stage 3 — Problems

Input: `00-intake.md`, `01-check.md`, `02-map.md`. Output: `03-problems.md`.

**Subagents:** one `thinker` writes `03-problems.md`. The orchestrator checks that every `S#` basis exists in `01-check.md` and every step id exists in `02-map.md` (use the `checker` for that if long). Do NOT write a `selected` field; it is added at Gate 1.

List **4 to 8 problems** in the mapped process, each tied to the map steps where it happens.

## Fields and rules
- `id`: `P1`, `P2`, ... unique.
- `problem`: one specific sentence (what goes wrong, for whom).
- `steps`: non-empty list of `M#` ids that exist in `02-map.md`.
- `root_cause`: why it happens (one sentence). Not a restatement of the problem.
- `cost`: what it costs per month or week: `{low, high, unit, basis}`.
  - `low` and `high` are numbers >= 0 with `low <= high` (a range, never one number).
  - `unit` is exactly one of `hours_week`, `usd_month`, `leads_month`, `pct`.
  - `basis` is an `S#` id that exists in `01-check.md`, or `assumption` when no finding supports it. Prefer `S#`; never cite a finding that does not say this.
- Do NOT propose solutions here.
- Write text values as double-quoted or plain one-liners without stray quotes or colons-with-spaces unless quoted.

## Output file format

    ---
    stage: problems
    items:
      - id: P1
        problem: New leads wait hours for a first reply, and urgent calls sit in the same queue as quote requests.
        steps: [M2]
        root_cause: The only person who logs leads is also on the phone or on site, and nothing sorts emergencies from routine requests.
        cost: {low: 4, high: 8, unit: leads_month, basis: S1}
      - id: P2
        problem: Quotes go out two or more days after the site visit and eat evenings.
        steps: [M4]
        root_cause: Each quote is typed from scratch instead of from a template filled by the visit data.
        cost: {low: 5, high: 9, unit: hours_week, basis: S2}
    ---
    # Problems

    A short table or paragraph per problem: who feels it, which steps, evidence.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
