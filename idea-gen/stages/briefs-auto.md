# Automation stage 6 — Briefs

The worker passes the stage name `briefs` for the automation pipeline and reads this file. Input: all prior files; `05-impact.md` front matter has `selected: [A#...]` from Gate 2. Output: `06-briefs.md`, one brief per selected automation.

**Subagents:** one `thinker` per selected automation, in parallel, each writing its brief draft to `<run folder>/brief-<A#>.md`; the orchestrator merges them into `06-briefs.md`. Optionally a `researcher` to re-check current prices or limits of a tool the build depends on (cite the URL it fetched). One brief per selected id, no extras. The subagent writes only the file named in its task.

## Fields and rules (per brief)
- `id`: the selected automation id (`A#`).
- `summary`: 2 to 3 sentences, what the automation does and for whom, in plain language.
- `kpis`: list of at least 2 measurable targets (a number and a timeframe each), consistent with the ranges in `05-impact.md`.
- `risks`: list of at least 1 risk, each with how to de-risk it (for example AI mislabels, consent for texting, API limits). Mention a human approval step where the AI writes to customers.
- `build_outline`: list of at least 3 concrete build steps in order (trigger, steps, tests, rollout), in terms of the `spec` in `04-design.md`.
- All values are plain strings; quote any that contain a colon followed by a space.

## Output file format

    ---
    stage: briefs
    items:
      - id: A1
        summary: Every new lead gets a reply within a minute. An AI step sorts emergencies from routine requests, texts the on-call plumber for emergencies and queues the rest for the office.
        kpis:
          - Median time to first reply under 5 minutes
          - Leads lost to slow replies down by half within 8 weeks
        risks:
          - The AI mislabels an emergency as routine, so keep a human check and a keyword override
        build_outline:
          - Create the intake webhook and point the web form at it
          - Write the triage prompt and test it on 30 past leads
          - Add the emergency branch that texts the on-call plumber
    ---
    # Brief: Instant lead triage

    One readable section per brief.

(The block above is indented only for display. Write the file starting at column 0 with `---`.)
